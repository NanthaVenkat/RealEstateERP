import "server-only";
import { z } from "zod";
import type {
  ActivityType, CallOutcome, LeadPriority, LeadSource, LeadStatus, Prisma, PropertyType, PurchasePurpose, PurchaseTimeline,
} from "@prisma/client";
import { prisma, type Tx } from "../db";
import { requirePermission, type SessionUser } from "../auth";
import { audit, diff } from "../audit";
import { nextCode } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { humanize } from "../format";
import { normaliseMobile } from "../phone";
import { resolveRange } from "../date-range";
import { assertActiveUser, userNames, writeStatusChange, createFollowUpTx, completePendingFollowUpTx } from "./crm-core";
import { checkbox, nextFollowUpShape, nextPlan, refineNext } from "../validation/crm";
import { optEmail, optId, optInt, optMoney, optStr, reqStr } from "../validation/common";

export * from "../lead-vocab";
import {
  ACTIVITY_LABEL, CALL_OUTCOMES, CLOSED_STATUSES, LEAD_SOURCES, LEAD_STATUSES, PRIORITIES, PROPERTY_TYPES, PURPOSES, REASON_REQUIRED,
  SOURCE_LABEL, STATUS_LABEL, TIMELINES, USER_ACTIVITY_TYPES, istLocalToDate, CALL_TYPES, PROJECT_ACTIVITY_TYPES as PROJECT_TYPES,
  CONTACTED_STATUSES as CONTACTED, QUALIFIED_STATUSES as QUALIFIED,
} from "../lead-vocab";

const en = <T extends string>(vals: T[], msg: string) => z.enum(vals as [T, ...T[]], { error: msg });
const optEnum = <T extends string>(vals: T[]) => z.preprocess((v) => (v === "" || v == null ? null : v), z.enum(vals as [T, ...T[]]).nullable());

const toInstant = (v: unknown) => (typeof v === "string" ? istLocalToDate(v) ?? "invalid" : v);
const reqIstDateTime = (label: string) => z.preprocess((v) => (v === "" || v == null ? undefined : toInstant(v)), z.date({ error: `${label} is required.` }));
const optIstDateTime = (label: string) => z.preprocess((v) => (v === "" || v == null ? null : toInstant(v)), z.date({ error: `Enter a valid ${label.toLowerCase()}.` }).nullable());

// ───────────────────────── Schemas ─────────────────────────

const requirementShape = {
  propertyType: optEnum(PROPERTY_TYPES),
  budgetMin: optMoney,
  budgetMax: optMoney,
  preferredArea: optStr(200),
  preferredCity: optStr(100),
  bhk: optInt("BHK").refine((v) => v == null || (v >= 0 && v <= 20), "BHK must be between 0 and 20."),
  plotSize: optStr(100),
  facing: optStr(50),
  purpose: optEnum(PURPOSES),
  timeline: optEnum(TIMELINES),
  preferences: optStr(2000),
};
const enquiryShape = {
  receivedAt: reqIstDateTime("Received date/time"),
  source: en(LEAD_SOURCES, "Choose the lead source."),
  campaignId: optId,
  developerId: optId,
  projectId: optId,
  priority: optEnum(PRIORITIES),
  ...requirementShape,
};
const budgetRefine = (d: { budgetMin: number | null; budgetMax: number | null }) => d.budgetMin == null || d.budgetMax == null || d.budgetMax >= d.budgetMin;
const budgetMsg = { message: "Maximum budget must be at least the minimum.", path: ["budgetMax"] };

export const leadCaptureSchema = z
  .object({
    name: reqStr("Customer name", 150),
    mobile: z.string({ error: "Mobile number is required." }).trim().min(1, "Mobile number is required."),
    altMobile: optStr(30),
    email: optEmail,
    city: optStr(100),
    assigneeId: optId,
    remarks: optStr(4000),
    ...enquiryShape,
  })
  .refine(budgetRefine, budgetMsg);
export type LeadCaptureInput = z.infer<typeof leadCaptureSchema>;

export const leadEditSchema = z.object(enquiryShape).refine(budgetRefine, budgetMsg);
export type LeadEditInput = z.infer<typeof leadEditSchema>;

