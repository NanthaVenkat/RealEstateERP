import "server-only";
import { z } from "zod";
import type { BookingStatus, Prisma, PropertyType, UnitStatus } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { requirePermission, type SessionUser } from "../auth";
import { audit, diff } from "../audit";
import { nextCode } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { fmtDate, fmtMoney, humanize, istToday, round2 } from "../format";
import { resolveRange } from "../date-range";
import { optDate, optStr, reqDate } from "../validation/common";
import { STATUS_LABEL } from "../lead-vocab";
import { BOOKING_STATUS_LABEL, LIVE_BOOKING_STATUSES, SALE_STATUSES, TRIGGER_LABEL } from "../finance-vocab";
import { expectedCommission, resolveRule } from "./commission";
import { writeStatusChange } from "./crm-core";

// ───────────────────────── Validation ─────────────────────────

const money = (label: string) =>
  z.preprocess(
    (v) => (v === "" || v == null ? undefined : typeof v === "string" ? v.replace(/[,₹\s]/g, "") : v),
    z.coerce.number({ error: `${label} is required.` }).positive(`${label} must be greater than 0.`).max(1e11, `${label} is too large.`),
  );
const optMoney0 = z.preprocess(
  (v) => (v === "" || v == null ? null : typeof v === "string" ? v.replace(/[,₹\s]/g, "") : v),
  z.coerce.number({ error: "Enter a valid amount." }).nonnegative("Amount cannot be negative.").max(1e11).nullable(),
);

const amountsRefine = (d: { saleValue?: number; bookingAmount: number | null; paymentDate: Date | null }, ctx: z.RefinementCtx) => {
  if (d.saleValue != null && d.bookingAmount != null && d.bookingAmount > d.saleValue)
    ctx.addIssue({ code: "custom", path: ["bookingAmount"], message: "Booking amount cannot exceed the sale value." });
  if (d.paymentDate && d.bookingAmount == null) ctx.addIssue({ code: "custom", path: ["bookingAmount"], message: "Enter the amount paid on the payment date." });
};

export const bookingSchema = z
  .object({
    leadId: z.string({ error: "Choose the customer enquiry." }).min(1, "Choose the customer enquiry."),
    unitId: z.string({ error: "Choose the unit." }).min(1, "Choose the unit."),
    bookingDate: reqDate("Booking date"),
    saleValue: money("Sale value"),
    bookingAmount: optMoney0,
    paymentDate: optDate,
    developerRef: optStr(120),
    agreementDate: optDate,
    notes: optStr(2000),
  })
  .superRefine(amountsRefine);
export type BookingInput = z.infer<typeof bookingSchema>;

/** While a booking is only initiated, its commercial terms can still change. */
export const bookingEditSchema = z
  .object({
    bookingDate: reqDate("Booking date"),
    saleValue: money("Sale value"),
    bookingAmount: optMoney0,
    paymentDate: optDate,
    developerRef: optStr(120),
    agreementDate: optDate,
    notes: optStr(2000),
  })
  .superRefine(amountsRefine);
/** After confirmation the sale value, date and unit are fixed (commission was calculated on them). */
export const bookingDetailsSchema = z
  .object({ bookingAmount: optMoney0, paymentDate: optDate, developerRef: optStr(120), agreementDate: optDate, notes: optStr(2000) })
  .superRefine(amountsRefine);

export const registerSchema = z.object({ registrationDate: reqDate("Registration date") });
export const triggerSchema = z.object({ triggerDate: reqDate("Trigger date"), triggerNote: optStr(500) });
export const cancelSchema = z.object({ reason: z.string({ error: "Give the reason for cancelling." }).trim().min(5, "Give the reason for cancelling (at least 5 characters).").max(1000) });

// ───────────────────────── Helpers ─────────────────────────

function assertNotFuture(d: Date | null | undefined, field: string, label: string) {
  if (d && d.getTime() > istToday().getTime()) throw new AppError(`${label} cannot be in the future.`, 400, { [field]: "Future date." });
}

