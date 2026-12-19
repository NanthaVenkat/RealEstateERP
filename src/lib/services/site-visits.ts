import "server-only";
import { z } from "zod";
import type { Prisma, SiteVisit, SiteVisitStatus } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { requirePermission, type SessionUser } from "../auth";
import { audit } from "../audit";
import { nextCode } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { fmtDateTime, istDayStart } from "../format";
import { resolveRange } from "../date-range";
import { optId, optStr } from "../validation/common";
import { nextFollowUpShape, nextPlan, refineNext, reqIstDateTime } from "../validation/crm";
import { CLOSED_STATUSES, INTEREST_LABEL, INTEREST_LEVELS, PRE_VISIT_STATUSES, STATUS_LABEL, VISIT_STATUS_LABEL } from "../lead-vocab";
import { assertActiveUser, completePendingFollowUpTx, createFollowUpTx, userNames, writeStatusChange } from "./crm-core";

const DAY = 86400_000;

// ───────────────────────── Validation ─────────────────────────

export const visitScheduleSchema = z.object({
  projectId: z.string({ error: "Choose the project." }).min(1, "Choose the project."),
  unitId: optId,
  scheduledAt: reqIstDateTime("Visit date/time"),
  coordinatorId: optId,
  notes: optStr(2000),
});
export type VisitScheduleInput = z.infer<typeof visitScheduleSchema>;

export const visitRescheduleSchema = z.object({
  scheduledAt: reqIstDateTime("New date/time"),
  coordinatorId: optId,
  reason: z.string({ error: "Give the reason for rescheduling." }).trim().min(1, "Give the reason for rescheduling.").max(1000),
});

export const visitCompleteSchema = z
  .object({
    visitedAt: reqIstDateTime("Visit date/time"),
    interestLevel: z.enum(INTEREST_LEVELS as [string, ...string[]], { error: "Choose the customer's interest level." }),
    feedback: z.string({ error: "Record the customer's response." }).trim().min(1, "Record the customer's response.").max(4000),
    objections: optStr(2000),
    preferredUnit: optStr(200),
    evidenceNote: optStr(1000),
    ...nextFollowUpShape,
  })
  // Every completed visit leaves a next step with an owner and due date.
  .superRefine((d, ctx) => refineNext(d, ctx, true));

export const visitCloseSchema = z
  .object({ reason: z.string({ error: "Give the reason." }).trim().min(1, "Give the reason.").max(1000), ...nextFollowUpShape })
  .superRefine((d, ctx) => refineNext(d, ctx));

// ───────────────────────── Helpers ─────────────────────────

async function checkProjectUnit(projectId: string, unitId: string | null) {
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, isArchived: true, visibility: true, status: true } });
  if (!p || p.isArchived || p.visibility === "INACTIVE" || p.status === "INACTIVE") throw new AppError("Choose an active project.", 400, { projectId: "Project not found or inactive." });
  if (unitId) {
    const u = await prisma.unit.findUnique({ where: { id: unitId }, select: { projectId: true } });
    if (!u || u.projectId !== projectId) throw new AppError("The unit does not belong to the chosen project.", 400, { unitId: "Choose a unit of this project." });
  }
  return p;
}

async function loadScheduled(tx: Tx, id: string) {
  const v = await tx.siteVisit.findUnique({ where: { id }, include: { lead: true, project: { select: { id: true, name: true } } } });
  if (!v) throw new NotFoundError("Site visit");
  if (v.status !== "SCHEDULED") throw new AppError(`${v.code} is already ${VISIT_STATUS_LABEL[v.status].toLowerCase()}.`, 409);
  return v;
}

async function closeVisitTx(tx: Tx, actor: SessionUser, v: Pick<SiteVisit, "id" | "code">, status: Exclude<SiteVisitStatus, "SCHEDULED">, data: Prisma.SiteVisitUpdateManyMutationInput, at: Date) {
  const res = await tx.siteVisit.updateMany({ where: { id: v.id, status: "SCHEDULED" }, data: { ...data, status, closedAt: at, closedById: actor.id } });
  if (res.count !== 1) throw new AppError(`${v.code} was updated by someone else. Reload and try again.`, 409);
}