export const customerSchema = z.object({
  name: reqStr("Customer name", 150),
  mobile: z.string({ error: "Mobile number is required." }).trim().min(1, "Mobile number is required."),
  altMobile: optStr(30),
  email: optEmail,
  city: optStr(100),
});
export type CustomerInput = z.infer<typeof customerSchema>;

export const activitySchema = z
  .object({
    type: en(USER_ACTIVITY_TYPES, "Choose the activity type."),
    occurredAt: optIstDateTime("Date/time"),
    callOutcome: optEnum(CALL_OUTCOMES),
    body: optStr(4000),
    projectId: optId,
    customerResponse: optStr(1000),
    templateName: optStr(200),
    newStatus: optEnum(LEAD_STATUSES),
    reason: optStr(1000),
    completeFollowUp: checkbox,
    ...nextFollowUpShape,
  })
  .superRefine((a, ctx) => {
    refineNext(a, ctx);
    if (CALL_TYPES.includes(a.type) && !a.callOutcome) ctx.addIssue({ code: "custom", path: ["callOutcome"], message: "Record the call outcome." });
    if (PROJECT_TYPES.includes(a.type) && !a.projectId) ctx.addIssue({ code: "custom", path: ["projectId"], message: "Choose the project shared." });
    if (!CALL_TYPES.includes(a.type) && !PROJECT_TYPES.includes(a.type) && !a.body && !a.templateName)
      ctx.addIssue({ code: "custom", path: ["body"], message: "Add the discussion notes." });
  });
export type ActivityInput = z.infer<typeof activitySchema>;

// ───────────────────────── Helpers ─────────────────────────

export function mobileOrThrow(raw: string, field = "mobile") {
  const m = normaliseMobile(raw);
  if (!m) throw new AppError("Enter a valid mobile number (10-digit Indian or +country code).", 400, { [field]: "Invalid mobile number." });
  return m;
}

/** Validate campaign / project / developer links and derive developer from project and source from campaign. */
async function resolveLinks(input: { campaignId: string | null; projectId: string | null; developerId: string | null; source: LeadSource }) {
  let developerId = input.developerId;
  if (input.projectId) {
    const p = await prisma.project.findUnique({ where: { id: input.projectId }, select: { developerId: true, isArchived: true } });
    if (!p || p.isArchived) throw new AppError("Choose an active project.", 400, { projectId: "Project not found or archived." });
    developerId = p.developerId;
  }
  if (developerId && !input.projectId) {
    const d = await prisma.developer.findUnique({ where: { id: developerId }, select: { id: true } });
    if (!d) throw new AppError("Developer not found.", 400, { developerId: "Developer not found." });
  }
  if (input.campaignId) {
    const c = await prisma.campaign.findUnique({ where: { id: input.campaignId }, select: { id: true, startDate: true } });
    if (!c) throw new AppError("Campaign not found.", 400, { campaignId: "Campaign not found." });
  }
  return { developerId };
}

export async function writeAssignment(tx: Tx, actor: SessionUser, lead: { id: string; code: string; assigneeId: string | null; status: LeadStatus; contactedAt: Date | null; qualifiedAt: Date | null; visitScheduledAt: Date | null; visitedAt: Date | null; bookedAt: Date | null }, toUserId: string | null, note: string | null, names: Map<string, string>) {
  if (lead.assigneeId === toUserId) return false;
  const now = new Date();
  await tx.lead.update({ where: { id: lead.id }, data: { assigneeId: toUserId, assignedAt: toUserId ? now : null } });
  await tx.leadAssignment.create({ data: { leadId: lead.id, fromUserId: lead.assigneeId, toUserId, byId: actor.id, note } });
  const from = lead.assigneeId ? names.get(lead.assigneeId) ?? "previous owner" : "Unassigned";
  const to = toUserId ? names.get(toUserId) ?? "new owner" : "Unassigned";
  await tx.leadActivity.create({ data: { leadId: lead.id, type: "ASSIGNMENT", occurredAt: now, body: `${from} → ${to}${note ? `: ${note}` : ""}`, source: "SYSTEM", authorId: actor.id } });
  await audit(tx, actor, { action: "ASSIGN", entity: "Lead", entityId: lead.id, summary: `${lead.code} assigned: ${from} → ${to}`, before: { assigneeId: lead.assigneeId }, after: { assigneeId: toUserId, note } });
  // A fresh lead that gets an owner moves into that owner's calling queue.
  if (toUserId && lead.status === "NEW") await writeStatusChange(tx, actor, lead, "CALLING_PENDING", null, now);
  return true;
}

