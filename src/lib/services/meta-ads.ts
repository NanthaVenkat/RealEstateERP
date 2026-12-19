import "server-only";
import { z } from "zod";
import { Prisma, type LeadSource, type RunTrigger, type SyncKind } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission, type SessionUser } from "../auth";
import { audit } from "../audit";
import { AppError, NotFoundError } from "../errors";
import { istToday } from "../format";
import { safeEqual } from "../secrets";
import { systemActor } from "../system-actor";
import { GraphError, graphGet, graphGetAll } from "../integrations/graph";
import { loadMeta } from "./integrations";
import { captureLeadAs, leadCaptureSchema, runNewLeadAutomation } from "./leads";
import { CLOSED_STATUSES } from "../lead-vocab";

export const META_LEAD_SOURCE = "META_LEAD_ADS";
const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const dateOnly = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** The integration, ready to call Meta; throws a readable error when it is off or incomplete. */
async function ready(opts: { leadAds?: boolean } = {}) {
  const m = await loadMeta();
  if (!m.row?.enabled) throw new AppError("The Meta Ads integration is switched off. A Super Admin can switch it on in Settings → Integrations.");
  if (!m.config.adAccountId || !m.secrets.accessToken) throw new AppError("The Meta Ads integration is missing its ad account or access token.");
  if (opts.leadAds && !m.config.leadAds) throw new AppError("Lead Ads capture is not switched on in the Meta settings.");
  const call = { token: m.secrets.accessToken, version: m.config.apiVersion };
  return { ...m, call, account: `act_${m.config.adAccountId}` };
}

function graphMessage(e: unknown) {
  if (e instanceof GraphError) return `Meta API: ${e.message}${e.isAuth ? " (check the access token and its permissions)" : ""}${e.traceId ? ` [trace ${e.traceId}]` : ""}`;
  if (e instanceof AppError) return e.message;
  return e instanceof Error ? e.message : "Unknown error";
}

async function startRun(kind: SyncKind, trigger: RunTrigger, actor: SessionUser | null, range?: { from: Date; to: Date }) {
  return prisma.syncRun.create({ data: { kind, trigger, startedById: actor?.id, rangeFrom: range?.from, rangeTo: range?.to } });
}

// ───────────────────────── Campaign linking ─────────────────────────

export type MetaCampaign = { id: string; name: string; effective_status?: string; objective?: string; start_time?: string; stop_time?: string };

/** Campaigns in the Meta ad account, each with the ERP campaign it is linked to (if any). */
export async function listMetaCampaigns() {
  await requirePermission("marketing", "view");
  const m = await ready();
  const rows = await graphGetAll<MetaCampaign>(`${m.account}/campaigns`, { ...m.call, params: { fields: "id,name,effective_status,objective,start_time,stop_time" } }, 2000);
  const linked = await prisma.campaign.findMany({ where: { externalId: { in: rows.map((r) => r.id) } }, select: { id: true, code: true, name: true, externalId: true } });
  const byExt = new Map(linked.map((c) => [c.externalId!, c]));
  return rows.map((r) => ({ ...r, erp: byExt.get(r.id) ?? null }));
}

export const linkSchema = z.object({
  campaignId: z.string().min(1),
  externalId: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : typeof v === "string" ? v.trim() : v), z.string().regex(/^\d{5,25}$/, "A Meta campaign ID is digits only.").nullable()),
});

/** Link (or unlink, with null) an ERP campaign to a Meta campaign. One Meta campaign maps to at most one ERP campaign. */
export async function linkCampaign(campaignId: string, externalId: string | null) {
  const actor = await requirePermission("marketing", "edit");
  return prisma.$transaction(async (tx) => {
    const c = await tx.campaign.findUnique({ where: { id: campaignId } });
    if (!c) throw new NotFoundError("Campaign");
    if (c.isArchived) throw new AppError("Archived campaigns cannot be changed.");
    if (c.externalId === externalId) return c;
    if (externalId) {
      const other = await tx.campaign.findFirst({ where: { externalId, id: { not: campaignId } }, select: { code: true } });
      if (other) throw new AppError(`That Meta campaign is already linked to ${other.code}.`, 400, { externalId: `Linked to ${other.code}.` });
    }
    const synced = await tx.campaignSpend.count({ where: { campaignId, source: "SYNC" } });
    const u = await tx.campaign.update({ where: { id: campaignId }, data: { externalId, ...(externalId ? {} : { externalStatus: null, externalName: null, externalSyncedAt: null }) } });
    await audit(tx, actor, {
      action: externalId ? "META_LINK" : "META_UNLINK", entity: "Campaign", entityId: campaignId,
      summary: externalId ? `${c.code} linked to Meta campaign ${externalId}${c.externalId ? ` (was ${c.externalId})` : ""}` : `${c.code} unlinked from Meta campaign ${c.externalId}${synced ? `; ${synced} synced day(s) kept as history` : ""}`,
      before: { externalId: c.externalId }, after: { externalId },
    });
    return u;
  });
}

