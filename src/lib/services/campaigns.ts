import "server-only";
import { z } from "zod";
import { Prisma, type CampaignPlatform, type CampaignStatus, type SpendAllocation } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit, diff } from "../audit";
import { nextCode } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { istDayStart } from "../format";
import { optDate, optId, optInt, optMoney, optStr, reqDate, reqStr } from "../validation/common";
import { headerKey, parseNumber, parseWall, readSheet, wallToDate } from "../sheet";

export const CAMPAIGN_PLATFORMS: CampaignPlatform[] = ["FACEBOOK", "INSTAGRAM", "FACEBOOK_INSTAGRAM", "GOOGLE", "WEBSITE", "OTHER"];
export const CAMPAIGN_STATUSES: CampaignStatus[] = ["DRAFT", "SCHEDULED", "LIVE", "PAUSED", "COMPLETED", "CANCELLED"];
export const ALLOCATION_METHODS: SpendAllocation[] = ["UNALLOCATED", "EQUAL", "PERCENT"];
export const PLATFORM_LABEL: Record<CampaignPlatform, string> = {
  FACEBOOK: "Facebook", INSTAGRAM: "Instagram", FACEBOOK_INSTAGRAM: "Facebook + Instagram", GOOGLE: "Google", WEBSITE: "Website", OTHER: "Other",
};
export const ALLOCATION_LABEL: Record<SpendAllocation, string> = {
  UNALLOCATED: "Shared / unallocated", EQUAL: "Equal split (chosen by BBIT)", PERCENT: "Percentage per project",
};

/** IST calendar date (UTC midnight) of an instant, for comparing with date-only columns. */
export function istDate(d: Date = new Date()) {
  const s = istDayStart(d);
  return new Date(s.getTime() + 5.5 * 3600_000);
}

const pct = z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number({ error: "Enter a percentage." }).gt(0, "Must be above 0.").max(100, "Cannot exceed 100.").nullable());

export const campaignSchema = z
  .object({
    name: reqStr("Campaign name", 200),
    platform: z.enum(CAMPAIGN_PLATFORMS as [CampaignPlatform, ...CampaignPlatform[]], { error: "Choose a platform." }),
    placement: optStr(200),
    objective: optStr(300),
    externalId: optStr(100).refine((v) => v == null || /^\d{5,25}$/.test(v), "A Meta campaign ID is digits only (find it in Ads Manager)."),
    ownerId: optId,
    status: z.enum(CAMPAIGN_STATUSES as [CampaignStatus, ...CampaignStatus[]]),
    startDate: reqDate("Start date"),
    endDate: optDate,
    approvedBudget: optMoney,
    allocatedBudget: optMoney,
    allocationMethod: z.enum(ALLOCATION_METHODS as [SpendAllocation, ...SpendAllocation[]]),
    notes: optStr(2000),
    projects: z.array(z.object({ projectId: z.string().min(1), allocationPct: pct })).max(50),
  })
  .superRefine((c, ctx) => {
    if (c.endDate && c.endDate < c.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "End date must be on or after the start date." });
    if (c.approvedBudget != null && c.allocatedBudget != null && c.allocatedBudget > c.approvedBudget)
      ctx.addIssue({ code: "custom", path: ["allocatedBudget"], message: "Allocated budget cannot exceed the approved budget." });
    if (new Set(c.projects.map((p) => p.projectId)).size !== c.projects.length) ctx.addIssue({ code: "custom", path: ["projects"], message: "A project is listed twice." });
    if (c.allocationMethod !== "UNALLOCATED" && c.projects.length === 0)
      ctx.addIssue({ code: "custom", path: ["allocationMethod"], message: "Link at least one project to allocate spend." });
    if (c.allocationMethod === "PERCENT") {
      if (c.projects.some((p) => p.allocationPct == null)) ctx.addIssue({ code: "custom", path: ["projects"], message: "Enter a percentage for every linked project." });
      const sum = c.projects.reduce((a, p) => a + (p.allocationPct ?? 0), 0);
      if (sum > 100.0001) ctx.addIssue({ code: "custom", path: ["projects"], message: `Percentages add up to ${sum}%; they cannot exceed 100%.` });
    }
  });