// ───────────────────────── Filters & queries ─────────────────────────

export type LeadFilters = {
  q?: string; status?: string; source?: string; campaign?: string; project?: string; developer?: string; assignee?: string;
  priority?: string; city?: string; ptype?: string; stage?: string; range?: string; from?: string; to?: string; customer?: string; batch?: string;
};

export function leadWhere(f: LeadFilters): Prisma.LeadWhereInput {
  const and: Prisma.LeadWhereInput[] = [];
  if (f.q) {
    const q = f.q.trim();
    const digits = q.replace(/\D/g, "");
    and.push({
      OR: [
        { code: { contains: q, mode: "insensitive" } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
        { customer: { code: { contains: q, mode: "insensitive" } } },
        { customer: { email: { contains: q, mode: "insensitive" } } },
        ...(digits.length >= 4 ? [{ customer: { mobile: { contains: digits.slice(-10) } } }, { customer: { altMobile: { contains: digits.slice(-10) } } }] : []),
        { project: { name: { contains: q, mode: "insensitive" } } },
      ],
    });
  }
  if (f.status === "open") and.push({ status: { notIn: CLOSED_STATUSES } });
  else if (f.status === "closed") and.push({ status: { in: CLOSED_STATUSES } });
  else if (f.status && LEAD_STATUSES.includes(f.status as LeadStatus)) and.push({ status: f.status as LeadStatus });
  if (f.source && LEAD_SOURCES.includes(f.source as LeadSource)) and.push({ source: f.source as LeadSource });
  if (f.campaign === "any") and.push({ campaignId: { not: null } });
  else if (f.campaign) and.push({ campaignId: f.campaign });
  if (f.project) and.push({ projectId: f.project });
  if (f.developer) and.push({ developerId: f.developer });
  if (f.assignee === "none") and.push({ assigneeId: null });
  else if (f.assignee) and.push({ assigneeId: f.assignee });
  if (f.priority && PRIORITIES.includes(f.priority as LeadPriority)) and.push({ priority: f.priority as LeadPriority });
  if (f.city) and.push({ OR: [{ customer: { city: { equals: f.city, mode: "insensitive" } } }, { project: { city: { equals: f.city, mode: "insensitive" } } }, { preferredCity: { equals: f.city, mode: "insensitive" } }] });
  if (f.ptype && PROPERTY_TYPES.includes(f.ptype as PropertyType)) and.push({ OR: [{ propertyType: f.ptype as PropertyType }, { project: { units: { some: { propertyType: f.ptype as PropertyType } } } }] });
  if (f.customer) and.push({ customerId: f.customer });
  if (f.batch) and.push({ importBatchId: f.batch });
  const stage = { contacted: "contactedAt", qualified: "qualifiedAt", visitScheduled: "visitScheduledAt", visited: "visitedAt", booked: "bookedAt" }[f.stage ?? ""];
  if (stage) and.push({ [stage]: { not: null } });
  if (f.range && f.range !== "all") {
    const r = resolveRange(f.range, f.from, f.to);
    and.push({ receivedAt: { ...(r.from ? { gte: r.from } : {}), ...(r.to ? { lt: r.to } : {}) } });
  }
  return and.length ? { AND: and } : {};
}

const listInclude = {
  customer: { select: { id: true, code: true, name: true, mobile: true, city: true } },
  project: { select: { id: true, name: true } },
  campaign: { select: { id: true, code: true, name: true } },
  assignee: { select: { id: true, name: true } },
} satisfies Prisma.LeadInclude;

export async function listLeads(f: LeadFilters & { skip: number; take: number }) {
  await requirePermission("leads", "view");
  const where = leadWhere(f);
  const [rows, total] = await Promise.all([
    prisma.lead.findMany({ where, include: listInclude, orderBy: [{ receivedAt: "desc" }, { code: "desc" }], skip: f.skip, take: f.take }),
    prisma.lead.count({ where }),
  ]);
  return { rows, total };
}

export async function getLead(id: string) {
  await requirePermission("leads", "view");
  const lead = await prisma.lead.findUnique({
    where: { id },
    include: {
      ...listInclude,
      developer: { select: { id: true, companyName: true } },
      createdBy: { select: { name: true } },
      importBatch: { select: { id: true, code: true, fileName: true } },
      customer: {
        include: {
          leads: { where: { id: { not: id } }, include: { project: { select: { id: true, name: true } }, assignee: { select: { name: true } } }, orderBy: { receivedAt: "desc" } },
        },
      },
      activities: { orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }], include: { author: { select: { name: true } }, project: { select: { id: true, name: true } } } },
      assignments: { orderBy: { at: "desc" }, include: { fromUser: { select: { name: true } }, toUser: { select: { name: true } }, by: { select: { name: true } } } },
      duplicatesA: { where: { status: "OPEN" }, include: { otherLead: { select: { id: true, code: true } }, customer: { select: { id: true, code: true, name: true } } } },
      followUps: { orderBy: [{ status: "asc" }, { dueAt: "desc" }], take: 50, include: { assignee: { select: { id: true, name: true } }, closedBy: { select: { name: true } } } },
      siteVisits: {
        orderBy: { scheduledAt: "desc" },
        include: { project: { select: { id: true, name: true } }, unit: { select: { id: true, unitNumber: true } }, coordinator: { select: { id: true, name: true } } },
      },
      bookings: {
        orderBy: { createdAt: "desc" },
        include: { project: { select: { id: true, name: true } }, unit: { select: { unitNumber: true } } },
      },
      suggestions: {
        orderBy: { sharedAt: "desc" },
        include: { project: { select: { id: true, name: true, locality: true, city: true } }, sharedBy: { select: { name: true } }, respondedBy: { select: { name: true } } },
      },
    },
  });
  if (!lead) throw new NotFoundError("Lead");
  return lead;
}