// ───────────────────────── Spend & performance sync ─────────────────────────

type InsightRow = { campaign_id: string; campaign_name?: string; date_start: string; spend?: string; impressions?: string; reach?: string; clicks?: string; actions?: { action_type: string; value: string }[] };
const LEAD_ACTIONS = ["lead", "onsite_conversion.lead_grouped", "leadgen_grouped", "offsite_conversion.fb_pixel_lead"];

function platformLeads(actions: InsightRow["actions"]) {
  if (!actions) return null;
  for (const t of LEAD_ACTIONS) {
    const a = actions.find((x) => x.action_type === t);
    if (a) return Math.max(0, Math.round(Number(a.value) || 0));
  }
  return 0;
}
const int = (v: string | undefined) => (v == null || v === "" ? null : Math.max(0, Math.round(Number(v) || 0)));

export const syncRangeSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the start date."),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the end date."),
});

/**
 * Pull daily spend, impressions, reach, clicks and platform-reported leads for every linked campaign and store them as
 * SYNC rows (one per campaign per day). For each day of a linked campaign's run in the range, the synced row replaces any
 * manual/imported figure in every report, so nothing is double counted; days Meta reports nothing for are stored as ₹0.
 * Manual rows are kept untouched as history. Campaign names and delivery status are refreshed too.
 */