async function lockUnit(tx: Tx, unitId: string) {
  await tx.$queryRaw`SELECT 1 FROM "Unit" WHERE "id" = ${unitId} FOR UPDATE`;
  const unit = await tx.unit.findUnique({ where: { id: unitId }, include: { project: { select: { id: true, name: true, code: true, isArchived: true, developerId: true } } } });
  if (!unit) throw new NotFoundError("Unit");
  return unit;
}

async function setUnitStatus(tx: Tx, actor: SessionUser, unit: { id: string; unitNumber: string; status: UnitStatus }, to: UnitStatus, reason: string) {
  if (unit.status === to) return;
  const res = await tx.unit.updateMany({ where: { id: unit.id, status: unit.status }, data: { status: to, statusUpdatedAt: new Date() } });
  if (res.count !== 1) throw new AppError(`Unit ${unit.unitNumber} was changed by someone else. Reload and try again.`, 409);
  await tx.unitStatusHistory.create({ data: { unitId: unit.id, fromStatus: unit.status, toStatus: to, reason, changedById: actor.id } });
}

async function bookingActivity(tx: Tx, actor: SessionUser, b: { id: string; leadId: string; projectId: string }, type: "BOOKING_CREATED" | "BOOKING_CONFIRMED" | "BOOKING_REGISTERED" | "BOOKING_CANCELLED", body: string) {
  await tx.leadActivity.create({ data: { leadId: b.leadId, bookingId: b.id, projectId: b.projectId, type, occurredAt: new Date(), body, source: "SYSTEM", authorId: actor.id } });
  await tx.lead.update({ where: { id: b.leadId }, data: { lastActivityAt: new Date() } });
}

/** Rule and expected commission for a unit sold on a date. */
export async function commissionFor(db: Tx | typeof prisma, unit: { projectId: string; propertyType: PropertyType }, bookingDate: Date, saleValue: number) {
  const rule = await resolveRule(unit.projectId, unit.propertyType, bookingDate, db as Tx);
  return { rule, expected: rule ? round2(expectedCommission(rule, saleValue)) : null };
}

/** Live preview for the booking form (no write). */
export async function commissionPreview(unitId: string, bookingDate: Date, saleValue: number | null) {
  await requirePermission("bookings", "view");
  const unit = await prisma.unit.findUnique({ where: { id: unitId }, select: { projectId: true, propertyType: true } });
  if (!unit) throw new NotFoundError("Unit");
  const { rule, expected } = await commissionFor(prisma, unit, bookingDate, saleValue ?? 0);
  return rule
    ? { ruleCode: rule.code, version: rule.version, type: rule.commissionType, rate: rule.rate ? Number(rule.rate) : null, fixed: rule.fixedAmount ? Number(rule.fixedAmount) : null, trigger: rule.trigger, expected: saleValue ? expected : null, dueDays: rule.paymentDueDays }
    : null;
}

// ───────────────────────── Lifecycle ─────────────────────────

const NO_BOOKING_LEAD = ["DROPPED", "NOT_INTERESTED", "INVALID"];