export async function listCustomers(f: { q?: string; skip: number; take: number }) {
  await requirePermission("leads", "view");
  const where: Prisma.CustomerWhereInput = {};
  if (f.q) {
    const digits = f.q.replace(/\D/g, "");
    where.OR = [
      { name: { contains: f.q, mode: "insensitive" } }, { code: { contains: f.q, mode: "insensitive" } }, { email: { contains: f.q, mode: "insensitive" } },
      ...(digits.length >= 4 ? [{ mobile: { contains: digits.slice(-10) } }, { altMobile: { contains: digits.slice(-10) } }] : []),
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.customer.findMany({
      where, orderBy: { createdAt: "desc" }, skip: f.skip, take: f.take,
      include: { leads: { select: { id: true, status: true, receivedAt: true, project: { select: { name: true } } }, orderBy: { receivedAt: "desc" } } },
    }),
    prisma.customer.count({ where }),
  ]);
  return { rows, total };
}

export async function getCustomer(id: string) {
  await requirePermission("leads", "view");
  const c = await prisma.customer.findUnique({
    where: { id },
    include: {
      createdBy: { select: { name: true } },
      leads: {
        orderBy: { receivedAt: "desc" },
        include: {
          project: { select: { id: true, name: true } }, assignee: { select: { name: true } }, campaign: { select: { id: true, name: true } },
          followUps: { where: { status: "PENDING" }, select: { id: true, code: true, dueAt: true, action: true, assignee: { select: { name: true } } } },
          siteVisits: { orderBy: { scheduledAt: "desc" }, select: { id: true, code: true, status: true, scheduledAt: true, visitedAt: true, project: { select: { id: true, name: true } } } },
          suggestions: { select: { response: true, project: { select: { id: true, name: true } } } },
        },
      },
    },
  });
  if (!c) throw new NotFoundError("Customer");
  const activities = await prisma.leadActivity.findMany({
    where: { lead: { customerId: id } },
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
    take: 500,
    include: { author: { select: { name: true } }, project: { select: { id: true, name: true } }, lead: { select: { id: true, code: true } } },
  });
  return { ...c, activities };
}

