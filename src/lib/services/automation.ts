import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma, RunTrigger } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission, type SessionUser } from "../auth";
import { audit } from "../audit";
import { AppError } from "../errors";
import { fmtDate, fmtDateTime, fmtMoney, istToday } from "../format";
import { getSettings } from "../settings";
import { systemActor } from "../system-actor";
import { CLOSED_STATUSES } from "../lead-vocab";
import { createFollowUpTx, userNames } from "./crm-core";
import { notify } from "./notifications";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Ctx = { actor: SessionUser; trigger: RunTrigger; params: Record<string, unknown>; state: Record<string, unknown>; enabledAt: Date | null; setState: (s: Record<string, unknown>) => void };
type Result = { checked: number; actions: number; summary: string };

type RuleDef = {
  key: string;
  title: string;
  description: string;
  group: "Leads" | "Alerts" | "Meta Ads";
  defaultEnabled: boolean;
  params: z.ZodType<Record<string, unknown>>;
  defaults: Record<string, unknown>;
  run: (ctx: Ctx) => Promise<Result>;
};

const userIds = z.preprocess((v) => (v == null ? [] : Array.isArray(v) ? v : [v]), z.array(z.string().min(1)).max(50));
const recipientsParam = { recipientIds: userIds };

/** Alert recipients: the chosen active users, or every active Super Admin when none are chosen. */
async function recipients(params: Record<string, unknown>) {
  const chosen = (params.recipientIds as string[] | undefined) ?? [];
  const users = await prisma.user.findMany({
    where: { isActive: true, isSystem: false, ...(chosen.length ? { id: { in: chosen } } : { role: "SUPER_ADMIN" }) },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

const activeOnly = async (ids: (string | null | undefined)[]) =>
  (await prisma.user.findMany({ where: { id: { in: ids.filter(Boolean) as string[] }, isActive: true, isSystem: false }, select: { id: true } })).map((u) => u.id);

// ───────────────────────── Lead rules ─────────────────────────

/** Next owner in the round robin, skipping users who have since been deactivated. */
async function nextOwner(ctx: Ctx) {
  const ids = await activeOnly((ctx.params.userIds as string[]) ?? []);
  const order = ((ctx.params.userIds as string[]) ?? []).filter((id) => ids.includes(id));
  if (!order.length) return null;
  const i = Number(ctx.state.next ?? 0) % order.length;
  ctx.setState({ ...ctx.state, next: (i + 1) % order.length });
  return order[i];
}

async function autoAssign(ctx: Ctx, onlyLeadId?: string): Promise<Result> {
  if (!ctx.enabledAt) return { checked: 0, actions: 0, summary: "Not switched on." };
  const { writeAssignment } = await import("./leads");
  const leads = await prisma.lead.findMany({
    where: { assigneeId: null, status: { notIn: CLOSED_STATUSES }, createdAt: { gte: ctx.enabledAt }, ...(onlyLeadId ? { id: onlyLeadId } : {}) },
    orderBy: { createdAt: "asc" }, take: 500,
  });
  let actions = 0;
  const assigned: string[] = [];
  for (const lead of leads) {
    const owner = await nextOwner(ctx);
    if (!owner) return { checked: leads.length, actions, summary: "No active users are in the rotation. Choose users for this rule." };
    const names = await userNames([owner]);
    const done = await prisma.$transaction(async (tx) => {
      // Re-check inside the transaction: someone may have assigned it meanwhile.
      const fresh = await tx.lead.findUnique({ where: { id: lead.id } });
      if (!fresh || fresh.assigneeId) return false;
      return writeAssignment(tx, ctx.actor, fresh, owner, "Auto-assigned (round robin)", names);
    });
    if (done) { actions++; assigned.push(`${lead.code} → ${names.get(owner)}`); }
  }
  return { checked: leads.length, actions, summary: actions ? `Assigned ${assigned.slice(0, 20).join(", ")}${assigned.length > 20 ? "…" : ""}` : "No new unassigned leads." };
}

async function firstFollowUp(ctx: Ctx, onlyLeadId?: string): Promise<Result> {
  if (!ctx.enabledAt) return { checked: 0, actions: 0, summary: "Not switched on." };
  const minutes = Number(ctx.params.dueMinutes ?? 60);
  const leads = await prisma.lead.findMany({
    where: { status: { in: ["NEW", "CALLING_PENDING"] }, contactedAt: null, createdAt: { gte: ctx.enabledAt }, followUps: { none: {} }, ...(onlyLeadId ? { id: onlyLeadId } : {}) },
    orderBy: { createdAt: "asc" }, take: 500,
  });
  let actions = 0;
  for (const lead of leads) {
    const due = new Date(Math.max(Date.now() + 5 * 60_000, lead.receivedAt.getTime() + minutes * 60_000));
    const ok = await prisma.$transaction(async (tx) => {
      const fresh = await tx.lead.findUnique({ where: { id: lead.id }, include: { _count: { select: { followUps: true } } } });
      if (!fresh || fresh._count.followUps > 0 || CLOSED_STATUSES.includes(fresh.status)) return false;
      await createFollowUpTx(tx, ctx.actor, fresh, { dueAt: due, action: "First call to the new enquiry", channel: "CALL", assigneeId: fresh.assigneeId });
      return true;
    });
    if (ok) actions++;
  }
  return { checked: leads.length, actions, summary: actions ? `Scheduled ${actions} first call(s).` : "Every new lead already has a follow-up." };
}

// ───────────────────────── Alert rules ─────────────────────────

async function overdueEscalation(ctx: Ctx): Promise<Result> {
  const hours = Number(ctx.params.afterHours ?? 24);
  const to = await recipients(ctx.params);
  const rows = await prisma.followUp.findMany({
    where: { status: "PENDING", dueAt: { lt: new Date(Date.now() - hours * HOUR), gt: new Date(Date.now() - 60 * DAY) } },
    include: { lead: { select: { id: true, code: true, customer: { select: { name: true } } } }, assignee: { select: { id: true, name: true, isActive: true } } }, take: 2000,
  });
  let actions = 0;
  for (const f of rows) {
    const owner = f.assignee?.isActive ? [f.assignee.id] : [];
    actions += await notify(prisma, [...owner, ...to], {
      kind: "FOLLOW_UP_OVERDUE", dedupeKey: `fu-overdue:${f.id}`, href: `/leads/${f.lead.id}`,
      title: `${f.code} is overdue by more than ${hours} h`,
      body: `${f.lead.code} ${f.lead.customer.name}: ${f.action}. Was due ${fmtDateTime(f.dueAt)}${f.assignee ? ` · ${f.assignee.name}` : " · no owner"}.`,
    });
  }
  return { checked: rows.length, actions, summary: `${rows.length} follow-up(s) overdue beyond ${hours} h; ${actions} notification(s) sent.` };
}

async function uncontactedAlert(ctx: Ctx): Promise<Result> {
  const hours = Number(ctx.params.afterHours ?? 4);
  const to = await recipients(ctx.params);
  const rows = await prisma.lead.findMany({
    where: { status: { in: ["NEW", "CALLING_PENDING"] }, contactedAt: null, receivedAt: { lt: new Date(Date.now() - hours * HOUR), gt: new Date(Date.now() - 30 * DAY) } },
    include: { customer: { select: { name: true } }, assignee: { select: { id: true, name: true, isActive: true } } }, take: 2000,
  });
  let actions = 0;
  for (const l of rows) {
    const target = l.assignee?.isActive ? [l.assignee.id] : to;
    actions += await notify(prisma, target, {
      kind: "LEAD_UNCONTACTED", dedupeKey: `lead-uncontacted:${l.id}`, href: `/leads/${l.id}`,
      title: `${l.code} not contacted after ${hours} h`,
      body: `${l.customer.name}, received ${fmtDateTime(l.receivedAt)}${l.assignee ? ` · ${l.assignee.name}` : " · unassigned"}.`,
    });
  }
  return { checked: rows.length, actions, summary: `${rows.length} lead(s) waiting for a first contact; ${actions} notification(s) sent.` };
}

async function agreementExpiry(ctx: Ctx): Promise<Result> {
  const days = (await getSettings()).agreementExpiryWarningDays;
  const today = istToday();
  const to = await recipients(ctx.params);
  const rows = await prisma.developer.findMany({
    where: { isArchived: false, agreementExpiryDate: { not: null, lte: new Date(today.getTime() + days * DAY), gte: new Date(today.getTime() - 30 * DAY) } },
    select: { id: true, code: true, companyName: true, agreementExpiryDate: true, relationshipOwnerId: true },
  });
  let actions = 0;
  for (const d of rows) {
    const expired = d.agreementExpiryDate! < today;
    const owner = await activeOnly([d.relationshipOwnerId]);
    actions += await notify(prisma, [...owner, ...to], {
      kind: expired ? "AGREEMENT_EXPIRED" : "AGREEMENT_EXPIRING", dedupeKey: `agreement:${d.id}:${d.agreementExpiryDate!.toISOString().slice(0, 10)}:${expired ? "expired" : "soon"}`, href: `/developers/${d.id}`,
      title: expired ? `${d.companyName}: agreement expired` : `${d.companyName}: agreement expires ${fmtDate(d.agreementExpiryDate, true)}`,
      body: `${d.code}. ${expired ? "Renew or update the agreement." : `Within the ${days}-day warning window set in Settings.`}`,
    });
  }
  return { checked: rows.length, actions, summary: `${rows.length} agreement(s) expiring within ${days} days or recently expired; ${actions} notification(s) sent.` };
}

async function staleInventory(ctx: Ctx): Promise<Result> {
  const days = (await getSettings()).verificationStaleDays;
  const to = await recipients(ctx.params);
  const cutoff = new Date(Date.now() - days * DAY);
  const rows = await prisma.project.findMany({
    where: { isArchived: false, visibility: "LIVE_FOR_CRM", OR: [{ lastVerifiedAt: null }, { lastVerifiedAt: { lt: cutoff } }] },
    select: { id: true, code: true, name: true, lastVerifiedAt: true, projectManagerId: true },
  });
  let actions = 0;
  for (const p of rows) {
    const pm = await activeOnly([p.projectManagerId]);
    actions += await notify(prisma, [...pm, ...to], {
      kind: "INVENTORY_STALE", dedupeKey: `stale:${p.id}:${p.lastVerifiedAt?.toISOString() ?? "never"}`, href: `/projects/${p.id}`,
      title: `${p.name}: inventory not verified for ${days}+ days`,
      body: `${p.code} is live for CRM. Last verified ${p.lastVerifiedAt ? fmtDateTime(p.lastVerifiedAt) : "never"}.`,
    });
  }
  return { checked: rows.length, actions, summary: `${rows.length} live project(s) with stale inventory; ${actions} notification(s) sent.` };
}

const OVERDUE_STAGES = [1, 31, 61, 91];
async function invoiceOverdue(ctx: Ctx): Promise<Result> {
  const today = istToday();
  const to = await recipients(ctx.params);
  const rows = await prisma.commissionInvoice.findMany({
    where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] }, dueDate: { lt: today } },
    select: { id: true, code: true, invoiceNumber: true, dueDate: true, totalAmount: true, amountReceived: true, developer: { select: { companyName: true } } },
  });
  let actions = 0;
  for (const i of rows) {
    const late = Math.floor((today.getTime() - i.dueDate.getTime()) / DAY);
    const stage = [...OVERDUE_STAGES].reverse().find((s) => late >= s) ?? 1;
    actions += await notify(prisma, to, {
      kind: "INVOICE_OVERDUE", dedupeKey: `inv-overdue:${i.id}:${stage}`, href: `/commission/invoices/${i.id}`,
      title: `Invoice ${i.invoiceNumber} overdue ${late} day(s)`,
      body: `${i.developer.companyName}: ${fmtMoney(Number(i.totalAmount) - Number(i.amountReceived))} outstanding, due ${fmtDate(i.dueDate, true)}.`,
    });
  }
  return { checked: rows.length, actions, summary: `${rows.length} overdue invoice(s); ${actions} notification(s) sent.` };
}