/** If a lead waiting on a visit has none left scheduled, move it back to Follow-up so it is not stuck. */
async function releaseScheduledStatus(tx: Tx, actor: SessionUser, leadId: string, why: string) {
  const lead = await tx.lead.findUniqueOrThrow({ where: { id: leadId } });
  if (lead.status !== "SITE_VISIT_SCHEDULED") return;
  if (await tx.siteVisit.count({ where: { leadId, status: "SCHEDULED" } })) return;
  await writeStatusChange(tx, actor, lead, "FOLLOW_UP", why);
}

// ───────────────────────── Mutations ─────────────────────────

export async function scheduleVisit(leadId: string, input: VisitScheduleInput) {
  const actor = await requirePermission("siteVisits", "create");
  await assertActiveUser(input.coordinatorId, "coordinatorId");
  const project = await checkProjectUnit(input.projectId, input.unitId);
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new NotFoundError("Lead");
    if (CLOSED_STATUSES.includes(lead.status)) throw new AppError(`${lead.code} is ${STATUS_LABEL[lead.status]}. Reopen the lead before scheduling a visit.`);
    if (input.scheduledAt.getTime() < lead.receivedAt.getTime() - DAY) throw new AppError("The visit is before the enquiry was received.", 400, { scheduledAt: "Before enquiry." });
    const open = await tx.siteVisit.findFirst({ where: { leadId, projectId: input.projectId, status: "SCHEDULED" }, select: { code: true } });
    if (open) throw new AppError(`${open.code} is already scheduled for ${project.name}. Reschedule it instead.`, 409, { projectId: "Visit already scheduled." });
    const coordinatorId = input.coordinatorId ?? lead.assigneeId;
    const code = await nextCode(tx, "siteVisit");
    const v = await tx.siteVisit.create({ data: { code, leadId, projectId: input.projectId, unitId: input.unitId, scheduledAt: input.scheduledAt, coordinatorId, notes: input.notes, createdById: actor.id } });
    const names = await userNames([coordinatorId]);
    await tx.leadActivity.create({
      data: {
        leadId, siteVisitId: v.id, projectId: input.projectId, type: "SITE_VISIT_SCHEDULED", occurredAt: new Date(), authorId: actor.id,
        body: `${code} at ${project.name} on ${fmtDateTime(input.scheduledAt)}${coordinatorId ? ` · coordinator ${names.get(coordinatorId)}` : ""}${input.notes ? ` — ${input.notes}` : ""}`,
      },
    });
    await audit(tx, actor, { action: "CREATE", entity: "SiteVisit", entityId: v.id, summary: `${code} scheduled for ${lead.code} at ${project.name}`, after: { leadId, ...input, coordinatorId } });
    if (PRE_VISIT_STATUSES.includes(lead.status)) await writeStatusChange(tx, actor, lead, "SITE_VISIT_SCHEDULED", null);
    else if (!lead.visitScheduledAt) await tx.lead.update({ where: { id: leadId }, data: { visitScheduledAt: new Date() } });
    return v;
  });
}