/** Live duplicate check while capturing a lead: the customer behind a mobile number and their open enquiries. */
export async function lookupMobile(raw: string) {
  await requirePermission("leads", "view");
  const m = normaliseMobile(raw);
  if (!m) return null;
  return prisma.customer.findUnique({
    where: { mobile: m },
    select: { id: true, code: true, name: true, email: true, city: true, leads: { select: { id: true, code: true, status: true, project: { select: { name: true } }, assignee: { select: { name: true } } }, orderBy: { receivedAt: "desc" } } },
  });
}

// ───────────────────────── Mutations ─────────────────────────

/**
 * Capture an enquiry. The mobile number identifies the customer: an existing customer is reused (never duplicated
 * because another project is enquired about). A second open enquiry for the same customer and project is refused.
 * The same email on a different customer is flagged for manual review, not merged.
 */
export async function captureLead(input: LeadCaptureInput) {
  const actor = await requirePermission("leads", "create");
  const r = await captureLeadAs(actor, input);
  await runNewLeadAutomation(r.lead.id);
  return r;
}

/** New-lead automation (auto-assign, first follow-up) runs after the capture commits; a failure there never loses the lead. */
export async function runNewLeadAutomation(leadId: string) {
  try {
    const { applyNewLeadRules } = await import("./automation");
    await applyNewLeadRules(leadId);
  } catch (e) {
    console.error("New-lead automation failed for", leadId, e);
  }
}

/** Where an automatically captured enquiry came from, e.g. { source: "META_LEAD_ADS", id: "<Meta lead id>" }. */
export type ExternalRef = { source: string; id: string; note?: string };