export type CampaignInput = z.infer<typeof campaignSchema>;

/** Build the `projects` array from form fields: projectIds (multi) + pct_<projectId>. */
export function campaignFormToObject(fd: FormData) {
  const o: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$ACTION") && !k.startsWith("pct_") && k !== "projectIds") o[k] = v;
  o.projects = fd.getAll("projectIds").map(String).filter(Boolean).map((id) => ({ projectId: id, allocationPct: fd.get(`pct_${id}`) ?? null }));
  return o;
}

export type CampaignFilters = { q?: string; status?: string; platform?: string; project?: string; owner?: string; archived?: string };

export function campaignWhere(f: CampaignFilters): Prisma.CampaignWhereInput {
  const where: Prisma.CampaignWhereInput = { isArchived: f.archived === "1" };
  if (f.q) where.OR = [{ name: { contains: f.q, mode: "insensitive" } }, { code: { contains: f.q, mode: "insensitive" } }, { externalId: { contains: f.q } }];
  if (f.status && CAMPAIGN_STATUSES.includes(f.status as CampaignStatus)) where.status = f.status as CampaignStatus;
  if (f.platform && CAMPAIGN_PLATFORMS.includes(f.platform as CampaignPlatform)) where.platform = f.platform as CampaignPlatform;
  if (f.project) where.projects = { some: { projectId: f.project } };
  if (f.owner) where.ownerId = f.owner;
  return where;
}

// ───────────────────────── Metrics ─────────────────────────

export type Period = { from: Date | null; to: Date | null };
export type CampaignMetrics = { spend: number; leads: number; qualified: number; visits: number; bookings: number };

/**
 * Effective spend per campaign. For a day with a SYNC row, only the synced amount counts; otherwise the
 * manual/imported amount counts — so the same day is never counted twice. Period bounds are IST instants.
 */
export async function effectiveSpend(campaignIds: string[] | null, period?: Period) {
  const conds: Prisma.Sql[] = [
    Prisma.sql`(s."source" = 'SYNC' OR NOT EXISTS (SELECT 1 FROM "CampaignSpend" y WHERE y."campaignId" = s."campaignId" AND y."spendDate" = s."spendDate" AND y."source" = 'SYNC'))`,
  ];
  if (campaignIds) {
    if (campaignIds.length === 0) return new Map<string, number>();
    conds.push(Prisma.sql`s."campaignId" IN (${Prisma.join(campaignIds)})`);
  }
  if (period?.from) conds.push(Prisma.sql`s."spendDate" >= ${istDate(period.from)}::date`);
  if (period?.to) conds.push(Prisma.sql`s."spendDate" < ${istDate(period.to)}::date`);
  const rows = await prisma.$queryRaw<{ campaignId: string; total: Prisma.Decimal }[]>`
    SELECT s."campaignId", SUM(s."amount") AS total FROM "CampaignSpend" s WHERE ${Prisma.join(conds, " AND ")} GROUP BY s."campaignId"`;
  return new Map(rows.map((r) => [r.campaignId, Number(r.total)]));
}

/** Lead results per campaign: leads received in the period, and how many of those reached each stage. */
export async function leadResults(campaignIds: string[], period?: Period) {
  const out = new Map<string, Omit<CampaignMetrics, "spend">>();
  if (!campaignIds.length) return out;
  const receivedAt = period && (period.from || period.to) ? { ...(period.from ? { gte: period.from } : {}), ...(period.to ? { lt: period.to } : {}) } : undefined;
  const base: Prisma.LeadWhereInput = { campaignId: { in: campaignIds }, ...(receivedAt ? { receivedAt } : {}) };
  const [all, q, v, b] = await Promise.all([
    prisma.lead.groupBy({ by: ["campaignId"], where: base, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["campaignId"], where: { ...base, qualifiedAt: { not: null } }, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["campaignId"], where: { ...base, visitedAt: { not: null } }, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["campaignId"], where: { ...base, bookedAt: { not: null } }, _count: { _all: true } }),
  ]);
  for (const id of campaignIds) out.set(id, { leads: 0, qualified: 0, visits: 0, bookings: 0 });
  for (const r of all) out.get(r.campaignId!)!.leads = r._count._all;
  for (const r of q) out.get(r.campaignId!)!.qualified = r._count._all;
  for (const r of v) out.get(r.campaignId!)!.visits = r._count._all;
  for (const r of b) out.get(r.campaignId!)!.bookings = r._count._all;
  return out;
}