/** Rescheduling keeps the original visit (status Rescheduled) and opens a linked new visit. */
export async function rescheduleVisit(id: string, input: z.infer<typeof visitRescheduleSchema>) {
  const actor = await requirePermission("siteVisits", "edit");
  await assertActiveUser(input.coordinatorId, "coordinatorId");
  return prisma.$transaction(async (tx) => {
    const v = await loadScheduled(tx, id);
    if (input.scheduledAt.getTime() === v.scheduledAt.getTime()) throw new AppError("Choose a different date/time.", 400, { scheduledAt: "Same as the current time." });
    if (input.scheduledAt.getTime() < Date.now() - 5 * 60_000) throw new AppError("The new visit time is in the past.", 400, { scheduledAt: "Choose a future date/time." });
    const now = new Date();
    await closeVisitTx(tx, actor, v, "RESCHEDULED", { closeReason: input.reason }, now);
    const code = await nextCode(tx, "siteVisit");
    const coordinatorId = input.coordinatorId ?? v.coordinatorId;
    const nv = await tx.siteVisit.create({
      data: { code, leadId: v.leadId, projectId: v.projectId, unitId: v.unitId, scheduledAt: input.scheduledAt, coordinatorId, notes: v.notes, rescheduledFromId: v.id, createdById: actor.id },
    });
    await tx.leadActivity.create({
      data: {
        leadId: v.leadId, siteVisitId: nv.id, projectId: v.projectId, type: "SITE_VISIT_RESCHEDULED", occurredAt: now, authorId: actor.id,
        body: `${v.code} → ${code} at ${v.project.name}: ${fmtDateTime(v.scheduledAt)} → ${fmtDateTime(input.scheduledAt)} — ${input.reason}`,
      },
    });
    await audit(tx, actor, { action: "RESCHEDULE", entity: "SiteVisit", entityId: v.id, summary: `${v.code} rescheduled as ${code} (${v.lead.code})`, before: { scheduledAt: v.scheduledAt }, after: { newVisit: code, scheduledAt: input.scheduledAt, reason: input.reason } });
    return nv;
  });
}

export async function completeVisit(id: string, input: z.infer<typeof visitCompleteSchema>) {
  const actor = await requirePermission("siteVisits", "edit");
  await assertActiveUser(input.nextAssigneeId, "nextAssigneeId");
  const now = new Date();
  if (input.visitedAt.getTime() > now.getTime() + 5 * 60_000) throw new AppError("The visit time cannot be in the future.", 400, { visitedAt: "Future time." });
  const plan = nextPlan(input)!;
  return prisma.$transaction(async (tx) => {
    const v = await loadScheduled(tx, id);
    if (input.visitedAt.getTime() < v.lead.receivedAt.getTime() - DAY) throw new AppError("The visit time is before the enquiry was received.", 400, { visitedAt: "Before enquiry." });
    const interest = input.interestLevel as keyof typeof INTEREST_LABEL;
    await closeVisitTx(tx, actor, v, "COMPLETED", {
      visitedAt: input.visitedAt, feedback: input.feedback, objections: input.objections, preferredUnit: input.preferredUnit, interestLevel: interest, evidenceNote: input.evidenceNote,
    }, now);
    await tx.leadActivity.create({
      data: {
        leadId: v.leadId, siteVisitId: v.id, projectId: v.projectId, type: "SITE_VISIT_COMPLETED", occurredAt: input.visitedAt, authorId: actor.id,
        customerResponse: input.feedback,
        body: `${v.code} at ${v.project.name} · interest ${INTEREST_LABEL[interest]}${input.preferredUnit ? ` · prefers ${input.preferredUnit}` : ""}${input.objections ? ` · objections: ${input.objections}` : ""}`,
      },
    });
    await audit(tx, actor, { action: "COMPLETE", entity: "SiteVisit", entityId: v.id, summary: `${v.code} (${v.lead.code}) completed, interest ${INTEREST_LABEL[interest]}`, before: { status: "SCHEDULED" }, after: { status: "COMPLETED", ...input } });
    const upd: Prisma.LeadUpdateInput = {};
    if (!v.lead.lastActivityAt || input.visitedAt > v.lead.lastActivityAt) upd.lastActivityAt = input.visitedAt;
    if (!v.lead.contactedAt) upd.contactedAt = input.visitedAt;
    if (Object.keys(upd).length) await tx.lead.update({ where: { id: v.leadId }, data: upd });
    // Visit answers any pending follow-up; then the post-visit next step is scheduled.
    await completePendingFollowUpTx(tx, actor, v.lead, `Site visit ${v.code} completed`, now);
    const lead = await tx.lead.findUniqueOrThrow({ where: { id: v.leadId } });
    if ([...PRE_VISIT_STATUSES, "SITE_VISIT_SCHEDULED"].includes(lead.status)) await writeStatusChange(tx, actor, lead, "SITE_VISIT_COMPLETED", null, now);
    else if (!lead.visitedAt) await tx.lead.update({ where: { id: lead.id }, data: { visitedAt: input.visitedAt } });
    const fresh = await tx.lead.findUniqueOrThrow({ where: { id: v.leadId } });
    if (!CLOSED_STATUSES.includes(fresh.status))
      await createFollowUpTx(tx, actor, fresh, { ...plan, assigneeId: plan.assigneeId ?? fresh.assigneeId ?? v.coordinatorId, siteVisitId: v.id });
    return v;
  });
}