export async function syncMetaSpend(range: { from: string; to: string } | null, trigger: RunTrigger, actorIn?: SessionUser) {
  const actor = actorIn ?? (await requirePermission("marketing", "edit"));
  const m = await ready();
  const today = istToday();
  const to = range ? dateOnly(range.to) : today;
  const from = range ? dateOnly(range.from) : new Date(today.getTime() - (m.config.syncDays - 1) * DAY);
  if (from > to) throw new AppError("The start date is after the end date.", 400, { from: "After the end date." });
  if (to > today) throw new AppError("Spend cannot be synced for future dates.", 400, { to: "Future date." });
  if ((to.getTime() - from.getTime()) / DAY > 92) throw new AppError("Sync at most 93 days at a time.", 400, { from: "Range too long." });
  if (m.row?.currency && m.row.currency !== "INR") throw new AppError(`The ad account bills in ${m.row.currency}; spend is recorded in INR, so it is not synced.`);

  const run = await startRun("META_SPEND", trigger, actor, { from, to });
  try {
    const campaigns = await prisma.campaign.findMany({ where: { externalId: { not: null }, isArchived: false }, select: { id: true, code: true, externalId: true, startDate: true, endDate: true } });
    if (!campaigns.length) {
      await prisma.syncRun.update({ where: { id: run.id }, data: { status: "SUCCESS", finishedAt: new Date(), summary: { note: "No ERP campaigns are linked to Meta campaigns yet." } } });
      return prisma.syncRun.findUniqueOrThrow({ where: { id: run.id } });
    }
    const ids = campaigns.map((c) => c.externalId!);
    const filtering = JSON.stringify([{ field: "campaign.id", operator: "IN", value: ids }]);
    const [rows, meta] = await Promise.all([
      graphGetAll<InsightRow>(`${m.account}/insights`, {
        ...m.call,
        params: { level: "campaign", time_increment: 1, time_range: JSON.stringify({ since: ymd(from), until: ymd(to) }), fields: "campaign_id,campaign_name,spend,impressions,reach,clicks,actions,date_start", filtering },
      }),
      graphGetAll<MetaCampaign>(`${m.account}/campaigns`, { ...m.call, params: { fields: "id,name,effective_status", filtering: JSON.stringify([{ field: "id", operator: "IN", value: ids }]) } }),
    ]);
    const byKey = new Map(rows.map((r) => [`${r.campaign_id}|${r.date_start}`, r]));
    const unknown = [...new Set(rows.filter((r) => !ids.includes(r.campaign_id)).map((r) => r.campaign_id))];
    const now = new Date();
    let written = 0;
    const perCampaign: Record<string, { days: number; spend: number }> = {};
    for (const c of campaigns) {
      const first = c.startDate > from ? c.startDate : from;
      const last = c.endDate && c.endDate < to ? c.endDate : to;
      const stats = (perCampaign[c.code] = { days: 0, spend: 0 });
      await prisma.$transaction(async (tx) => {
        for (let d = first; d <= last; d = new Date(d.getTime() + DAY)) {
          const r = byKey.get(`${c.externalId}|${ymd(d)}`);
          const data = {
            amount: new Prisma.Decimal(r?.spend ?? "0"), impressions: int(r?.impressions) ?? 0, reach: int(r?.reach) ?? 0, clicks: int(r?.clicks) ?? 0,
            platformLeads: r ? platformLeads(r.actions) : 0, syncedAt: now,
          };
          const existing = await tx.campaignSpend.findFirst({ where: { campaignId: c.id, spendDate: d, source: "SYNC" }, select: { id: true } });
          if (existing) await tx.campaignSpend.update({ where: { id: existing.id }, data });
          else await tx.campaignSpend.create({ data: { ...data, campaignId: c.id, spendDate: d, source: "SYNC", notes: "Synced from Meta Ads" } });
          written++;
          stats.days++;
          stats.spend += Number(data.amount);
        }
        const mc = meta.find((x) => x.id === c.externalId);
        await tx.campaign.update({ where: { id: c.id }, data: { externalSyncedAt: now, ...(mc ? { externalName: mc.name, externalStatus: mc.effective_status ?? null } : { externalStatus: "NOT_FOUND" }) } });
      });
    }
    const missing = campaigns.filter((c) => !meta.some((x) => x.id === c.externalId)).map((c) => c.code);
    const status = missing.length ? "PARTIAL" : "SUCCESS";
    const summary = { campaigns: perCampaign, ...(missing.length ? { notFoundInMeta: missing } : {}), ...(unknown.length ? { unlinkedMetaCampaigns: unknown } : {}) };
    await prisma.$transaction(async (tx) => {
      await tx.syncRun.update({ where: { id: run.id }, data: { status, finishedAt: new Date(), rowsRead: rows.length, rowsWritten: written, summary, ...(missing.length ? { error: `Not found in the ad account: ${missing.join(", ")}. Check the link.` } : {}) } });
      await audit(tx, actor, { action: "META_SYNC", entity: "Integration", entityId: "META_ADS", summary: `Meta spend sync ${ymd(from)} to ${ymd(to)}: ${written} campaign-day(s) stored from ${rows.length} Meta row(s)${missing.length ? `; not found: ${missing.join(", ")}` : ""}` });
    });
  } catch (e) {
    await prisma.syncRun.update({ where: { id: run.id }, data: { status: "FAILED", finishedAt: new Date(), error: graphMessage(e).slice(0, 2000) } });
  }
  return prisma.syncRun.findUniqueOrThrow({ where: { id: run.id } });
}

export async function listSyncRuns(kind: SyncKind | undefined, skip: number, take: number) {
  await requirePermission("marketing", "view");
  const where = kind ? { kind } : {};
  const [rows, total] = await Promise.all([
    prisma.syncRun.findMany({ where, orderBy: { startedAt: "desc" }, skip, take, include: { startedBy: { select: { name: true } } } }),
    prisma.syncRun.count({ where }),
  ]);
  return { rows, total };
}

// ───────────────────────── Lead Ads ─────────────────────────

type FieldData = { name: string; values?: string[] }[];
export type MetaLead = { id: string; created_time: string; field_data?: FieldData; campaign_id?: string; campaign_name?: string; ad_id?: string; ad_name?: string; form_id?: string; platform?: string; is_organic?: boolean };
const LEAD_FIELDS = "id,created_time,field_data,campaign_id,campaign_name,ad_id,ad_name,form_id,platform,is_organic";
const STANDARD = new Set(["full_name", "first_name", "last_name", "phone_number", "email", "city"]);