/** Capture as a given actor (a signed-in user, or the automation account for integrations). Permission is checked by the caller. */
export async function captureLeadAs(actor: SessionUser, input: LeadCaptureInput, ext?: ExternalRef) {
  const mobile = mobileOrThrow(input.mobile);
  const altMobile = input.altMobile ? mobileOrThrow(input.altMobile, "altMobile") : null;
  if (input.receivedAt.getTime() > Date.now() + 5 * 60_000) throw new AppError("Received date cannot be in the future.", 400, { receivedAt: "Future date." });
  await assertActiveUser(input.assigneeId, "assigneeId");
  const { developerId } = await resolveLinks(input);

  return prisma.$transaction(async (tx) => {
    let customer = await tx.customer.findUnique({ where: { mobile } });
    let reusedCustomer = false;
    if (customer) {
      reusedCustomer = true;
      const open = await tx.lead.findFirst({ where: { customerId: customer.id, projectId: input.projectId, status: { notIn: CLOSED_STATUSES } }, select: { code: true } });
      if (open) throw new AppError(`${customer.name} already has an open enquiry ${open.code}${input.projectId ? " for this project" : " with no project"}. Log the interaction on that lead instead.`, 400, { mobile: `Open enquiry ${open.code} exists.` });
      const fill: Prisma.CustomerUpdateInput = {};
      if (!customer.email && input.email) fill.email = input.email;
      if (!customer.city && input.city) fill.city = input.city;
      if (!customer.altMobile && altMobile && altMobile !== mobile) fill.altMobile = altMobile;
      if (Object.keys(fill).length) customer = await tx.customer.update({ where: { id: customer.id }, data: fill });
    } else {
      const code = await nextCode(tx, "customer");
      customer = await tx.customer.create({ data: { code, name: input.name, mobile, altMobile, email: input.email, city: input.city, createdById: actor.id } });
      await audit(tx, actor, { action: "CREATE", entity: "Customer", entityId: customer.id, summary: `Created customer ${code} ${customer.name}`, after: customer });
    }

    const code = await nextCode(tx, "lead");
    const now = new Date();
    const lead = await tx.lead.create({
      data: {
        code, customerId: customer.id, receivedAt: input.receivedAt, source: input.source, campaignId: input.campaignId, developerId, projectId: input.projectId,
        propertyType: input.propertyType, budgetMin: input.budgetMin, budgetMax: input.budgetMax, preferredArea: input.preferredArea, preferredCity: input.preferredCity,
        bhk: input.bhk, plotSize: input.plotSize, facing: input.facing, purpose: input.purpose, timeline: input.timeline, preferences: input.preferences,
        priority: input.priority, createdById: actor.id,
        ...(ext ? { externalSource: ext.source, externalId: ext.id } : {}),
      },
    });
    await tx.leadActivity.create({
      data: { leadId: lead.id, type: "LEAD_CREATED", occurredAt: input.receivedAt, body: `Enquiry received via ${SOURCE_LABEL[input.source]}.${reusedCustomer ? " Existing customer." : ""}${ext?.note ? ` ${ext.note}` : ""}`, source: "SYSTEM", authorId: actor.id },
    });
    if (input.remarks) {
      await tx.leadActivity.create({ data: { leadId: lead.id, type: "NOTE", occurredAt: now, body: input.remarks, authorId: actor.id } });
      await tx.lead.update({ where: { id: lead.id }, data: { lastActivityAt: now } });
    }
    await audit(tx, actor, { action: "CREATE", entity: "Lead", entityId: lead.id, summary: `Captured lead ${code} for ${customer.code} ${customer.name}`, after: lead });

    if (reusedCustomer && input.name.trim().toLowerCase() !== customer.name.trim().toLowerCase()) {
      await tx.duplicateCandidate.create({ data: { leadId: lead.id, customerId: customer.id, reason: `Mobile matches ${customer.code} but the name entered was "${input.name}" (on file: "${customer.name}").` } });
    }
    if (input.email) {
      const other = await tx.customer.findFirst({ where: { email: { equals: input.email, mode: "insensitive" }, id: { not: customer.id } } });
      if (other) await tx.duplicateCandidate.create({ data: { leadId: lead.id, customerId: other.id, reason: `Email ${input.email} also belongs to ${other.code} ${other.name} (different mobile).` } });
    }
    if (input.assigneeId) {
      const names = await userNames([input.assigneeId]);
      await writeAssignment(tx, actor, { ...lead, assigneeId: null }, input.assigneeId, null, names);
    }
    return { lead, customer, reusedCustomer };
  });
}

export async function updateLead(id: string, input: LeadEditInput) {
  const actor = await requirePermission("leads", "edit");
  const { developerId } = await resolveLinks(input);
  return prisma.$transaction(async (tx) => {
    const before = await tx.lead.findUnique({ where: { id } });
    if (!before) throw new NotFoundError("Lead");
    if (input.receivedAt.getTime() > Date.now() + 5 * 60_000) throw new AppError("Received date cannot be in the future.", 400, { receivedAt: "Future date." });
    if (input.projectId !== before.projectId && input.projectId) {
      const open = await tx.lead.findFirst({ where: { id: { not: id }, customerId: before.customerId, projectId: input.projectId, status: { notIn: CLOSED_STATUSES } }, select: { code: true } });
      if (open) throw new AppError(`This customer already has open enquiry ${open.code} for that project.`, 400, { projectId: "Open enquiry exists." });
    }
    const data = { ...input, developerId };
    const lead = await tx.lead.update({ where: { id }, data });
    const ch = diff(before as unknown as Record<string, unknown>, data);
    if (ch.changed.length) await audit(tx, actor, { action: "UPDATE", entity: "Lead", entityId: id, summary: `Updated ${lead.code}: ${ch.changed.join(", ")}`, before: ch.before, after: ch.after });
    return lead;
  });
}