/** Cancel a visit, or record that the customer did not turn up. Optionally schedule the next follow-up. */
export async function closeVisit(id: string, status: Extract<SiteVisitStatus, "CANCELLED" | "NO_SHOW">, input: z.infer<typeof visitCloseSchema>) {
  const actor = await requirePermission("siteVisits", "edit");
  await assertActiveUser(input.nextAssigneeId, "nextAssigneeId");
  const plan = nextPlan(input);
  return prisma.$transaction(async (tx) => {
    const v = await loadScheduled(tx, id);
    const now = new Date();
    if (status === "NO_SHOW" && v.scheduledAt.getTime() > now.getTime()) throw new AppError("A visit can be marked no-show only after its scheduled time.");
    await closeVisitTx(tx, actor, v, status, { closeReason: input.reason }, now);
    await tx.leadActivity.create({
      data: {
        leadId: v.leadId, siteVisitId: v.id, projectId: v.projectId, type: status === "NO_SHOW" ? "SITE_VISIT_NO_SHOW" : "SITE_VISIT_CANCELLED", occurredAt: now, authorId: actor.id,
        body: `${v.code} at ${v.project.name} (${fmtDateTime(v.scheduledAt)}) ${status === "NO_SHOW" ? "— customer did not turn up" : "cancelled"}: ${input.reason}`,
      },
    });
    await audit(tx, actor, { action: status === "NO_SHOW" ? "NO_SHOW" : "CANCEL", entity: "SiteVisit", entityId: v.id, summary: `${v.code} (${v.lead.code}) ${VISIT_STATUS_LABEL[status].toLowerCase()}`, before: { status: "SCHEDULED" }, after: { status, reason: input.reason } });
    await releaseScheduledStatus(tx, actor, v.leadId, `${v.code} ${VISIT_STATUS_LABEL[status].toLowerCase()}; no other visit scheduled`);
    if (plan) {
      await completePendingFollowUpTx(tx, actor, v.lead, `Superseded after ${v.code} ${VISIT_STATUS_LABEL[status].toLowerCase()}`, now);
      const fresh = await tx.lead.findUniqueOrThrow({ where: { id: v.leadId } });
      await createFollowUpTx(tx, actor, fresh, { ...plan, assigneeId: plan.assigneeId ?? fresh.assigneeId, siteVisitId: v.id });
    }
    return v;
  });
}

// ───────────────────────── Queries ─────────────────────────

export const VISIT_VIEWS = [
  ["upcoming", "Upcoming"], ["today", "Today"], ["overdue", "Awaiting outcome"], ["completed", "Completed"], ["cancelled", "Cancelled / no-show / rescheduled"], ["all", "All"],
] as const;

function visitViewWhere(view: string | undefined, now = new Date()): Prisma.SiteVisitWhereInput {
  const today = istDayStart(now);
  const tomorrow = new Date(today.getTime() + DAY);
  switch (view) {
    case "today": return { status: "SCHEDULED", scheduledAt: { gte: today, lt: tomorrow } };
    case "overdue": return { status: "SCHEDULED", scheduledAt: { lt: today } };
    case "completed": return { status: "COMPLETED" };
    case "cancelled": return { status: { in: ["CANCELLED", "NO_SHOW", "RESCHEDULED"] } };
    case "all": return {};
    default: return { status: "SCHEDULED", scheduledAt: { gte: today } };
  }
}