/** Verify Meta's X-Hub-Signature-256 header against the raw request body. */
export async function verifyMetaSignature(raw: string, header: string | null) {
  const { secrets } = await loadMeta();
  if (!secrets.appSecret || !header?.startsWith("sha256=")) return false;
  const { createHmac } = await import("node:crypto");
  const expected = `sha256=${createHmac("sha256", secrets.appSecret).update(raw, "utf8").digest("hex")}`;
  return safeEqual(expected, header);
}

/** GET handshake when the webhook is registered in the Meta app. */
export async function verifyMetaSubscription(mode: string | null, token: string | null) {
  const { secrets } = await loadMeta();
  return mode === "subscribe" && !!token && !!secrets.verifyToken && safeEqual(token, secrets.verifyToken);
}

type LeadgenChange = { field?: string; value?: { leadgen_id?: string | number; form_id?: string | number; page_id?: string | number; created_time?: number } };

/**
 * Store every lead notification first (so nothing is lost), then process it. Duplicate deliveries are recognised by the
 * Meta lead id. Returns how many new events were stored.
 */
export async function receiveMetaWebhook(body: { object?: string; entry?: { changes?: LeadgenChange[] }[] }) {
  const m = await loadMeta();
  if (!m.row?.enabled || !m.config.leadAds || body.object !== "page") return { stored: 0, ignored: true };
  const ids: string[] = [];
  for (const entry of body.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      if (ch.field !== "leadgen" || !ch.value?.leadgen_id) continue;
      const pageId = String(ch.value.page_id ?? "");
      if (m.config.pageIds.length && pageId && !m.config.pageIds.includes(pageId)) continue;
      const externalId = String(ch.value.leadgen_id);
      const ev = await prisma.webhookEvent.upsert({
        where: { provider_kind_externalId: { provider: "META", kind: "leadgen", externalId } },
        create: { provider: "META", kind: "leadgen", externalId, payload: ch.value as Prisma.InputJsonValue },
        update: {},
      });
      if (ev.status === "RECEIVED" || ev.status === "FAILED") ids.push(ev.id);
    }
  }
  for (const id of ids) await processLeadEvent(id, "WEBHOOK");
  return { stored: ids.length, ignored: false };
}

function answers(fd: FieldData | undefined) {
  const map = new Map<string, string>();
  for (const f of fd ?? []) map.set(f.name, (f.values ?? []).join(", ").trim());
  return map;
}