async function documentExpiry(ctx: Ctx): Promise<Result> {
  const within = Number(ctx.params.withinDays ?? 30);
  const today = istToday();
  const to = await recipients(ctx.params);
  const rows = await prisma.document.findMany({
    where: { isArchived: false, expiryDate: { not: null, lte: new Date(today.getTime() + within * DAY), gte: new Date(today.getTime() - 30 * DAY) } },
    select: { id: true, fileName: true, title: true, reference: true, expiryDate: true },
  });
  let actions = 0;
  for (const d of rows) {
    const expired = d.expiryDate! < today;
    const name = d.title || d.fileName;
    actions += await notify(prisma, to, {
      kind: expired ? "DOCUMENT_EXPIRED" : "DOCUMENT_EXPIRING", dedupeKey: `doc-expiry:${d.id}:${d.expiryDate!.toISOString().slice(0, 10)}:${expired ? "expired" : "soon"}`,
      href: expired ? "/policies/documents?view=expired" : `/policies/documents?view=${within <= 30 ? "30" : "90"}`,
      title: expired ? `${name}: expired ${fmtDate(d.expiryDate, true)}` : `${name}: expires ${fmtDate(d.expiryDate, true)}`,
      body: `${d.reference ? `Ref. ${d.reference}. ` : ""}${expired ? "Renew it and upload the new copy." : `Within the ${within}-day warning window.`}`,
    });
  }
  return { checked: rows.length, actions, summary: `${rows.length} document(s) expiring within ${within} days or recently expired; ${actions} notification(s) sent.` };
}

