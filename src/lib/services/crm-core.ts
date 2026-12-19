import "server-only";
import type { FollowUp, FollowUpChannel, FollowUpStatus, LeadStatus, Prisma } from "@prisma/client";
import { prisma, type Tx } from "../db";
import type { SessionUser } from "../auth";
import { audit } from "../audit";
import { nextCode } from "../codes";
import { AppError } from "../errors";
import { fmtDateTime } from "../format";
import {
  CHANNEL_LABEL, CLOSED_STATUSES, CONTACTED_STATUSES as CONTACTED, FOLLOW_UP_STATUS_LABEL, QUALIFIED_STATUSES as QUALIFIED, REASON_REQUIRED, STATUS_LABEL,
} from "../lead-vocab";

/**
 * Transaction-level CRM primitives shared by the lead, follow-up and site-visit services.
 * Every change here writes a timeline activity and an audit entry in the caller's transaction.
 */

export type LeadStamps = {
  id: string; code: string; status: LeadStatus; assigneeId: string | null;
  contactedAt: Date | null; qualifiedAt: Date | null; visitScheduledAt: Date | null; visitedAt: Date | null; bookedAt: Date | null;
};

/** Funnel timestamps set the first time a lead reaches a stage (never cleared, so drop-offs still count). */
export function stageStamps(lead: Omit<LeadStamps, "id" | "code" | "status" | "assigneeId">, status: LeadStatus, at: Date) {
  const d: Prisma.LeadUpdateInput = {};
  if (CONTACTED.includes(status) && !lead.contactedAt) d.contactedAt = at;
  if (QUALIFIED.includes(status) && !lead.qualifiedAt) d.qualifiedAt = at;
  if (status === "SITE_VISIT_SCHEDULED" && !lead.visitScheduledAt) d.visitScheduledAt = at;
  if (status === "SITE_VISIT_COMPLETED" && !lead.visitedAt) d.visitedAt = at;
  if (status === "BOOKED" && !lead.bookedAt) d.bookedAt = at;
  return d;
}

export async function assertActiveUser(id: string | null, field: string) {
  if (!id) return;
  if (!(await prisma.user.findFirst({ where: { id, isActive: true } }))) throw new AppError("Assign to an active user.", 400, { [field]: "Choose an active user." });
}

export async function userNames(ids: (string | null | undefined)[]) {
  const list = ids.filter((x): x is string => !!x);
  const rows = list.length ? await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }) : [];
  return new Map(rows.map((u) => [u.id, u.name]));
}

export async function writeStatusChange(tx: Tx, actor: SessionUser, lead: LeadStamps, to: LeadStatus, reason: string | null, at = new Date(), opts: { viaBooking?: boolean } = {}) {
  if (lead.status === to) return false;
  if (!opts.viaBooking) {
    // "Booked" means a confirmed booking exists: it is set and cleared only by the booking workflow.
    if (to === "BOOKED") throw new AppError("Record the sale under Bookings & Sales. The enquiry is marked Booked automatically when its booking is confirmed.", 400, { status: "Use a booking." });
    const live = await tx.booking.findFirst({ where: { leadId: lead.id, status: { in: ["INITIATED", "CONFIRMED", "REGISTERED"] } }, select: { code: true, status: true } });
    if (live && (lead.status === "BOOKED" || CLOSED_STATUSES.includes(to)))
      throw new AppError(`${lead.code} has booking ${live.code}. Cancel the booking first; the enquiry status follows it.`, 409, { status: "Has a live booking." });
  }
  if (REASON_REQUIRED.includes(to) && !reason) throw new AppError(`Give a reason for marking the lead ${STATUS_LABEL[to]}.`, 400, { reason: "Reason required." });
  if (CLOSED_STATUSES.includes(lead.status) && !reason) throw new AppError("Give a reason for reopening a closed lead.", 400, { reason: "Reason required." });
  // Optimistic lock: only move from the status the user saw.
  const res = await tx.lead.updateMany({
    where: { id: lead.id, status: lead.status },
    data: { status: to, statusChangedAt: at, closeReason: CLOSED_STATUSES.includes(to) ? reason : null, ...(stageStamps(lead, to, at) as Prisma.LeadUpdateManyMutationInput) },
  });
  if (res.count !== 1) throw new AppError("The lead was updated by someone else. Reload and try again.", 409);
  await tx.leadActivity.create({
    data: { leadId: lead.id, type: "STATUS_CHANGE", occurredAt: at, statusFrom: lead.status, statusTo: to, body: reason, source: "SYSTEM", authorId: actor.id },
  });
  await audit(tx, actor, { action: "STATUS_CHANGE", entity: "Lead", entityId: lead.id, summary: `${lead.code}: ${STATUS_LABEL[lead.status]} → ${STATUS_LABEL[to]}${reason ? ` (${reason})` : ""}`, before: { status: lead.status }, after: { status: to, reason } });
  // A closed enquiry leaves no open work behind in the worklists.
  if (CLOSED_STATUSES.includes(to) && !CLOSED_STATUSES.includes(lead.status)) await closeOpenWork(tx, actor, lead, `Lead marked ${STATUS_LABEL[to]}${reason ? `: ${reason}` : ""}`, at);
  return true;
}