export async function createBooking(input: BookingInput) {
  const actor = await requirePermission("bookings", "create");
  assertNotFuture(input.bookingDate, "bookingDate", "Booking date");
  assertNotFuture(input.paymentDate, "paymentDate", "Payment date");
  assertNotFuture(input.agreementDate, "agreementDate", "Agreement date");
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id: input.leadId }, include: { customer: { select: { name: true } } } });
    if (!lead) throw new AppError("Enquiry not found.", 400, { leadId: "Not found." });
    if (NO_BOOKING_LEAD.includes(lead.status))
      throw new AppError(`${lead.code} is ${STATUS_LABEL[lead.status]}. Reopen the enquiry before recording a booking.`, 400, { leadId: "Enquiry is closed." });
    const unit = await lockUnit(tx, input.unitId);
    if (unit.project.isArchived) throw new AppError(`${unit.project.name} is archived.`, 400, { unitId: "Archived project." });
    const live = await tx.booking.findFirst({ where: { unitId: unit.id, status: { in: LIVE_BOOKING_STATUSES } }, select: { code: true } });
    if (live) throw new AppError(`Unit ${unit.unitNumber} is already held by booking ${live.code}.`, 409, { unitId: "Already booked." });
    if (!["AVAILABLE", "ON_HOLD"].includes(unit.status))
      throw new AppError(`Unit ${unit.unitNumber} is ${humanize(unit.status)} in the inventory register. Only available or on-hold units can be booked.`, 400, { unitId: "Not available." });
    const { rule, expected } = await commissionFor(tx, unit, input.bookingDate, input.saleValue);
    const code = await nextCode(tx, "booking");
    const b = await tx.booking.create({
      data: {
        code, leadId: lead.id, projectId: unit.projectId, unitId: unit.id, bookingDate: input.bookingDate, saleValue: input.saleValue,
        bookingAmount: input.bookingAmount, paymentDate: input.paymentDate, developerRef: input.developerRef, agreementDate: input.agreementDate, notes: input.notes,
        commissionRuleId: rule?.id ?? null, expectedCommission: expected, createdById: actor.id,
      },
    });
    await setUnitStatus(tx, actor, unit, "ON_HOLD", `Held for booking ${code} (${lead.customer.name})`);
    await bookingActivity(tx, actor, b, "BOOKING_CREATED", `${code}: ${unit.project.name} unit ${unit.unitNumber}, sale value ${fmtMoney(input.saleValue)}, booked ${fmtDate(input.bookingDate, true)}. Awaiting developer confirmation.`);
    // The enquiry is now in negotiation/booking unless it already is.
    if (!["NEGOTIATION", "BOOKED"].includes(lead.status)) await writeStatusChange(tx, actor, lead, "NEGOTIATION", `Booking ${code} initiated`, new Date(), { viaBooking: true });
    await audit(tx, actor, {
      action: "CREATE", entity: "Booking", entityId: b.id, summary: `Booking ${code} initiated: ${lead.code} ${lead.customer.name}, ${unit.project.name} ${unit.unitNumber}, ${fmtMoney(input.saleValue)}`,
      after: { ...input, rule: rule?.code ?? null, expectedCommission: expected },
    });
    return b;
  });
}