export async function campaignMetrics(ids: string[], period?: Period) {
  const [spend, results] = await Promise.all([effectiveSpend(ids, period), leadResults(ids, period)]);
  const m = new Map<string, CampaignMetrics>();
  for (const id of ids) m.set(id, { spend: spend.get(id) ?? 0, ...(results.get(id) ?? { leads: 0, qualified: 0, visits: 0, bookings: 0 }) });
  return m;
}

/** Cost per X; null when there is nothing to divide by (shown as "—", never ₹0). */
export const costPer = (spend: number, n: number) => (n > 0 ? spend / n : null);
export const rate = (n: number, d: number) => (d > 0 ? n / d : null);

// ───────────────────────── Queries ─────────────────────────

export async function listCampaigns(f: CampaignFilters & { skip: number; take: number }) {
  await requirePermission("marketing", "view");
  const where = campaignWhere(f);
  const [rows, total] = await Promise.all([
    prisma.campaign.findMany({
      where,
      include: { owner: { select: { name: true } }, projects: { include: { project: { select: { id: true, name: true } } } } },
      orderBy: [{ startDate: "desc" }, { code: "desc" }],
      skip: f.skip,
      take: f.take,
    }),
    prisma.campaign.count({ where }),
  ]);
  const metrics = await campaignMetrics(rows.map((r) => r.id));
  return { rows: rows.map((r) => ({ ...r, metrics: metrics.get(r.id)! })), total };
}

export async function campaignOptions() {
  return prisma.campaign.findMany({ where: { isArchived: false }, select: { id: true, name: true, code: true, platform: true }, orderBy: { startDate: "desc" } });
}

export async function getCampaign(id: string) {
  await requirePermission("marketing", "view");
  const c = await prisma.campaign.findUnique({
    where: { id },
    include: {
      owner: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
      projects: { include: { project: { select: { id: true, name: true, code: true, city: true, locality: true } } }, orderBy: { project: { name: "asc" } } },
      spend: { orderBy: { spendDate: "desc" }, include: { recordedBy: { select: { name: true } } } },
    },
  });
  if (!c) throw new NotFoundError("Campaign");
  const metrics = (await campaignMetrics([id])).get(id)!;
  const budget = c.allocatedBudget ?? c.approvedBudget;
  const remaining = budget != null ? Number(budget) - metrics.spend : null;

  // Project-wise performance: leads by enquired project; spend attributed only per the chosen allocation method.
  const leadsByProject = await prisma.lead.groupBy({ by: ["projectId"], where: { campaignId: id }, _count: { _all: true } });
  const qualByProject = await prisma.lead.groupBy({ by: ["projectId"], where: { campaignId: id, qualifiedAt: { not: null } }, _count: { _all: true } });
  const n = c.projects.length;
  const projectRows = c.projects.map((cp) => {
    const share = c.allocationMethod === "EQUAL" ? 1 / n : c.allocationMethod === "PERCENT" ? Number(cp.allocationPct ?? 0) / 100 : null;
    const spend = share == null ? null : metrics.spend * share;
    const leads = leadsByProject.find((l) => l.projectId === cp.projectId)?._count._all ?? 0;
    const qualified = qualByProject.find((l) => l.projectId === cp.projectId)?._count._all ?? 0;
    return { ...cp.project, allocationPct: cp.allocationPct ? Number(cp.allocationPct) : null, share, spend, leads, qualified, cpl: spend == null ? null : costPer(spend, leads) };
  });
  const allocated = projectRows.reduce((a, p) => a + (p.spend ?? 0), 0);
  const otherLeads = leadsByProject.filter((l) => !c.projects.some((p) => p.projectId === l.projectId)).reduce((a, l) => a + l._count._all, 0);
  return { ...c, metrics, remaining, projectRows, unallocatedSpend: metrics.spend - allocated, otherLeads };
}

// ───────────────────────── Mutations ─────────────────────────