export type VisitFilters = { view?: string; project?: string; coordinator?: string; q?: string; preset?: string; from?: string; to?: string; interest?: string };

function visitFilterWhere(f: VisitFilters, meId: string): Prisma.SiteVisitWhereInput {
  const and: Prisma.SiteVisitWhereInput[] = [];
  if (f.project) and.push({ projectId: f.project });
  if (f.interest && (INTEREST_LEVELS as string[]).includes(f.interest)) and.push({ interestLevel: f.interest as never });
  if (f.coordinator === "me") and.push({ coordinatorId: meId });
  else if (f.coordinator === "none") and.push({ coordinatorId: null });
  else if (f.coordinator) and.push({ coordinatorId: f.coordinator });
  if (f.preset && f.preset !== "all") {
    const r = resolveRange(f.preset, f.from, f.to);
    and.push({ scheduledAt: { ...(r.from ? { gte: r.from } : {}), ...(r.to ? { lt: r.to } : {}) } });
  }
  const q = f.q?.trim();
  if (q) {
    const digits = q.replace(/\D/g, "");
    and.push({
      OR: [
        { code: { contains: q, mode: "insensitive" } },
        { lead: { code: { contains: q, mode: "insensitive" } } },
        { lead: { customer: { name: { contains: q, mode: "insensitive" } } } },
        ...(digits.length >= 4 ? [{ lead: { customer: { mobile: { contains: digits } } } }] : []),
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

export async function listVisits(f: VisitFilters & { skip: number; take: number }) {
  const actor = await requirePermission("siteVisits", "view");
  const base = visitFilterWhere(f, actor.id);
  const view = (VISIT_VIEWS.map((v) => v[0]) as string[]).includes(f.view ?? "") ? f.view! : "upcoming";
  const where: Prisma.SiteVisitWhereInput = { AND: [base, visitViewWhere(view)] };
  const [rows, total, counts] = await Promise.all([
    prisma.siteVisit.findMany({
      where, skip: f.skip, take: f.take,
      orderBy: view === "upcoming" || view === "today" ? { scheduledAt: "asc" } : { scheduledAt: "desc" },
      include: {
        project: { select: { id: true, name: true } }, unit: { select: { unitNumber: true } }, coordinator: { select: { id: true, name: true } },
        lead: { select: { id: true, code: true, status: true, customer: { select: { id: true, name: true, mobile: true } } } },
        followUps: { where: { status: "PENDING" }, select: { id: true, code: true, dueAt: true } },
      },
    }),
    prisma.siteVisit.count({ where }),
    Promise.all(VISIT_VIEWS.map(([v]) => prisma.siteVisit.count({ where: { AND: [base, visitViewWhere(v)] } }))),
  ]);
  return { rows, total, view, counts: Object.fromEntries(VISIT_VIEWS.map(([v], i) => [v, counts[i]])) as Record<string, number> };
}

export async function getVisit(id: string) {
  await requirePermission("siteVisits", "view");
  const v = await prisma.siteVisit.findUnique({
    where: { id },
    include: {
      project: { select: { id: true, name: true, locality: true, city: true, mapsUrl: true, developer: { select: { id: true, companyName: true } } } },
      unit: { select: { id: true, unitNumber: true, status: true } },
      coordinator: { select: { id: true, name: true } }, createdBy: { select: { name: true } }, closedBy: { select: { name: true } },
      lead: { select: { id: true, code: true, status: true, assigneeId: true, customer: { select: { id: true, code: true, name: true, mobile: true } } } },
      rescheduledFrom: { select: { id: true, code: true, scheduledAt: true, closeReason: true } },
      rescheduledTo: { select: { id: true, code: true, scheduledAt: true, status: true } },
      followUps: { orderBy: { createdAt: "desc" }, include: { assignee: { select: { name: true } } } },
      activities: { orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }], include: { author: { select: { name: true } } } },
      documents: { where: { isArchived: false }, orderBy: { uploadedAt: "desc" }, include: { uploadedBy: { select: { name: true } } } },
    },
  });
  if (!v) throw new NotFoundError("Site visit");
  return v;
}

/** Scheduled-vs-completed, project-wise and coordinator-wise visits, visit-to-booking conversion and pending post-visit follow-ups. */
export async function visitReport(preset?: string, from?: string, to?: string) {
  await requirePermission("siteVisits", "view");
  const range = resolveRange(preset, from, to);
  const inRange: Prisma.SiteVisitWhereInput = range.from || range.to ? { scheduledAt: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } } : {};
  // A rescheduled visit is replaced by its successor; count only the final record of each chain.
  const visits = await prisma.siteVisit.findMany({
    where: { ...inRange, status: { not: "RESCHEDULED" } },
    select: { id: true, status: true, projectId: true, coordinatorId: true, leadId: true, interestLevel: true, lead: { select: { status: true, bookedAt: true } }, project: { select: { name: true } } },
  });
  const rescheduled = await prisma.siteVisit.count({ where: { ...inRange, status: "RESCHEDULED" } });
  const by = <K extends string | null>(key: (v: (typeof visits)[number]) => K) => {
    const m = new Map<K, { scheduled: number; completed: number; cancelled: number; noShow: number; open: number; booked: number; label: string }>();
    for (const v of visits) {
      const k = key(v);
      let r = m.get(k);
      if (!r) m.set(k, (r = { scheduled: 0, completed: 0, cancelled: 0, noShow: 0, open: 0, booked: 0, label: "" }));
      r.scheduled++;
      if (v.status === "COMPLETED") { r.completed++; if (v.lead.bookedAt || v.lead.status === "BOOKED") r.booked++; }
      else if (v.status === "CANCELLED") r.cancelled++;
      else if (v.status === "NO_SHOW") r.noShow++;
      else r.open++;
    }
    return m;
  };
  const total = by(() => "all").get("all") ?? { scheduled: 0, completed: 0, cancelled: 0, noShow: 0, open: 0, booked: 0, label: "" };
  const projects = [...by((v) => v.projectId).entries()].map(([id, r]) => ({ id, ...r, label: visits.find((v) => v.projectId === id)!.project.name })).sort((a, b) => b.scheduled - a.scheduled);
  const coordMap = by((v) => v.coordinatorId);
  const names = await userNames([...coordMap.keys()]);
  const coordinators = [...coordMap.entries()].map(([id, r]) => ({ id, ...r, label: id ? names.get(id) ?? "Unknown" : "Unassigned" })).sort((a, b) => b.scheduled - a.scheduled);

  // Conversion is per lead: leads with a completed visit in the period, and how many of them are booked.
  const visitedLeads = new Map<string, boolean>();
  for (const v of visits) if (v.status === "COMPLETED") visitedLeads.set(v.leadId, !!v.lead.bookedAt || v.lead.status === "BOOKED");
  const visitedCount = visitedLeads.size;
  const bookedCount = [...visitedLeads.values()].filter(Boolean).length;

  const today = istDayStart();
  const [pendingPost, overduePost, completedNoFollowUp] = await Promise.all([
    prisma.followUp.count({ where: { status: "PENDING", siteVisitId: { not: null } } }),
    prisma.followUp.count({ where: { status: "PENDING", siteVisitId: { not: null }, dueAt: { lt: today } } }),
    prisma.siteVisit.count({ where: { status: "COMPLETED", followUps: { none: {} } } }),
  ]);
  const interest = INTEREST_LEVELS.map((k) => ({ key: k, label: INTEREST_LABEL[k], count: visits.filter((v) => v.status === "COMPLETED" && v.interestLevel === k).length }));
  return { range, total, rescheduled, projects, coordinators, conversion: { visitedLeads: visitedCount, bookedLeads: bookedCount }, pendingPost, overduePost, completedNoFollowUp, interest };
}