async function loadForUpdate(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "Booking" WHERE "id" = ${id} FOR UPDATE`;
  const b = await tx.booking.findUnique({
    where: { id },
    include: { lead: true, unit: true, project: { select: { name: true } }, commissionRule: true, _count: { select: { documents: { where: { isArchived: false, kind: "BOOKING_PROOF" } } } } },
  });
  if (!b) throw new NotFoundError("Booking");
  return b;
}

export async function updateBooking(id: string, raw: Record<string, unknown>) {
  const actor = await requirePermission("bookings", "edit");
  return prisma.$transaction(async (tx) => {
    const b = await loadForUpdate(tx, id);
    if (b.status === "CANCELLED") throw new AppError("A cancelled booking cannot be changed.");
    if (b.status === "INITIATED") {
      const input = bookingEditSchema.parse(raw);
      assertNotFuture(input.bookingDate, "bookingDate", "Booking date");
      assertNotFuture(input.paymentDate, "paymentDate", "Payment date");
      assertNotFuture(input.agreementDate, "agreementDate", "Agreement date");
      const { rule, expected } = await commissionFor(tx, b.unit, input.bookingDate, input.saleValue);
      const data = { ...input, commissionRuleId: rule?.id ?? null, expectedCommission: expected };
      const changes = diff(b as unknown as Record<string, unknown>, data);
      if (!changes) return b;
      await tx.booking.update({ where: { id }, data });
      await audit(tx, actor, { action: "UPDATE", entity: "Booking", entityId: id, summary: `Updated booking ${b.code}`, ...changes });
      return b;
    }
    const input = bookingDetailsSchema.parse(raw);
    assertNotFuture(input.paymentDate, "paymentDate", "Payment date");
    assertNotFuture(input.agreementDate, "agreementDate", "Agreement date");
    if (input.bookingAmount != null && input.bookingAmount > Number(b.saleValue)) throw new AppError("Booking amount cannot exceed the sale value.", 400, { bookingAmount: "Too high." });
    const changes = diff(b as unknown as Record<string, unknown>, input);
    if (!changes) return b;
    const data: Prisma.BookingUpdateInput = { ...input };
    // An agreement-triggered commission becomes due when the agreement date is first recorded.
    if (b.commissionRule?.trigger === "AGREEMENT" && input.agreementDate && !b.triggerDate) {
      data.triggerDate = input.agreementDate;
    }
    await tx.booking.update({ where: { id }, data });
    await audit(tx, actor, { action: "UPDATE", entity: "Booking", entityId: id, summary: `Updated booking ${b.code} details`, ...changes });
    return b;
  });
}

export async function confirmBooking(id: string) {
  const actor = await requirePermission("bookings", "approve");
  return prisma.$transaction(async (tx) => {
    const b = await loadForUpdate(tx, id);
    if (b.status !== "INITIATED") throw new AppError(`${b.code} is ${BOOKING_STATUS_LABEL[b.status]}; only an initiated booking can be confirmed.`);
    if (!b.developerRef && b._count.documents === 0)
      throw new AppError("Add the developer's confirmation reference or upload the booking confirmation document before confirming.", 400, { developerRef: "Developer confirmation required." });
    const { rule, expected } = await commissionFor(tx, b.unit, b.bookingDate, Number(b.saleValue));
    if (!rule)
      throw new AppError(`No commission rule covers ${b.project.name} (${humanize(b.unit.propertyType)}) on ${fmtDate(b.bookingDate, true)}. Add or revise the project's commission rule before confirming.`, 400);
    const unit = await lockUnit(tx, b.unitId);
    await setUnitStatus(tx, actor, unit, "BOOKED", `Booking ${b.code} confirmed`);
    const triggerDate = rule.trigger === "BOOKING" ? b.bookingDate : rule.trigger === "AGREEMENT" && b.agreementDate ? b.agreementDate : null;
    const now = new Date();
    const res = await tx.booking.updateMany({
      where: { id, status: "INITIATED" },
      data: { status: "CONFIRMED", confirmedAt: now, confirmedById: actor.id, commissionRuleId: rule.id, expectedCommission: expected, triggerDate, triggerNote: null },
    });
    if (res.count !== 1) throw new AppError("The booking was changed by someone else. Reload and try again.", 409);
    await bookingActivity(tx, actor, b, "BOOKING_CONFIRMED", `${b.code} confirmed: ${b.project.name} unit ${b.unit.unitNumber}, ${fmtMoney(b.saleValue)}. Expected commission ${fmtMoney(expected)} under ${rule.code} v${rule.version} (${TRIGGER_LABEL[rule.trigger].toLowerCase()}).`);
    const lead = await tx.lead.findUniqueOrThrow({ where: { id: b.leadId } });
    if (lead.status !== "BOOKED") await writeStatusChange(tx, actor, lead, "BOOKED", `Booking ${b.code} confirmed`, now, { viaBooking: true });
    await audit(tx, actor, {
      action: "CONFIRM", entity: "Booking", entityId: id, summary: `Confirmed booking ${b.code}: expected commission ${fmtMoney(expected)} (${rule.code} v${rule.version})`,
      before: { status: "INITIATED" }, after: { status: "CONFIRMED", rule: rule.code, expectedCommission: expected, triggerDate },
    });
  });
}