async function policyReviewDue(ctx: Ctx): Promise<Result> {
  const within = Number(ctx.params.withinDays ?? 30);
  const today = istToday();
  const to = await recipients(ctx.params);
  const rows = await prisma.policyVersion.findMany({
    where: { status: "PUBLISHED", policy: { isArchived: false }, reviewDue: { not: null, lte: new Date(today.getTime() + within * DAY) } },
    select: { id: true, version: true, reviewDue: true, policy: { select: { id: true, code: true, title: true, ownerId: true } } },
  });
  let actions = 0;
  for (const v of rows) {
    const overdue = v.reviewDue! < today;
    const owner = await activeOnly([v.policy.ownerId]);
    actions += await notify(prisma, [...owner, ...to], {
      kind: "POLICY_REVIEW_DUE", dedupeKey: `policy-review:${v.id}:${v.reviewDue!.toISOString().slice(0, 10)}:${overdue ? "overdue" : "soon"}`, href: `/policies/${v.policy.id}`,
      title: `${v.policy.title}: review ${overdue ? "overdue since" : "due"} ${fmtDate(v.reviewDue, true)}`,
      body: `${v.policy.code} v${v.version}. Review it, then publish a new version or record the review with the next date.`,
    });
  }
  return { checked: rows.length, actions, summary: `${rows.length} policy review(s) due within ${within} days or overdue; ${actions} notification(s) sent.` };
}

