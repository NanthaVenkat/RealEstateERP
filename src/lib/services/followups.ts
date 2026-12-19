import "server-only";
import { z } from "zod";
import type { FollowUpStatus, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { getCurrentUser, requirePermission } from "../auth";
import { audit } from "../audit";
import { AppError, NotFoundError } from "../errors";
import { fmtDateTime, istDayStart } from "../format";
import { resolveRange } from "../date-range";

import { followUpPlanSchema, nextFollowUpShape, nextPlan, refineNext, reqIstDateTime, type FollowUpPlanInput } from "../validation/crm";
import { assertActiveUser, closeFollowUpTx, createFollowUpTx, userNames } from "./crm-core";

/**
 * Follow-up worklist. Categories are derived on IST day boundaries:
 *   Due today = pending and due today · Overdue = pending and due before today · Upcoming = pending and due after today
 *   Unassigned = pending with no owner · Completed / Missed / Cancelled = closed with that status.
 */
export const FOLLOW_UP_VIEWS = [
  ["today", "Due today"], ["overdue", "Overdue"], ["upcoming", "Upcoming"], ["unassigned", "Unassigned"],
  ["completed", "Completed"], ["missed", "Missed"], ["cancelled", "Cancelled"], ["all", "All"],
] as const;
export type FollowUpView = (typeof FOLLOW_UP_VIEWS)[number][0];

const DAY = 86400_000;

export function viewWhere(view: string | undefined, now = new Date()): Prisma.FollowUpWhereInput {
  const today = istDayStart(now);
  const tomorrow = new Date(today.getTime() + DAY);
  switch (view) {
    case "overdue": return { status: "PENDING", dueAt: { lt: today } };
    case "upcoming": return { status: "PENDING", dueAt: { gte: tomorrow } };
    case "unassigned": return { status: "PENDING", assigneeId: null };
    case "completed": return { status: "COMPLETED" };
    case "missed": return { status: "MISSED" };
    case "cancelled": return { status: "CANCELLED" };
    case "all": return {};
    default: return { status: "PENDING", dueAt: { gte: today, lt: tomorrow } };
  }
}

export type FollowUpFilters = { view?: string; assignee?: string; q?: string; channel?: string; project?: string };

function filterWhere(f: FollowUpFilters, meId: string | null): Prisma.FollowUpWhereInput {
  const and: Prisma.FollowUpWhereInput[] = [];
  if (f.assignee === "me" && meId) and.push({ assigneeId: meId });
  else if (f.assignee === "none") and.push({ assigneeId: null });
  else if (f.assignee) and.push({ assigneeId: f.assignee });
  if (f.channel) and.push({ channel: f.channel as never });
  if (f.project) and.push({ lead: { projectId: f.project } });
  const q = f.q?.trim();
  if (q) {
    const digits = q.replace(/\D/g, "");
    and.push({
      OR: [
        { code: { contains: q, mode: "insensitive" } },
        { action: { contains: q, mode: "insensitive" } },
        { lead: { code: { contains: q, mode: "insensitive" } } },
        { lead: { customer: { name: { contains: q, mode: "insensitive" } } } },
        ...(digits.length >= 4 ? [{ lead: { customer: { mobile: { contains: digits } } } }] : []),
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

export async function listFollowUps(f: FollowUpFilters & { skip: number; take: number }) {
  const actor = await requirePermission("followups", "view");
  const base = filterWhere(f, actor.id);
  const view = (FOLLOW_UP_VIEWS.map((v) => v[0]) as string[]).includes(f.view ?? "") ? (f.view as FollowUpView) : "today";
  const where: Prisma.FollowUpWhereInput = { AND: [base, viewWhere(view)] };
  const closed = ["completed", "missed", "cancelled"].includes(view);
  const [rows, total, counts] = await Promise.all([
    prisma.followUp.findMany({
      where, skip: f.skip, take: f.take,
      orderBy: closed ? [{ closedAt: "desc" }] : view === "all" ? [{ dueAt: "desc" }] : [{ dueAt: "asc" }],
      include: {
        assignee: { select: { id: true, name: true } },
        closedBy: { select: { name: true } },
        siteVisit: { select: { id: true, code: true } },
        lead: { select: { id: true, code: true, status: true, priority: true, customer: { select: { id: true, name: true, mobile: true } }, project: { select: { id: true, name: true } } } },
      },
    }),
    prisma.followUp.count({ where }),
    Promise.all(FOLLOW_UP_VIEWS.map(([v]) => prisma.followUp.count({ where: { AND: [base, viewWhere(v)] } }))),
  ]);
  return { rows, total, view, counts: Object.fromEntries(FOLLOW_UP_VIEWS.map(([v], i) => [v, counts[i]])) as Record<FollowUpView, number> };
}

// ───────────────────────── Mutations ─────────────────────────

export { followUpPlanSchema };

export async function scheduleFollowUp(leadId: string, input: FollowUpPlanInput) {
  const actor = await requirePermission("followups", "create");
  await assertActiveUser(input.assigneeId, "assigneeId");
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new NotFoundError("Lead");
    return createFollowUpTx(tx, actor, lead, { ...input, assigneeId: input.assigneeId ?? lead.assigneeId });
  });
}

export const completeSchema = z
  .object({ outcome: z.string({ error: "Record what happened." }).trim().min(1, "Record what happened.").max(2000), ...nextFollowUpShape })
  .superRefine((d, ctx) => refineNext(d, ctx));
export const missSchema = z
  .object({ outcome: z.string({ error: "Give the reason it was missed." }).trim().min(1, "Give the reason it was missed.").max(2000), ...nextFollowUpShape })
  .superRefine((d, ctx) => refineNext(d, ctx));
export const postponeSchema = z.object({
  dueAt: reqIstDateTime("New date/time"),
  reason: z.string({ error: "Give the reason for postponing." }).trim().min(1, "Give the reason for postponing.").max(1000),
});
export const cancelSchema = z.object({ reason: z.string({ error: "Give the reason." }).trim().min(1, "Give the reason.").max(1000) });

async function loadPending(tx: Prisma.TransactionClient, id: string) {
  const fu = await tx.followUp.findUnique({ where: { id }, include: { lead: true } });
  if (!fu) throw new NotFoundError("Follow-up");
  if (fu.status !== "PENDING") throw new AppError(`${fu.code} is already ${fu.status.toLowerCase()}.`, 409);
  return fu;
}

/** Complete (or mark missed) a follow-up, optionally scheduling the next one in the same step. */
export async function closeFollowUp(id: string, status: Extract<FollowUpStatus, "COMPLETED" | "MISSED">, input: z.infer<typeof completeSchema>) {
  const actor = await requirePermission("followups", "edit");
  await assertActiveUser(input.nextAssigneeId, "nextAssigneeId");
  const plan = nextPlan(input);
  return prisma.$transaction(async (tx) => {
    const fu = await loadPending(tx, id);
    const now = new Date();
    await closeFollowUpTx(tx, actor, fu.lead, fu, status, input.outcome, now);
    if (status === "COMPLETED") {
      const upd: Prisma.LeadUpdateInput = {};
      if (!fu.lead.lastActivityAt || now > fu.lead.lastActivityAt) upd.lastActivityAt = now;
      if (Object.keys(upd).length) await tx.lead.update({ where: { id: fu.leadId }, data: upd });
    }
    if (plan) await createFollowUpTx(tx, actor, fu.lead, { ...plan, assigneeId: plan.assigneeId ?? fu.assigneeId ?? fu.lead.assigneeId });
    return fu;
  });
}

export async function postponeFollowUp(id: string, input: z.infer<typeof postponeSchema>) {
  const actor = await requirePermission("followups", "edit");
  if (input.dueAt.getTime() < Date.now() - 5 * 60_000) throw new AppError("The new date/time is in the past.", 400, { dueAt: "Choose a future date/time." });
  return prisma.$transaction(async (tx) => {
    const fu = await loadPending(tx, id);
    if (fu.dueAt.getTime() === input.dueAt.getTime()) throw new AppError("Choose a different date/time.", 400, { dueAt: "Same as the current due time." });
    const res = await tx.followUp.updateMany({ where: { id, status: "PENDING", dueAt: fu.dueAt }, data: { dueAt: input.dueAt, postponeCount: { increment: 1 } } });
    if (res.count !== 1) throw new AppError(`${fu.code} was changed by someone else. Reload and try again.`, 409);
    const body = `${fu.code} moved from ${fmtDateTime(fu.dueAt)} to ${fmtDateTime(input.dueAt)}: ${input.reason}`;
    await tx.leadActivity.create({ data: { leadId: fu.leadId, followUpId: id, type: "FOLLOW_UP_POSTPONED", occurredAt: new Date(), body, authorId: actor.id } });
    await audit(tx, actor, { action: "POSTPONE", entity: "FollowUp", entityId: id, summary: `${fu.code} (${fu.lead.code}) postponed`, before: { dueAt: fu.dueAt }, after: { dueAt: input.dueAt, reason: input.reason } });
    return fu;
  });
}

export async function cancelFollowUp(id: string, reason: string) {
  const actor = await requirePermission("followups", "edit");
  return prisma.$transaction(async (tx) => {
    const fu = await loadPending(tx, id);
    await closeFollowUpTx(tx, actor, fu.lead, fu, "CANCELLED", reason);
    return fu;
  });
}

/** Give pending follow-ups a new owner (or none). Each change is logged. */
export async function reassignFollowUps(ids: string[], toUserId: string | null) {
  const actor = await requirePermission("followups", "edit");
  if (!ids.length) throw new AppError("Select at least one follow-up.");
  if (ids.length > 500) throw new AppError("Reassign at most 500 follow-ups at a time.");
  await assertActiveUser(toUserId, "toUserId");
  return prisma.$transaction(async (tx) => {
    const rows = await tx.followUp.findMany({ where: { id: { in: ids } }, include: { lead: { select: { id: true, code: true } } } });
    if (rows.length !== new Set(ids).size) throw new NotFoundError("Follow-up");
    const closed = rows.filter((r) => r.status !== "PENDING");
    if (closed.length) throw new AppError(`Only pending follow-ups can be reassigned (${closed.map((r) => r.code).slice(0, 5).join(", ")} are closed).`);
    const names = await userNames([toUserId, ...rows.map((r) => r.assigneeId)]);
    let changed = 0;
    for (const r of rows) {
      if (r.assigneeId === toUserId) continue;
      await tx.followUp.update({ where: { id: r.id }, data: { assigneeId: toUserId } });
      const from = r.assigneeId ? names.get(r.assigneeId) ?? "previous owner" : "Unassigned";
      const to = toUserId ? names.get(toUserId) ?? "new owner" : "Unassigned";
      await audit(tx, actor, { action: "ASSIGN", entity: "FollowUp", entityId: r.id, summary: `${r.code} (${r.lead.code}) reassigned: ${from} → ${to}`, before: { assigneeId: r.assigneeId }, after: { assigneeId: toUserId } });
      changed++;
    }
    return changed;
  }, { timeout: 60_000 });
}

// ───────────────────────── Reports & reminders ─────────────────────────

/** Employee-wise follow-up performance for a period (by due date), plus the live open queue per owner. */
export async function followUpReport(preset?: string, from?: string, to?: string) {
  await requirePermission("followups", "view");
  const range = resolveRange(preset, from, to);
  const today = istDayStart();
  const due: Prisma.FollowUpWhereInput = range.from || range.to ? { dueAt: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } } : {};
  const [inPeriod, openNow] = await Promise.all([
    prisma.followUp.findMany({ where: due, select: { assigneeId: true, status: true, dueAt: true, closedAt: true, postponeCount: true } }),
    prisma.followUp.groupBy({ by: ["assigneeId"], where: { status: "PENDING" }, _count: true }),
  ]);
  const overdueNow = await prisma.followUp.groupBy({ by: ["assigneeId"], where: { status: "PENDING", dueAt: { lt: today } }, _count: true });
  type Row = { assigneeId: string | null; name: string; due: number; completed: number; onTime: number; missed: number; cancelled: number; postponed: number; openNow: number; overdueNow: number };
  const map = new Map<string | null, Row>();
  const row = (id: string | null) => {
    let r = map.get(id);
    if (!r) map.set(id, (r = { assigneeId: id, name: "", due: 0, completed: 0, onTime: 0, missed: 0, cancelled: 0, postponed: 0, openNow: 0, overdueNow: 0 }));
    return r;
  };
  for (const f of inPeriod) {
    const r = row(f.assigneeId);
    r.due++;
    if (f.postponeCount > 0) r.postponed++;
    if (f.status === "COMPLETED") {
      r.completed++;
      // On time = closed before the end of the IST day it was (finally) due.
      if (f.closedAt && f.closedAt.getTime() < istDayStart(f.dueAt).getTime() + DAY) r.onTime++;
    } else if (f.status === "MISSED") r.missed++;
    else if (f.status === "CANCELLED") r.cancelled++;
  }
  for (const g of openNow) row(g.assigneeId).openNow = g._count;
  for (const g of overdueNow) row(g.assigneeId).overdueNow = g._count;
  const names = await userNames([...map.keys()]);
  const rows = [...map.values()].map((r) => ({ ...r, name: r.assigneeId ? names.get(r.assigneeId) ?? "Unknown" : "Unassigned" }));
  rows.sort((a, b) => (a.assigneeId === null ? 1 : b.assigneeId === null ? -1 : b.due - a.due || a.name.localeCompare(b.name)));
  return { range, rows };
}

/** In-app reminders for the signed-in user: their follow-ups and visits needing attention. */
export async function myReminders() {
  const u = await getCurrentUser();
  if (!u) return null;
  const today = istDayStart();
  const tomorrow = new Date(today.getTime() + DAY);
  const [overdue, dueToday, visitsToday, unassigned, next] = await Promise.all([
    prisma.followUp.count({ where: { assigneeId: u.id, status: "PENDING", dueAt: { lt: today } } }),
    prisma.followUp.count({ where: { assigneeId: u.id, status: "PENDING", dueAt: { gte: today, lt: tomorrow } } }),
    prisma.siteVisit.count({ where: { coordinatorId: u.id, status: "SCHEDULED", scheduledAt: { gte: today, lt: tomorrow } } }),
    prisma.followUp.count({ where: { assigneeId: null, status: "PENDING" } }),
    prisma.followUp.findMany({
      where: { assigneeId: u.id, status: "PENDING", dueAt: { lt: tomorrow } }, orderBy: { dueAt: "asc" }, take: 6,
      select: { id: true, code: true, dueAt: true, action: true, lead: { select: { id: true, code: true, customer: { select: { name: true } } } } },
    }),
  ]);
  return { overdue, dueToday, visitsToday, unassigned, next };
}