async function assertRefs(input: CampaignInput) {
  if (input.ownerId && !(await prisma.user.findFirst({ where: { id: input.ownerId, isActive: true } })))
    throw new AppError("Campaign owner must be an active user.", 400, { ownerId: "Choose an active user." });
  if (input.projects.length) {
    const found = await prisma.project.count({ where: { id: { in: input.projects.map((p) => p.projectId) }, isArchived: false } });
    if (found !== input.projects.length) throw new AppError("One of the linked projects does not exist or is archived.", 400, { projects: "Choose active projects." });
  }
}

const projectData = (input: CampaignInput) =>
  input.projects.map((p) => ({ projectId: p.projectId, allocationPct: input.allocationMethod === "PERCENT" ? p.allocationPct : null }));

/** One Meta campaign can be linked to only one ERP campaign. */
async function assertExternalFree(externalId: string | null, selfId?: string) {
  if (!externalId) return;
  const other = await prisma.campaign.findFirst({ where: { externalId, ...(selfId ? { id: { not: selfId } } : {}) }, select: { code: true } });
  if (other) throw new AppError(`That Meta campaign is already linked to ${other.code}.`, 400, { externalId: `Linked to ${other.code}.` });
}

export async function createCampaign(input: CampaignInput) {
  const actor = await requirePermission("marketing", "create");
  await assertRefs(input);
  await assertExternalFree(input.externalId);
  const { projects, ...data } = input;
  return prisma.$transaction(async (tx) => {
    const code = await nextCode(tx, "campaign");
    const c = await tx.campaign.create({ data: { ...data, code, createdById: actor.id, projects: { create: projectData(input) } } });
    await audit(tx, actor, { action: "CREATE", entity: "Campaign", entityId: c.id, summary: `Created campaign ${code} ${c.name}`, after: { ...c, projects } });
    return c;
  });
}

export async function updateCampaign(id: string, input: CampaignInput) {
  const actor = await requirePermission("marketing", "edit");
  await assertRefs(input);
  await assertExternalFree(input.externalId, id);
  const { projects, ...data } = input;
  return prisma.$transaction(async (tx) => {
    const before = await tx.campaign.findUnique({ where: { id }, include: { projects: true } });
    if (!before) throw new NotFoundError("Campaign");
    if (before.isArchived) throw new AppError("Archived campaigns cannot be edited. Restore it first.");
    const removed = before.projects.filter((p) => !projects.some((x) => x.projectId === p.projectId)).map((p) => p.projectId);
    if (removed.length) {
      const used = await tx.lead.count({ where: { campaignId: id, projectId: { in: removed } } });
      if (used) throw new AppError(`${used} lead(s) from this campaign enquired about a project you are unlinking. Keep the project linked (set its share to the right value instead).`, 400, { projects: "Project has campaign leads." });
    }
    const c = await tx.campaign.update({ where: { id }, data });
    await tx.campaignProject.deleteMany({ where: { campaignId: id } });
    await tx.campaignProject.createMany({ data: projectData(input).map((p) => ({ ...p, campaignId: id })) });
    const ch = diff(before as unknown as Record<string, unknown>, data);
    const beforeProjects = before.projects.map((p) => `${p.projectId}:${p.allocationPct ?? ""}`).sort().join(",");
    const afterProjects = projectData(input).map((p) => `${p.projectId}:${p.allocationPct ?? ""}`).sort().join(",");
    if (beforeProjects !== afterProjects) { ch.changed.push("projects"); ch.before.projects = beforeProjects; ch.after.projects = afterProjects; }
    if (ch.changed.length) await audit(tx, actor, { action: "UPDATE", entity: "Campaign", entityId: id, summary: `Updated ${c.code}: ${ch.changed.join(", ")}`, before: ch.before, after: ch.after });
    return c;
  });
}

export async function setCampaignArchived(id: string, archived: boolean) {
  const actor = await requirePermission("marketing", "delete");
  return prisma.$transaction(async (tx) => {
    const c = await tx.campaign.findUnique({ where: { id } });
    if (!c) throw new NotFoundError("Campaign");
    if (archived && c.status === "LIVE") throw new AppError("Pause or complete a live campaign before archiving it.");
    await tx.campaign.update({ where: { id }, data: { isArchived: archived } });
    await audit(tx, actor, { action: archived ? "ARCHIVE" : "RESTORE", entity: "Campaign", entityId: id, summary: `${archived ? "Archived" : "Restored"} ${c.code} ${c.name}` });
  });
}