/** Turn one stored Meta lead into an ERP enquiry (or a note on the customer's open enquiry). Safe to run again. */
export async function processLeadEvent(eventId: string, trigger: RunTrigger) {
  const ev = await prisma.webhookEvent.findUnique({ where: { id: eventId } });
  if (!ev) throw new NotFoundError("Lead event");
  if (ev.status === "PROCESSED" || ev.status === "IGNORED") return ev;
  const actor = await systemActor();
  const fail = (error: string) => prisma.webhookEvent.update({ where: { id: ev.id }, data: { status: "FAILED", error: error.slice(0, 2000), attempts: { increment: 1 }, processedAt: null } });
  const done = (data: { result: string; leadId?: string; status?: "PROCESSED" | "IGNORED" }) =>
    prisma.webhookEvent.update({ where: { id: ev.id }, data: { status: data.status ?? "PROCESSED", result: data.result, leadId: data.leadId, error: null, attempts: { increment: 1 }, processedAt: new Date() } });

  let lead = ev.data as MetaLead | null;
  if (!lead) {
    try {
      const m = await ready({ leadAds: true });
      lead = await graphGet<MetaLead>(ev.externalId, { ...m.call, params: { fields: LEAD_FIELDS } });
      await prisma.webhookEvent.update({ where: { id: ev.id }, data: { data: lead as unknown as Prisma.InputJsonValue } });
    } catch (e) {
      return fail(graphMessage(e));
    }
  }

  const already = await prisma.lead.findUnique({ where: { externalSource_externalId: { externalSource: META_LEAD_SOURCE, externalId: ev.externalId } }, select: { id: true, code: true } });
  if (already) return done({ result: `Already captured as ${already.code}.`, leadId: already.id });

  const a = answers(lead.field_data);
  const name = a.get("full_name") || [a.get("first_name"), a.get("last_name")].filter(Boolean).join(" ") || "";
  const extra = [...a.entries()].filter(([k, v]) => !STANDARD.has(k) && v).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`);
  const campaign = lead.campaign_id
    ? await prisma.campaign.findUnique({ where: { externalId: lead.campaign_id }, select: { id: true, code: true, platform: true, projects: { select: { projectId: true } } } })
    : null;
  const source: LeadSource = /^(ig|instagram)$/i.test(lead.platform ?? "") ? "INSTAGRAM" : "FACEBOOK";
  const formRef = `Meta lead form ${lead.form_id ?? ""}${lead.ad_name ? `, ad "${lead.ad_name}"` : ""}`.trim();
  const remarks = [
    `Captured automatically from ${formRef}${lead.is_organic ? " (organic)" : ""}.`,
    !campaign && lead.campaign_id ? `Meta campaign ${lead.campaign_name ?? ""} (${lead.campaign_id}) is not linked to an ERP campaign.` : null,
    campaign && campaign.projects.length > 1 ? "The campaign promotes several projects; set the project after the first call." : null,
    extra.length ? `Form answers — ${extra.join("; ")}` : null,
  ].filter(Boolean).join("\n");
  const parsed = leadCaptureSchema.safeParse({
    name, mobile: a.get("phone_number") ?? "", email: a.get("email") || "", city: a.get("city") || "",
    receivedAt: new Date(lead.created_time), source, campaignId: campaign?.id ?? "", projectId: campaign?.projects.length === 1 ? campaign.projects[0].projectId : "",
    developerId: "", assigneeId: "", remarks,
  });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "lead"}: ${i.message}`).join("; ");
    return fail(`The lead form answers could not be captured (${issues}). Open the lead in Meta and enter it by hand.`);
  }
  const input = parsed.data;
  if (input.receivedAt.getTime() > Date.now()) input.receivedAt = new Date();
  try {
    const r = await captureLeadAs(actor, input, { source: META_LEAD_SOURCE, id: ev.externalId, note: `(${formRef})` });
    await done({ result: `Captured as ${r.lead.code}${r.reusedCustomer ? ` for existing customer ${r.customer.code}` : ""}.`, leadId: r.lead.id });
    await runNewLeadAutomation(r.lead.id);
  } catch (e) {
    // A customer who already has an open enquiry for the same project: record the repeat enquiry there instead.
    const open = e instanceof AppError && e.fieldErrors?.mobile
      ? await prisma.lead.findFirst({ where: { customer: { mobile: (await import("../phone")).normaliseMobile(input.mobile) ?? "" }, projectId: input.projectId, status: { notIn: CLOSED_STATUSES } }, select: { id: true, code: true } })
      : null;
    if (!open) return fail(graphMessage(e));
    await prisma.$transaction(async (tx) => {
      await tx.leadActivity.create({ data: { leadId: open.id, type: "NOTE", occurredAt: input.receivedAt, source: "SYSTEM", authorId: actor.id, body: `Repeat enquiry via ${formRef} (Meta lead ${ev.externalId}).${extra.length ? ` ${extra.join("; ")}` : ""}` } });
      await audit(tx, actor, { action: "ACTIVITY", entity: "Lead", entityId: open.id, summary: `${open.code}: repeat enquiry from Meta Lead Ads recorded` });
    });
    await done({ result: `Repeat enquiry recorded on open lead ${open.code}.`, leadId: open.id });
  }
  return prisma.webhookEvent.findUniqueOrThrow({ where: { id: ev.id } });
}