export async function updateCustomer(id: string, input: CustomerInput) {
  const actor = await requirePermission("leads", "edit");
  const mobile = mobileOrThrow(input.mobile);
  const altMobile = input.altMobile ? mobileOrThrow(input.altMobile, "altMobile") : null;
  return prisma.$transaction(async (tx) => {
    const before = await tx.customer.findUnique({ where: { id } });
    if (!before) throw new NotFoundError("Customer");
    if (mobile !== before.mobile) {
      const clash = await tx.customer.findUnique({ where: { mobile } });
      if (clash) throw new AppError(`${clash.code} ${clash.name} already uses this mobile number. Flag a duplicate instead of changing it.`, 400, { mobile: "Belongs to another customer." });
    }
    const data = { name: input.name, mobile, altMobile, email: input.email, city: input.city };
    const c = await tx.customer.update({ where: { id }, data });
    const ch = diff(before as unknown as Record<string, unknown>, data);
    if (ch.changed.length) await audit(tx, actor, { action: "UPDATE", entity: "Customer", entityId: id, summary: `Updated customer ${c.code}: ${ch.changed.join(", ")}`, before: ch.before, after: ch.after });
    return c;
  });
}

export async function changeLeadStatus(id: string, to: LeadStatus, reason: string | null) {
  const actor = await requirePermission("leads", "edit");
  if (!LEAD_STATUSES.includes(to)) throw new AppError("Unknown status.");
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id } });
    if (!lead) throw new NotFoundError("Lead");
    return writeStatusChange(tx, actor, lead, to, reason?.trim() || null);
  });
}

/** Log an interaction (append-only) and optionally move the lead to a new status in the same step. */
export async function addActivity(leadId: string, input: ActivityInput) {
  const actor = await requirePermission("leads", "edit");
  const now = new Date();
  const occurredAt = input.occurredAt ?? now;
  if (occurredAt.getTime() > now.getTime() + 5 * 60_000) throw new AppError("Activity time cannot be in the future.", 400, { occurredAt: "Future time." });
  if (input.projectId && !(await prisma.project.findUnique({ where: { id: input.projectId }, select: { id: true } }))) throw new AppError("Project not found.", 400, { projectId: "Not found." });
  await assertActiveUser(input.nextAssigneeId, "nextAssigneeId");
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new NotFoundError("Lead");
    if (occurredAt.getTime() < lead.receivedAt.getTime() - 86400_000) throw new AppError("Activity time is before the enquiry was received.", 400, { occurredAt: "Before enquiry." });
    const a = await tx.leadActivity.create({
      data: {
        leadId, type: input.type, occurredAt, callOutcome: CALL_TYPES.includes(input.type) ? input.callOutcome : null, body: input.body,
        projectId: input.projectId, customerResponse: input.customerResponse, templateName: input.templateName, authorId: actor.id,
      },
    });
    const reached = (CALL_TYPES.includes(input.type) && input.callOutcome === "CONNECTED") || ["CALL_INBOUND", "WHATSAPP_RECEIVED", "MEETING", "NEGOTIATION"].includes(input.type);
    const upd: Prisma.LeadUpdateInput = {};
    if (!lead.lastActivityAt || occurredAt > lead.lastActivityAt) upd.lastActivityAt = occurredAt;
    if (reached && !lead.contactedAt) upd.contactedAt = occurredAt;
    if (Object.keys(upd).length) await tx.lead.update({ where: { id: leadId }, data: upd });
    await audit(tx, actor, { action: "ACTIVITY", entity: "Lead", entityId: leadId, summary: `${lead.code}: logged ${ACTIVITY_LABEL[input.type].toLowerCase()}${input.callOutcome ? ` (${humanize(input.callOutcome)})` : ""}` });
    // Follow-up loop: this interaction can answer the pending follow-up and set the next one.
    const summary = `${ACTIVITY_LABEL[input.type]}${input.callOutcome ? ` (${humanize(input.callOutcome)})` : ""}${input.body ? `: ${input.body.slice(0, 200)}` : ""}`;
    const plan = nextPlan(input);
    const pending = await tx.followUp.findFirst({ where: { leadId, status: "PENDING" }, select: { code: true } });
    if (plan && pending && !input.completeFollowUp)
      throw new AppError(`${pending.code} is still pending. Tick "completes the pending follow-up" or postpone ${pending.code} instead of adding another.`, 409, { nextDueAt: "A follow-up is already pending." });
    if (input.completeFollowUp && pending) await completePendingFollowUpTx(tx, actor, lead, summary, occurredAt);
    if (input.newStatus && input.newStatus !== lead.status) {
      const fresh = await tx.lead.findUniqueOrThrow({ where: { id: leadId } });
      await writeStatusChange(tx, actor, fresh, input.newStatus, input.reason, now);
    }
    if (plan) {
      const fresh = await tx.lead.findUniqueOrThrow({ where: { id: leadId } });
      await createFollowUpTx(tx, actor, fresh, { ...plan, assigneeId: plan.assigneeId ?? fresh.assigneeId });
    }
    return a;
  });
}