// ───────────────────────── Meta Ads rules ─────────────────────────

/** Today's date in IST and the current IST hour. */
function istNow() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date());
  return { day: istToday(), hour: Number(parts) % 24 };
}

async function metaSpendSync(ctx: Ctx): Promise<Result> {
  const { loadMeta } = await import("./integrations");
  const m = await loadMeta();
  if (!m.row?.enabled) return { checked: 0, actions: 0, summary: "Meta Ads integration is switched off." };
  const { day, hour } = istNow();
  if (ctx.trigger === "SCHEDULED") {
    if (hour < m.config.syncHourIst) return { checked: 0, actions: 0, summary: `Waiting for ${String(m.config.syncHourIst).padStart(2, "0")}:00 IST.` };
    const done = await prisma.syncRun.findFirst({ where: { kind: "META_SPEND", trigger: "SCHEDULED", status: { in: ["SUCCESS", "PARTIAL"] }, startedAt: { gte: new Date(day.getTime() - 5.5 * HOUR) } } });
    if (done) return { checked: 0, actions: 0, summary: "Already synced today." };
  }
  const { syncMetaSpend } = await import("./meta-ads");
  const run = await syncMetaSpend(null, ctx.trigger === "MANUAL" ? "MANUAL" : "SCHEDULED", ctx.actor);
  if (run.status === "FAILED") {
    await notify(prisma, await recipients(ctx.params), { kind: "META_SYNC_FAILED", dedupeKey: `meta-sync-failed:${day.toISOString().slice(0, 10)}`, href: "/marketing/meta", title: "Meta Ads spend sync failed", body: run.error ?? undefined });
    throw new AppError(run.error ?? "Sync failed.");
  }
  return { checked: run.rowsRead, actions: run.rowsWritten, summary: `Spend sync ${run.status.toLowerCase()}: ${run.rowsWritten} campaign-day(s) stored.` };
}