export async function registerBooking(id: string, input: z.infer<typeof registerSchema>) {
  const actor = await requirePermission("bookings", "edit");
  assertNotFuture(input.registrationDate, "registrationDate", "Registration date");
  return prisma.$transaction(async (tx) => {
    const b = await loadForUpdate(tx, id);
    if (b.status !== "CONFIRMED") throw new AppError(`${b.code} is ${BOOKING_STATUS_LABEL[b.status]}; only a confirmed booking can be registered.`);
    if (input.registrationDate < b.bookingDate) throw new AppError("Registration date is before the booking date.", 400, { registrationDate: "Before booking." });
    const unit = await lockUnit(tx, b.unitId);
    await setUnitStatus(tx, actor, unit, "SOLD", `Booking ${b.code} registered`);
    const setTrigger = b.commissionRule?.trigger === "REGISTRATION" && !b.triggerDate;
    await tx.booking.update({
      where: { id },
      data: { status: "REGISTERED", registrationDate: input.registrationDate, ...(setTrigger ? { triggerDate: input.registrationDate } : {}) },
    });
    await bookingActivity(tx, actor, b, "BOOKING_REGISTERED", `${b.code} registered on ${fmtDate(input.registrationDate, true)}; unit ${b.unit.unitNumber} marked sold.`);
    await audit(tx, actor, { action: "REGISTER", entity: "Booking", entityId: id, summary: `Booking ${b.code} registered ${fmtDate(input.registrationDate, true)}`, before: { status: b.status }, after: { status: "REGISTERED", registrationDate: input.registrationDate } });
  });
}

/** Record when the agreed commission trigger happened (milestone / other triggers, or a correction before invoicing). */
export async function setTriggerDate(id: string, input: z.infer<typeof triggerSchema>) {
  const actor = await requirePermission("bookings", "edit");
  assertNotFuture(input.triggerDate, "triggerDate", "Trigger date");
  return prisma.$transaction(async (tx) => {
    const b = await loadForUpdate(tx, id);
    if (!SALE_STATUSES.includes(b.status)) throw new AppError("Commission becomes due only on a confirmed booking.");
    if (input.triggerDate < b.bookingDate) throw new AppError("The trigger date is before the booking date.", 400, { triggerDate: "Before booking." });
    const invoiced = await tx.commissionInvoiceLine.count({ where: { bookingId: id, invoice: { status: { not: "CANCELLED" } } } });
    if (invoiced && b.triggerDate) throw new AppError("Commission on this booking has been invoiced; the trigger date can no longer change.");
    await tx.booking.update({ where: { id }, data: { triggerDate: input.triggerDate, triggerNote: input.triggerNote } });
    await audit(tx, actor, {
      action: "UPDATE", entity: "Booking", entityId: id, summary: `${b.code}: commission trigger recorded on ${fmtDate(input.triggerDate, true)}${input.triggerNote ? ` (${input.triggerNote})` : ""}`,
      before: { triggerDate: b.triggerDate }, after: input,
    });
  });
}