// ───────────────────────── Spend ─────────────────────────

export const spendSchema = z.object({
  spendDate: reqDate("Date"),
  amount: z.preprocess((v) => (typeof v === "string" ? v.replace(/[,₹\s]/g, "") : v), z.coerce.number({ error: "Enter the amount spent." }).nonnegative("Amount cannot be negative.").max(1e10)),
  impressions: optInt("Impressions").refine((v) => v == null || v >= 0, "Cannot be negative."),
  reach: optInt("Reach").refine((v) => v == null || v >= 0, "Cannot be negative."),
  clicks: optInt("Clicks").refine((v) => v == null || v >= 0, "Cannot be negative."),
  notes: optStr(500),
});
export type SpendInput = z.infer<typeof spendSchema>;

function checkSpendDate(c: { startDate: Date; code: string }, date: Date) {
  if (date < c.startDate) throw new AppError(`Spend date is before the campaign start date.`, 400, { spendDate: "Before campaign start." });
  if (date > istDate()) throw new AppError("Spend cannot be recorded for a future date.", 400, { spendDate: "Future date." });
}

export async function addSpend(campaignId: string, input: SpendInput) {
  const actor = await requirePermission("marketing", "edit");
  return prisma.$transaction(async (tx) => {
    const c = await tx.campaign.findUnique({ where: { id: campaignId } });
    if (!c) throw new NotFoundError("Campaign");
    if (c.isArchived) throw new AppError("Archived campaigns cannot be changed.");
    checkSpendDate(c, input.spendDate);
    const existing = await tx.campaignSpend.findFirst({ where: { campaignId, spendDate: input.spendDate, source: { not: "SYNC" } } });
    if (existing) throw new AppError("Spend for this date is already recorded. Edit that entry instead.", 400, { spendDate: "Already recorded." });
    const s = await tx.campaignSpend.create({ data: { ...input, campaignId, source: "MANUAL", recordedById: actor.id } });
    await audit(tx, actor, { action: "SPEND_ADD", entity: "Campaign", entityId: campaignId, summary: `Recorded spend ₹${input.amount} for ${input.spendDate.toISOString().slice(0, 10)} on ${c.code}`, after: s });
    return s;
  });
}

export async function updateSpend(spendId: string, input: SpendInput) {
  const actor = await requirePermission("marketing", "edit");
  return prisma.$transaction(async (tx) => {
    const before = await tx.campaignSpend.findUnique({ where: { id: spendId }, include: { campaign: true } });
    if (!before) throw new NotFoundError("Spend entry");
    if (before.source === "SYNC") throw new AppError("Synced spend comes from the ad platform and cannot be edited here.");
    if (before.campaign.isArchived) throw new AppError("Archived campaigns cannot be changed.");
    checkSpendDate(before.campaign, input.spendDate);
    const s = await tx.campaignSpend.update({ where: { id: spendId }, data: { ...input, source: "MANUAL", recordedById: actor.id } });
    const ch = diff(before as unknown as Record<string, unknown>, input);
    if (ch.changed.length) await audit(tx, actor, { action: "SPEND_EDIT", entity: "Campaign", entityId: before.campaignId, summary: `Edited spend entry for ${before.spendDate.toISOString().slice(0, 10)} on ${before.campaign.code}: ${ch.changed.join(", ")}`, before: ch.before, after: ch.after });
    return s;
  });
}

export async function deleteSpend(spendId: string) {
  const actor = await requirePermission("marketing", "edit");
  return prisma.$transaction(async (tx) => {
    const s = await tx.campaignSpend.findUnique({ where: { id: spendId }, include: { campaign: true } });
    if (!s) throw new NotFoundError("Spend entry");
    if (s.source === "SYNC") throw new AppError("Synced spend cannot be deleted here.");
    if (s.campaign.isArchived) throw new AppError("Archived campaigns cannot be changed.");
    await tx.campaignSpend.delete({ where: { id: spendId } });
    await audit(tx, actor, { action: "SPEND_DELETE", entity: "Campaign", entityId: s.campaignId, summary: `Deleted spend entry ₹${s.amount} for ${s.spendDate.toISOString().slice(0, 10)} on ${s.campaign.code}`, before: s });
  });
}