async function metaLeadsSafetyNet(ctx: Ctx): Promise<Result> {
  const { loadMeta } = await import("./integrations");
  const m = await loadMeta();
  if (!m.row?.enabled || !m.config.leadAds) return { checked: 0, actions: 0, summary: "Lead Ads capture is switched off." };
  const { processLeadEvent, fetchRecentMetaLeads } = await import("./meta-ads");
  const failed = await prisma.webhookEvent.findMany({ where: { provider: "META", kind: "leadgen", status: { in: ["FAILED", "RECEIVED"] }, attempts: { lt: 5 }, receivedAt: { gt: new Date(Date.now() - 7 * DAY) } }, take: 200 });
  let fixed = 0;
  for (const ev of failed) if ((await processLeadEvent(ev.id, ctx.trigger)).status === "PROCESSED") fixed++;
  // Once a day, re-read the last two days of form submissions in case a webhook never arrived.
  const { day } = istNow();
  const fetched = await prisma.syncRun.findFirst({ where: { kind: "META_LEADS", startedAt: { gte: new Date(day.getTime() - 5.5 * HOUR) } } });
  let backfill = "";
  if (!fetched || ctx.trigger === "MANUAL") {
    const run = await fetchRecentMetaLeads(2, ctx.trigger === "MANUAL" ? "MANUAL" : "SCHEDULED", ctx.actor);
    backfill = ` Backfill: ${run.rowsRead} lead(s) read, ${run.rowsWritten} captured (${run.status.toLowerCase()}).`;
  }
  const stillFailed = await prisma.webhookEvent.count({ where: { provider: "META", kind: "leadgen", status: "FAILED" } });
  if (stillFailed) await notify(prisma, await recipients(ctx.params), { kind: "META_LEADS_FAILED", dedupeKey: `meta-leads-failed:${day.toISOString().slice(0, 10)}`, href: "/marketing/meta/leads?view=FAILED", title: `${stillFailed} Meta lead(s) need attention`, body: "They could not be captured automatically. Open them and enter or dismiss each one." });
  return { checked: failed.length, actions: fixed, summary: `Retried ${failed.length} lead event(s), ${fixed} captured.${backfill}` };
}

// ───────────────────────── Registry ─────────────────────────

const hours = (label: string, min: number, max: number) => z.coerce.number({ error: `Enter ${label}.` }).int().min(min, `At least ${min}.`).max(max, `At most ${max}.`);