export async function cancelBooking(id: string, input: z.infer<typeof cancelSchema>) {
  const actor = await requirePermission("bookings", "edit");
  return prisma.$transaction(async (tx) => {
    const b = await loadForUpdate(tx, id);
    if (b.status === "CANCELLED") throw new AppError(`${b.code} is already cancelled.`);
    if (b.status === "REGISTERED") throw new AppError(`${b.code} is registered. A registered sale cannot be cancelled here; record the correction with the developer and BBIT Finance.`);
    const lines = await tx.commissionInvoiceLine.findMany({ where: { bookingId: id, invoice: { status: { not: "CANCELLED" } } }, include: { invoice: { select: { invoiceNumber: true } } } });
    if (lines.length) throw new AppError(`Commission on ${b.code} is on invoice ${lines.map((l) => l.invoice.invoiceNumber).join(", ")}. Cancel that invoice first.`, 409);
    const now = new Date();
    const res = await tx.booking.updateMany({ where: { id, status: b.status }, data: { status: "CANCELLED", cancelledAt: now, cancelReason: input.reason, cancelledById: actor.id } });
    if (res.count !== 1) throw new AppError("The booking was changed by someone else. Reload and try again.", 409);
    // Release the unit only if the booking still holds it.
    const unit = await lockUnit(tx, b.unitId);
    if (["ON_HOLD", "BOOKED"].includes(unit.status)) await setUnitStatus(tx, actor, unit, "AVAILABLE", `Booking ${b.code} cancelled: ${input.reason}`);
    await bookingActivity(tx, actor, b, "BOOKING_CANCELLED", `${b.code} cancelled (${BOOKING_STATUS_LABEL[b.status].toLowerCase()} → cancelled): ${input.reason}. Unit ${b.unit.unitNumber} released.`);
    // A booked enquiry with no remaining sale goes back to negotiation (kept open, history kept).
    const lead = await tx.lead.findUniqueOrThrow({ where: { id: b.leadId } });
    const otherSale = await tx.booking.count({ where: { leadId: b.leadId, id: { not: id }, status: { in: SALE_STATUSES } } });
    if (lead.status === "BOOKED" && !otherSale) await writeStatusChange(tx, actor, lead, "NEGOTIATION", `Booking ${b.code} cancelled: ${input.reason}`, now, { viaBooking: true });
    await audit(tx, actor, { action: "CANCEL", entity: "Booking", entityId: id, summary: `Cancelled booking ${b.code}: ${input.reason}`, before: { status: b.status }, after: { status: "CANCELLED", reason: input.reason } });
  });
}

// ───────────────────────── Queries ─────────────────────────

export const BOOKING_VIEWS = [
  ["active", "Active"], ["INITIATED", "Awaiting confirmation"], ["CONFIRMED", "Confirmed"], ["REGISTERED", "Registered"], ["CANCELLED", "Cancelled"], ["all", "All"],
] as const;

export type BookingFilters = { view?: string; q?: string; project?: string; developer?: string; city?: string; owner?: string; range?: string; from?: string; to?: string; ptype?: string; source?: string; campaign?: string };

/** Date-only range on the booking date, from an IST preset. */
export function dateOnlyRange(range?: string, from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!range || range === "all") return undefined;
  const r = resolveRange(range, from, to);
  if (!r.from && !r.to) return undefined;
  return { ...(r.from ? { gte: istToday(r.from) } : {}), ...(r.to ? { lt: istToday(r.to) } : {}) };
}