const SPEND_COLS = {
  date: ["date", "day", "spenddate", "reportingstarts"],
  amount: ["amount", "spend", "amountspent", "amountspentinr", "cost"],
  impressions: ["impressions"],
  reach: ["reach"],
  clicks: ["clicks", "linkclicks", "clicksall"],
};
const pick = (vals: Record<string, unknown>, keys: string[]) => { for (const k of keys) if (vals[k] != null && vals[k] !== "") return vals[k]; return null; };

/**
 * Import daily spend for one campaign from .xlsx/.csv (columns: Date, Amount/Spend, Impressions, Reach, Clicks —
 * Meta Ads Manager daily exports work). All rows must be valid or nothing is saved. Existing manual/imported days
 * are updated, never duplicated.
 */
export async function importSpend(campaignId: string, file: File) {
  const actor = await requirePermission("marketing", "edit");
  const c = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!c) throw new NotFoundError("Campaign");
  if (c.isArchived) throw new AppError("Archived campaigns cannot be changed.");
  const sheet = await readSheet(file, { allowCsv: true });
  const keys = new Set(sheet.headers.map(headerKey));
  if (!SPEND_COLS.date.some((k) => keys.has(k)) || !SPEND_COLS.amount.some((k) => keys.has(k)))
    throw new AppError("The file needs a Date column and an Amount (or Spend) column.");
  const errors: string[] = [];
  const byDate = new Map<string, SpendInput>();
  const today = istDate();
  for (const r of sheet.rows) {
    const w = parseWall(pick(r.values, SPEND_COLS.date));
    const amount = parseNumber(pick(r.values, SPEND_COLS.amount));
    const ints = (["impressions", "reach", "clicks"] as const).map((k) => parseNumber(pick(r.values, SPEND_COLS[k])));
    if (!w) { errors.push(`Row ${r.rowNumber}: invalid or missing date.`); continue; }
    const date = wallToDate(w);
    if (amount == null || Number.isNaN(amount) || amount < 0) { errors.push(`Row ${r.rowNumber}: invalid amount.`); continue; }
    if (ints.some((n) => n != null && (Number.isNaN(n) || n < 0 || !Number.isInteger(n)))) { errors.push(`Row ${r.rowNumber}: impressions, reach and clicks must be whole numbers.`); continue; }
    if (date < c.startDate) { errors.push(`Row ${r.rowNumber}: date is before the campaign start.`); continue; }
    if (date > today) { errors.push(`Row ${r.rowNumber}: date is in the future.`); continue; }
    const key = date.toISOString().slice(0, 10);
    if (byDate.has(key)) { errors.push(`Row ${r.rowNumber}: ${key} appears more than once in the file.`); continue; }
    byDate.set(key, { spendDate: date, amount, impressions: ints[0], reach: ints[1], clicks: ints[2], notes: null });
  }
  if (errors.length) throw new AppError(`Nothing was imported. Fix these rows and retry: ${errors.slice(0, 8).join(" ")}${errors.length > 8 ? ` …and ${errors.length - 8} more.` : ""}`);
  if (!byDate.size) throw new AppError("The file has no spend rows.");
  return prisma.$transaction(async (tx) => {
    let created = 0, updated = 0;
    for (const s of byDate.values()) {
      const existing = await tx.campaignSpend.findFirst({ where: { campaignId, spendDate: s.spendDate, source: { not: "SYNC" } } });
      if (existing) { await tx.campaignSpend.update({ where: { id: existing.id }, data: { ...s, source: "IMPORT", recordedById: actor.id } }); updated++; }
      else { await tx.campaignSpend.create({ data: { ...s, campaignId, source: "IMPORT", recordedById: actor.id } }); created++; }
    }
    await audit(tx, actor, { action: "SPEND_IMPORT", entity: "Campaign", entityId: campaignId, summary: `Imported spend for ${c.code} from "${file.name}": ${created} new day(s), ${updated} updated`, after: { fileName: file.name, created, updated } });
    return { created, updated };
  }, { timeout: 60_000 });
}