export const RULES: RuleDef[] = [
  {
    key: "AUTO_ASSIGN", group: "Leads", title: "Auto-assign new leads", defaultEnabled: false,
    description: "Gives every new unassigned enquiry an owner, in turn, from the chosen users (round robin). Applies only to leads captured after the rule is switched on; inactive users are skipped.",
    params: z.object({ userIds: userIds.refine((v) => v.length > 0, "Choose at least one user.") }), defaults: { userIds: [] }, run: (c) => autoAssign(c),
  },
  {
    key: "FIRST_FOLLOW_UP", group: "Leads", title: "Schedule the first call", defaultEnabled: false,
    description: "Creates a pending \"First call\" follow-up for each new enquiry that has none, due the chosen number of minutes after it was received. Applies only to leads captured after the rule is switched on.",
    params: z.object({ dueMinutes: hours("the minutes", 5, 1440) }), defaults: { dueMinutes: 60 }, run: (c) => firstFollowUp(c),
  },
  {
    key: "UNCONTACTED_ALERT", group: "Alerts", title: "Leads not contacted", defaultEnabled: false,
    description: "Notifies the owner (or the recipients, if unassigned) when an enquiry from the last 30 days has had no contact after the chosen number of hours. Once per lead.",
    params: z.object({ afterHours: hours("the hours", 1, 168), ...recipientsParam }), defaults: { afterHours: 4, recipientIds: [] }, run: uncontactedAlert,
  },
  {
    key: "OVERDUE_ESCALATION", group: "Alerts", title: "Escalate overdue follow-ups", defaultEnabled: false,
    description: "Notifies the owner and the recipients when a follow-up is overdue by more than the chosen number of hours. Once per follow-up.",
    params: z.object({ afterHours: hours("the hours", 1, 720), ...recipientsParam }), defaults: { afterHours: 24, recipientIds: [] }, run: overdueEscalation,
  },
  {
    key: "AGREEMENT_EXPIRY", group: "Alerts", title: "Developer agreement expiry", defaultEnabled: false,
    description: "Notifies the relationship owner and the recipients when a developer agreement is within the expiry warning window (Settings) and again if it lapses.",
    params: z.object({ ...recipientsParam }), defaults: { recipientIds: [] }, run: agreementExpiry,
  },
  {
    key: "STALE_INVENTORY", group: "Alerts", title: "Stale project inventory", defaultEnabled: false,
    description: "Notifies the project manager and the recipients when a project live for CRM has not been verified within the stale threshold (Settings). Once per verification.",
    params: z.object({ ...recipientsParam }), defaults: { recipientIds: [] }, run: staleInventory,
  },
  {
    key: "INVOICE_OVERDUE", group: "Alerts", title: "Overdue commission invoices", defaultEnabled: false,
    description: "Notifies the recipients when a commission invoice passes its due date, and again at 31, 61 and 91 days overdue.",
    params: z.object({ ...recipientsParam }), defaults: { recipientIds: [] }, run: invoiceOverdue,
  },
  {
    key: "DOCUMENT_EXPIRY", group: "Alerts", title: "Document expiry", defaultEnabled: false,
    description: "Notifies the recipients when a document in the register (agreement, approval, any file with an expiry date) is within the chosen number of days of expiry, and again when it lapses.",
    params: z.object({ withinDays: hours("the days", 1, 180), ...recipientsParam }), defaults: { withinDays: 30, recipientIds: [] }, run: documentExpiry,
  },
  {
    key: "POLICY_REVIEW_DUE", group: "Alerts", title: "Policy review due", defaultEnabled: false,
    description: "Notifies the policy owner and the recipients when a policy in force is within the chosen number of days of its review date, and again once it is overdue.",
    params: z.object({ withinDays: hours("the days", 1, 180), ...recipientsParam }), defaults: { withinDays: 30, recipientIds: [] }, run: policyReviewDue,
  },
  {
    key: "META_SPEND_SYNC", group: "Meta Ads", title: "Daily Meta Ads spend sync", defaultEnabled: true,
    description: "Once a day, after the hour set in the Meta settings, syncs spend and performance for linked campaigns. Does nothing while the integration is switched off. Failures notify the recipients.",
    params: z.object({ ...recipientsParam }), defaults: { recipientIds: [] }, run: metaSpendSync,
  },
  {
    key: "META_LEADS_SAFETY_NET", group: "Meta Ads", title: "Meta Lead Ads safety net", defaultEnabled: true,
    description: "Retries lead notifications that failed, and once a day re-reads the last two days of lead-form submissions in case a webhook was missed. Does nothing while Lead Ads capture is off.",
    params: z.object({ ...recipientsParam }), defaults: { recipientIds: [] }, run: metaLeadsSafetyNet,
  },
];
export const RULE_KEYS = RULES.map((r) => r.key);
const LEAD_RULES = new Set(["AUTO_ASSIGN", "FIRST_FOLLOW_UP"]);
export const getRule = (key: string) => RULES.find((r) => r.key === key);

async function ruleRows() {
  const rows = await prisma.automationRule.findMany();
  return new Map(rows.map((r) => [r.key, r]));
}

function effective(def: RuleDef, row: { enabled: boolean; params: Prisma.JsonValue; state: Prisma.JsonValue; enabledAt: Date | null } | undefined) {
  return {
    enabled: row ? row.enabled : def.defaultEnabled,
    params: { ...def.defaults, ...((row?.params as Record<string, unknown>) ?? {}) },
    state: (row?.state as Record<string, unknown>) ?? {},
    enabledAt: row?.enabledAt ?? null,
  };
}

// ───────────────────────── Running ─────────────────────────