export function bookingWhere(f: BookingFilters, opts: { ignoreView?: boolean } = {}): Prisma.BookingWhereInput {
  const and: Prisma.BookingWhereInput[] = [];
  if (!opts.ignoreView) {
    if (!f.view || f.view === "active") and.push({ status: { in: SALE_STATUSES } });
    else if (f.view !== "all") and.push({ status: f.view as BookingStatus });
  }
  if (f.project) and.push({ projectId: f.project });
  if (f.developer) and.push({ project: { developerId: f.developer } });
  if (f.city) and.push({ project: { city: { equals: f.city, mode: "insensitive" } } });
  if (f.ptype && ["PLOT", "APARTMENT", "VILLA"].includes(f.ptype)) and.push({ unit: { propertyType: f.ptype as "PLOT" } });
  if (f.owner) and.push({ lead: { assigneeId: f.owner === "none" ? null : f.owner } });
  if (f.source) and.push({ lead: { source: f.source as never } });
  if (f.campaign) and.push({ lead: { campaignId: f.campaign } });
  const bd = dateOnlyRange(f.range, f.from, f.to);
  if (bd) and.push({ bookingDate: bd });
  if (f.q?.trim()) {
    const q = f.q.trim();
    const digits = q.replace(/\D/g, "");
    and.push({
      OR: [
        { code: { contains: q, mode: "insensitive" } },
        { developerRef: { contains: q, mode: "insensitive" } },
        { unit: { unitNumber: { contains: q, mode: "insensitive" } } },
        { lead: { code: { contains: q, mode: "insensitive" } } },
        { lead: { customer: { name: { contains: q, mode: "insensitive" } } } },
        ...(digits.length >= 4 ? [{ lead: { customer: { mobile: { contains: digits } } } }] : []),
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

export async function listBookings(f: BookingFilters & { skip: number; take: number }) {
  await requirePermission("bookings", "view");
  const where = bookingWhere(f);
  const base = bookingWhere(f, { ignoreView: true });
  const [rows, total, byStatus, sums] = await Promise.all([
    prisma.booking.findMany({
      where,
      include: {
        lead: { select: { id: true, code: true, assignee: { select: { name: true } }, customer: { select: { name: true, mobile: true } } } },
        project: { select: { id: true, name: true, developer: { select: { companyName: true } } } },
        unit: { select: { unitNumber: true, propertyType: true } },
        commissionRule: { select: { code: true, version: true } },
      },
      orderBy: [{ bookingDate: "desc" }, { code: "desc" }],
      skip: f.skip, take: f.take,
    }),
    prisma.booking.count({ where }),
    prisma.booking.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    prisma.booking.aggregate({ where, _sum: { saleValue: true, expectedCommission: true } }),
  ]);
  const count = (s: BookingStatus) => byStatus.find((x) => x.status === s)?._count._all ?? 0;
  const counts: Record<string, number> = {
    INITIATED: count("INITIATED"), CONFIRMED: count("CONFIRMED"), REGISTERED: count("REGISTERED"), CANCELLED: count("CANCELLED"),
  };
  counts.active = counts.CONFIRMED + counts.REGISTERED;
  counts.all = counts.active + counts.INITIATED + counts.CANCELLED;
  return { rows, total, counts, saleValue: Number(sums._sum.saleValue ?? 0), expected: Number(sums._sum.expectedCommission ?? 0) };
}

export async function getBooking(id: string) {
  await requirePermission("bookings", "view");
  const b = await prisma.booking.findUnique({
    where: { id },
    include: {
      lead: { include: { customer: true, assignee: { select: { name: true } } } },
      project: { include: { developer: { select: { id: true, companyName: true } } } },
      unit: true,
      commissionRule: true,
      confirmedBy: { select: { name: true } }, cancelledBy: { select: { name: true } }, createdBy: { select: { name: true } },
      documents: { where: { isArchived: false }, include: { uploadedBy: { select: { name: true } } }, orderBy: { uploadedAt: "desc" } },
      activities: { include: { author: { select: { name: true } } }, orderBy: { occurredAt: "desc" } },
      invoiceLines: { include: { invoice: { select: { id: true, code: true, invoiceNumber: true, invoiceDate: true, status: true, totalAmount: true, amountReceived: true, amount: true } } } },
    },
  });
  if (!b) throw new NotFoundError("Booking");
  const invoiced = round2(b.invoiceLines.filter((l) => l.invoice.status !== "CANCELLED").reduce((a, l) => a + Number(l.amount), 0));
  return { ...b, invoiced, toInvoice: b.expectedCommission && SALE_STATUSES.includes(b.status) ? round2(Number(b.expectedCommission) - invoiced) : 0 };
}

/** Enquiries a booking can be recorded against (open or already booked). */
export async function bookableLeads(q: string | undefined) {
  await requirePermission("bookings", "create");
  return prisma.lead.findMany({
    where: { status: { notIn: NO_BOOKING_LEAD as never[] }, ...(q?.trim() ? { OR: [{ code: { contains: q.trim(), mode: "insensitive" } }, { customer: { name: { contains: q.trim(), mode: "insensitive" } } }] } : {}) },
    select: { id: true, code: true, status: true, projectId: true, customer: { select: { name: true, mobile: true } }, project: { select: { name: true } } },
    orderBy: { lastActivityAt: { sort: "desc", nulls: "last" } },
    take: 50,
  });
}