/** Assign (or unassign with null) one or many leads. Every change is kept in the ownership history and audit log. */
export async function assignLeads(ids: string[], toUserId: string | null, note: string | null) {
  const actor = await requirePermission("leads", "edit");
  if (!ids.length) throw new AppError("Select at least one lead.");
  if (ids.length > 500) throw new AppError("Assign at most 500 leads at a time.");
  await assertActiveUser(toUserId, "toUserId");
  return prisma.$transaction(async (tx) => {
    const leads = await tx.lead.findMany({ where: { id: { in: ids } } });
    if (leads.length !== new Set(ids).size) throw new NotFoundError("Lead");
    const names = await userNames([toUserId, ...leads.map((l) => l.assigneeId)]);
    let changed = 0;
    for (const l of leads) if (await writeAssignment(tx, actor, l, toUserId, note?.trim() || null, names)) changed++;
    return changed;
  }, { timeout: 60_000 });
}

// ───────────────────────── Duplicate review ─────────────────────────

export async function listDuplicates(status: string | undefined, skip: number, take: number) {
  await requirePermission("leads", "view");
  const where: Prisma.DuplicateCandidateWhereInput = { status: status === "resolved" ? { not: "OPEN" } : "OPEN" };
  const inc = { customer: { select: { id: true, code: true, name: true, mobile: true } }, project: { select: { name: true } }, assignee: { select: { name: true } } } as const;
  const [rows, total] = await Promise.all([
    prisma.duplicateCandidate.findMany({
      where, orderBy: { createdAt: "desc" }, skip, take,
      include: {
        lead: { include: inc },
        otherLead: { include: inc },
        customer: { select: { id: true, code: true, name: true, mobile: true, email: true } },
        importBatch: { select: { id: true, code: true } },
        resolvedBy: { select: { name: true } },
      },
    }),
    prisma.duplicateCandidate.count({ where }),
  ]);
  return { rows, total };
}

/** Resolve a flagged pair. Confirming a duplicate marks the flagged lead Invalid/Duplicate; nothing is merged or deleted. */
export async function resolveDuplicate(id: string, resolution: "NOT_DUPLICATE" | "CONFIRMED_DUPLICATE", note: string | null) {
  const actor = await requirePermission("leads", "edit");
  if (!["NOT_DUPLICATE", "CONFIRMED_DUPLICATE"].includes(resolution)) throw new AppError("Choose a resolution.");
  return prisma.$transaction(async (tx) => {
    const d = await tx.duplicateCandidate.findUnique({ where: { id }, include: { lead: true, otherLead: { select: { code: true } }, customer: { select: { code: true } } } });
    if (!d) throw new NotFoundError("Duplicate flag");
    if (d.status !== "OPEN") throw new AppError("This flag has already been resolved.");
    await tx.duplicateCandidate.update({ where: { id }, data: { status: resolution, resolvedAt: new Date(), resolvedById: actor.id, resolutionNote: note } });
    if (resolution === "CONFIRMED_DUPLICATE" && d.lead.status !== "INVALID") {
      const ref = d.otherLead?.code ?? d.customer?.code ?? "another record";
      await writeStatusChange(tx, actor, d.lead, "INVALID", `Duplicate of ${ref}${note ? `: ${note}` : ""}`);
    }
    await audit(tx, actor, { action: "DUPLICATE_RESOLVED", entity: "Lead", entityId: d.leadId, summary: `${d.lead.code}: duplicate flag resolved as ${humanize(resolution)}`, after: { reason: d.reason, resolution, note } });
  });
}