/** Lease-based lock: only one process runs automation at a time; a crashed holder's lease expires. */
async function acquire(name: string, ms: number) {
  const holder = randomUUID();
  const rows = await prisma.$queryRaw<{ holder: string }[]>`
    INSERT INTO "JobLock" ("name", "lockedUntil", "holder") VALUES (${name}, now() + ${`${ms} milliseconds`}::interval, ${holder})
    ON CONFLICT ("name") DO UPDATE SET "lockedUntil" = EXCLUDED."lockedUntil", "holder" = EXCLUDED."holder" WHERE "JobLock"."lockedUntil" < now()
    RETURNING "holder"`;
  return rows[0]?.holder === holder ? holder : null;
}
const release = (name: string, holder: string) => prisma.$executeRaw`DELETE FROM "JobLock" WHERE "name" = ${name} AND "holder" = ${holder}`;

async function runOne(def: RuleDef, trigger: RunTrigger, actor: SessionUser, startedBy: SessionUser | null, only?: (ctx: Ctx) => Promise<Result>) {
  const rows = await ruleRows();
  const eff = effective(def, rows.get(def.key));
  const run = await prisma.automationRun.create({ data: { rule: def.key, trigger, startedById: startedBy?.id } });
  let state = eff.state;
  const ctx: Ctx = { actor, trigger, params: eff.params, state, enabledAt: eff.enabledAt, setState: (s) => { state = s; ctx.state = s; } };
  try {
    const r = await (only ?? def.run)(ctx);
    if (state !== eff.state)
      await prisma.automationRule.upsert({
        where: { key: def.key },
        create: { key: def.key, enabled: eff.enabled, params: eff.params as Prisma.InputJsonValue, state: state as Prisma.InputJsonValue, enabledAt: eff.enabledAt },
        update: { state: state as Prisma.InputJsonValue },
      });
    return prisma.automationRun.update({ where: { id: run.id }, data: { status: "SUCCESS", finishedAt: new Date(), checked: r.checked, actions: r.actions, summary: r.summary.slice(0, 2000) } });
  } catch (e) {
    return prisma.automationRun.update({ where: { id: run.id }, data: { status: "FAILED", finishedAt: new Date(), error: (e instanceof Error ? e.message : String(e)).slice(0, 2000) } });
  }
}

/** Run every switched-on rule (scheduler, cron endpoint or "Run all now"). Skips if another run holds the lock. */
export async function runAutomations(trigger: RunTrigger, startedBy: SessionUser | null = null) {
  const holder = await acquire("automation", 15 * 60_000);
  if (!holder) return { skipped: true as const, runs: [] };
  try {
    const actor = await systemActor();
    const rows = await ruleRows();
    const runs = [];
    for (const def of RULES) {
      if (!effective(def, rows.get(def.key)).enabled) continue;
      // Lead rules share a per-rule lock with the instant new-lead path, so the round robin never races.
      const ruleLock = LEAD_RULES.has(def.key) ? await acquire(`rule:${def.key}`, 5 * 60_000) : "none";
      if (!ruleLock) continue;
      try {
        runs.push(await runOne(def, trigger, actor, startedBy));
      } finally {
        if (ruleLock !== "none") await release(`rule:${def.key}`, ruleLock);
      }
    }
    return { skipped: false as const, runs };
  } finally {
    await release("automation", holder);
  }
}

/** Run one rule now (Super Admin), even if it is switched off — useful to preview what it would do. Lead rules still need to be on. */
export async function runRuleNow(key: string) {
  const user = await requirePermission("settings", "edit");
  const def = getRule(key);
  if (!def) throw new AppError("Unknown rule.");
  const holder = await acquire("automation", 15 * 60_000);
  if (!holder) throw new AppError("Automation is already running. Try again in a minute.");
  try {
    const run = await runOne(def, "MANUAL", await systemActor(), user);
    await prisma.$transaction((tx) => audit(tx, user, { action: "AUTOMATION_RUN", entity: "AutomationRule", entityId: key, summary: `Ran "${def.title}" by hand: ${run.status.toLowerCase()}${run.summary ? ` — ${run.summary}` : run.error ? ` — ${run.error}` : ""}` }));
    return run;
  } finally {
    await release("automation", holder);
  }
}