/** Recovery: fetch leads submitted in the last N days on the configured pages' forms (catches missed webhooks). */
export async function fetchRecentMetaLeads(days: number, trigger: RunTrigger, actorIn?: SessionUser) {
  const actor = actorIn ?? (await requirePermission("leads", "create"));
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new AppError("Fetch between 1 and 90 days.", 400, { days: "1 to 90." });
  const m = await ready({ leadAds: true });
  const to = istToday();
  const run = await startRun("META_LEADS", trigger, actor, { from: new Date(to.getTime() - (days - 1) * DAY), to });
  const since = Math.floor((Date.now() - days * DAY) / 1000);
  let read = 0;
  let stored = 0;
  const forms: Record<string, number> = {};
  try {
    for (const pageId of m.config.pageIds) {
      const fs = await graphGetAll<{ id: string; name?: string; status?: string }>(`${pageId}/leadgen_forms`, { ...m.call, params: { fields: "id,name,status" } }, 500);
      for (const f of fs) {
        const leads = await graphGetAll<MetaLead>(`${f.id}/leads`, { ...m.call, params: { fields: LEAD_FIELDS, filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: since }]) } }, 5000);
        read += leads.length;
        forms[f.name ?? f.id] = leads.length;
        for (const l of leads) {
          const existing = await prisma.webhookEvent.findUnique({ where: { provider_kind_externalId: { provider: "META", kind: "leadgen", externalId: l.id } } });
          if (existing && (existing.status === "PROCESSED" || existing.status === "IGNORED")) continue;
          const ev = existing ?? (await prisma.webhookEvent.create({ data: { provider: "META", kind: "leadgen", externalId: l.id, payload: { backfill: true, form_id: f.id, page_id: pageId }, data: l as unknown as Prisma.InputJsonValue } }));
          const after = await processLeadEvent(ev.id, trigger);
          if (after.status === "PROCESSED") stored++;
        }
      }
    }
    const failed = await prisma.webhookEvent.count({ where: { status: "FAILED" } });
    await prisma.$transaction(async (tx) => {
      await tx.syncRun.update({ where: { id: run.id }, data: { status: failed ? "PARTIAL" : "SUCCESS", finishedAt: new Date(), rowsRead: read, rowsWritten: stored, summary: { forms, ...(failed ? { failedEvents: failed } : {}) } } });
      await audit(tx, actor, { action: "META_LEADS_FETCH", entity: "Integration", entityId: "META_ADS", summary: `Fetched Meta leads for the last ${days} day(s): ${read} read, ${stored} new or updated` });
    });
  } catch (e) {
    await prisma.syncRun.update({ where: { id: run.id }, data: { status: "FAILED", finishedAt: new Date(), rowsRead: read, rowsWritten: stored, error: graphMessage(e).slice(0, 2000) } });
  }
  return prisma.syncRun.findUniqueOrThrow({ where: { id: run.id } });
}

export async function retryLeadEvent(eventId: string) {
  await requirePermission("leads", "create");
  return processLeadEvent(eventId, "MANUAL");
}

/** Mark a failed lead event as handled by hand (e.g. entered manually), with a reason. */
export async function dismissLeadEvent(eventId: string, reason: string) {
  const actor = await requirePermission("leads", "create");
  const r = reason.trim();
  if (r.length < 3) throw new AppError("Give the reason.", 400, { reason: "Required." });
  return prisma.$transaction(async (tx) => {
    const ev = await tx.webhookEvent.findUnique({ where: { id: eventId } });
    if (!ev) throw new NotFoundError("Lead event");
    if (ev.status !== "FAILED" && ev.status !== "RECEIVED") throw new AppError("Only failed or pending events can be dismissed.");
    const u = await tx.webhookEvent.update({ where: { id: eventId }, data: { status: "IGNORED", result: `Dismissed: ${r}`, processedAt: new Date() } });
    await audit(tx, actor, { action: "META_LEAD_DISMISS", entity: "WebhookEvent", entityId: eventId, summary: `Meta lead ${ev.externalId} dismissed: ${r}` });
    return u;
  });
}

export async function listLeadEvents(status: string | undefined, skip: number, take: number) {
  await requirePermission("leads", "view");
  const where: Prisma.WebhookEventWhereInput = { provider: "META", kind: "leadgen", ...(status && status !== "all" ? { status: status as never } : {}) };
  const [rows, total, counts] = await Promise.all([
    prisma.webhookEvent.findMany({ where, orderBy: { receivedAt: "desc" }, skip, take, include: { lead: { select: { id: true, code: true, customer: { select: { name: true } } } } } }),
    prisma.webhookEvent.count({ where }),
    prisma.webhookEvent.groupBy({ by: ["status"], where: { provider: "META", kind: "leadgen" }, _count: { _all: true } }),
  ]);
  return { rows, total, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Record<string, number> };
}