/** Cancel the lead's pending follow-up and scheduled visits (used when the enquiry closes). History is kept. */
export async function closeOpenWork(tx: Tx, actor: SessionUser, lead: { id: string; code: string }, reason: string, at = new Date()) {
  const fus = await tx.followUp.findMany({ where: { leadId: lead.id, status: "PENDING" } });
  for (const fu of fus) await closeFollowUpTx(tx, actor, lead, fu, "CANCELLED", reason, at, "SYSTEM");
  const visits = await tx.siteVisit.findMany({ where: { leadId: lead.id, status: "SCHEDULED" }, include: { project: { select: { name: true } } } });
  for (const v of visits) {
    const res = await tx.siteVisit.updateMany({ where: { id: v.id, status: "SCHEDULED" }, data: { status: "CANCELLED", closeReason: reason, closedAt: at, closedById: actor.id } });
    if (res.count !== 1) continue;
    await tx.leadActivity.create({
      data: { leadId: lead.id, siteVisitId: v.id, projectId: v.projectId, type: "SITE_VISIT_CANCELLED", occurredAt: at, body: `${v.code} at ${v.project.name} cancelled: ${reason}`, source: "SYSTEM", authorId: actor.id },
    });
    await audit(tx, actor, { action: "CANCEL", entity: "SiteVisit", entityId: v.id, summary: `${v.code} cancelled (${reason})`, before: { status: "SCHEDULED" }, after: { status: "CANCELLED", reason } });
  }
}

export type FollowUpPlan = { dueAt: Date; action: string; channel: FollowUpChannel; assigneeId: string | null; siteVisitId?: string | null };

/** Schedule the lead's next follow-up. A lead has at most one pending follow-up (also enforced by a unique index). */
export async function createFollowUpTx(tx: Tx, actor: SessionUser, lead: { id: string; code: string; status: LeadStatus }, plan: FollowUpPlan, opts: { allowPast?: boolean } = {}) {
  if (CLOSED_STATUSES.includes(lead.status)) throw new AppError(`${lead.code} is ${STATUS_LABEL[lead.status]}. Reopen the lead before scheduling a follow-up.`);
  if (!opts.allowPast && plan.dueAt.getTime() < Date.now() - 5 * 60_000) throw new AppError("The follow-up date/time is in the past.", 400, { dueAt: "Choose a future date/time." });
  const pending = await tx.followUp.findFirst({ where: { leadId: lead.id, status: "PENDING" }, select: { code: true, dueAt: true } });
  if (pending) throw new AppError(`${lead.code} already has a pending follow-up (${pending.code}, due ${fmtDateTime(pending.dueAt)}). Complete or postpone it instead.`, 409, { dueAt: "A follow-up is already pending." });
  const code = await nextCode(tx, "followUp");
  const fu = await tx.followUp.create({
    data: { code, leadId: lead.id, dueAt: plan.dueAt, action: plan.action, channel: plan.channel, assigneeId: plan.assigneeId, siteVisitId: plan.siteVisitId ?? null, createdById: actor.id },
  });
  const owner = plan.assigneeId ? (await userNames([plan.assigneeId])).get(plan.assigneeId) : null;
  await tx.leadActivity.create({
    data: {
      leadId: lead.id, followUpId: fu.id, siteVisitId: plan.siteVisitId ?? null, type: "FOLLOW_UP_SCHEDULED", occurredAt: new Date(), source: "SYSTEM", authorId: actor.id,
      body: `${code}: ${CHANNEL_LABEL[plan.channel]} on ${fmtDateTime(plan.dueAt)}${owner ? ` · ${owner}` : " · unassigned"} — ${plan.action}`,
    },
  });
  await audit(tx, actor, { action: "CREATE", entity: "FollowUp", entityId: fu.id, summary: `${code} scheduled for ${lead.code} (${fmtDateTime(plan.dueAt)})`, after: { leadId: lead.id, ...plan } });
  return fu;
}

const CLOSE_ACTIVITY = { COMPLETED: "FOLLOW_UP_COMPLETED", MISSED: "FOLLOW_UP_MISSED", CANCELLED: "FOLLOW_UP_CANCELLED" } as const;

/** Close a pending follow-up as completed / missed / cancelled. Optimistic: fails if someone closed it first. */
export async function closeFollowUpTx(
  tx: Tx, actor: SessionUser, lead: { id: string; code: string }, fu: Pick<FollowUp, "id" | "code" | "status">,
  status: Exclude<FollowUpStatus, "PENDING">, outcome: string | null, at = new Date(), source: "USER" | "SYSTEM" = "USER",
) {
  const res = await tx.followUp.updateMany({ where: { id: fu.id, status: "PENDING" }, data: { status, outcome, closedAt: at, closedById: actor.id } });
  if (res.count !== 1) throw new AppError(`${fu.code} was already closed by someone else. Reload and try again.`, 409);
  await tx.leadActivity.create({
    data: { leadId: lead.id, followUpId: fu.id, type: CLOSE_ACTIVITY[status], occurredAt: at, body: `${fu.code} ${FOLLOW_UP_STATUS_LABEL[status].toLowerCase()}${outcome ? `: ${outcome}` : ""}`, source, authorId: actor.id },
  });
  await audit(tx, actor, { action: status === "COMPLETED" ? "COMPLETE" : status === "MISSED" ? "MISS" : "CANCEL", entity: "FollowUp", entityId: fu.id, summary: `${fu.code} (${lead.code}) ${FOLLOW_UP_STATUS_LABEL[status].toLowerCase()}`, before: { status: "PENDING" }, after: { status, outcome } });
}

/** An interaction logged on the lead answers its pending follow-up (if any). Returns the follow-up closed. */
export async function completePendingFollowUpTx(tx: Tx, actor: SessionUser, lead: { id: string; code: string }, outcome: string, at = new Date()) {
  const fu = await tx.followUp.findFirst({ where: { leadId: lead.id, status: "PENDING" } });
  if (!fu) return null;
  await closeFollowUpTx(tx, actor, lead, fu, "COMPLETED", outcome, at);
  return fu;
}