export async function runAllNow() {
  const user = await requirePermission("settings", "edit");
  const r = await runAutomations("MANUAL", user);
  if (r.skipped) throw new AppError("Automation is already running. Try again in a minute.");
  await prisma.$transaction((tx) => audit(tx, user, { action: "AUTOMATION_RUN", entity: "AutomationRule", summary: `Ran all switched-on automation rules by hand (${r.runs.length} rule(s))` }));
  return r;
}

/** Called right after a lead is captured: apply the lead rules to just that lead. */
export async function applyNewLeadRules(leadId: string) {
  const rows = await ruleRows();
  const actor = await systemActor();
  for (const key of ["AUTO_ASSIGN", "FIRST_FOLLOW_UP"] as const) {
    const def = getRule(key)!;
    if (!effective(def, rows.get(key)).enabled) continue;
    const holder = await acquire(`rule:${key}`, 60_000);
    if (!holder) continue; // the sweep will pick it up
    try {
      await runOne(def, "WEBHOOK", actor, null, (ctx) => (key === "AUTO_ASSIGN" ? autoAssign(ctx, leadId) : firstFollowUp(ctx, leadId)));
    } finally {
      await release(`rule:${key}`, holder);
    }
  }
}

// ───────────────────────── Settings ─────────────────────────

export async function listRules() {
  await requirePermission("settings", "view");
  const rows = await ruleRows();
  const last = await prisma.$queryRaw<{ rule: string; id: string }[]>`SELECT DISTINCT ON ("rule") "rule", "id" FROM "AutomationRun" ORDER BY "rule", "startedAt" DESC`;
  const runs = await prisma.automationRun.findMany({ where: { id: { in: last.map((l) => l.id) } } });
  const byRule = new Map(runs.map((r) => [r.rule, r]));
  return RULES.map((def) => {
    const row = rows.get(def.key);
    return { key: def.key, title: def.title, description: def.description, group: def.group, ...effective(def, row), updatedAt: row?.updatedAt ?? null, lastRun: byRule.get(def.key) ?? null };
  });
}

/** Save a rule's switch and settings. Switching a lead rule on stamps the time, so it never acts on older leads. */
export async function saveRule(key: string, enabled: boolean, rawParams: Record<string, unknown>) {
  const actor = await requirePermission("settings", "edit");
  const def = getRule(key);
  if (!def) throw new AppError("Unknown rule.");
  const params = def.params.parse(rawParams);
  if (params.userIds) await assertUsers(params.userIds as string[], "userIds");
  if (params.recipientIds) await assertUsers(params.recipientIds as string[], "recipientIds");
  const rows = await ruleRows();
  const before = effective(def, rows.get(key));
  const turningOn = enabled && !before.enabled;
  return prisma.$transaction(async (tx) => {
    const saved = await tx.automationRule.upsert({
      where: { key },
      create: { key, enabled, params: params as Prisma.InputJsonValue, enabledAt: enabled ? new Date() : null, updatedById: actor.id },
      update: { enabled, params: params as Prisma.InputJsonValue, updatedById: actor.id, ...(turningOn ? { enabledAt: new Date() } : {}) },
    });
    const changes = [before.enabled !== enabled ? (enabled ? "switched on" : "switched off") : null, JSON.stringify(before.params) !== JSON.stringify(params) ? "settings changed" : null].filter(Boolean);
    await audit(tx, actor, { action: "AUTOMATION_RULE", entity: "AutomationRule", entityId: key, summary: `Automation "${def.title}": ${changes.join(", ") || "saved (no changes)"}`, before: { enabled: before.enabled, params: before.params }, after: { enabled, params } });
    return saved;
  });
}

async function assertUsers(ids: string[], field: string) {
  if (!ids.length) return;
  const n = await prisma.user.count({ where: { id: { in: ids }, isActive: true, isSystem: false } });
  if (n !== new Set(ids).size) throw new AppError("Choose active users only.", 400, { [field]: "Includes an inactive or unknown user." });
}

export async function listAutomationRuns(rule: string | undefined, skip: number, take: number) {
  await requirePermission("settings", "view");
  const where = rule ? { rule } : {};
  const [rows, total] = await Promise.all([
    prisma.automationRun.findMany({ where, orderBy: { startedAt: "desc" }, skip, take, include: { startedBy: { select: { name: true } } } }),
    prisma.automationRun.count({ where }),
  ]);
  return { rows, total };
}
