import "server-only";
import { z } from "zod";
import { Prisma, type InvoiceStatus, type PaymentMode } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { requirePermission } from "../auth";
import { audit } from "../audit";
import { nextCode } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { daysBetween, fmtDate, fmtMoney, istToday, round2 } from "../format";
import { optDate, optStr, reqDate } from "../validation/common";
import { AGEING_BUCKETS, ageingBucket, INVOICE_STATUS_LABEL, PAYMENT_MODES, SALE_STATUSES, type AgeingKey } from "../finance-vocab";
import { dateOnlyRange } from "./bookings";

// ───────────────────────── Validation ─────────────────────────

const amountStr = (v: unknown) => (typeof v === "string" ? v.replace(/[,₹\s]/g, "") : v);

export const invoiceSchema = z
  .object({
    projectId: z.string({ error: "Choose the project." }).min(1, "Choose the project."),
    invoiceNumber: z.string({ error: "Enter the invoice number." }).trim().min(1, "Enter the invoice number.").max(50).regex(/^[A-Za-z0-9/_.-]+$/, "Use letters, numbers and / - _ . only."),
    invoiceDate: reqDate("Invoice date"),
    dueDate: optDate,
    taxAmount: z.preprocess((v) => (v === "" || v == null ? 0 : amountStr(v)), z.coerce.number({ error: "Enter a valid tax amount." }).nonnegative("Tax cannot be negative.").max(1e11)),
    notes: optStr(2000),
    lineBooking: z.array(z.string()).default([]),
    lineAmount: z.array(z.string()).default([]),
  })
  .transform((d, ctx) => {
    const lines: { bookingId: string; amount: number }[] = [];
    d.lineBooking.forEach((bookingId, i) => {
      const raw = amountStr(d.lineAmount[i] ?? "");
      if (raw === "" || raw == null) return; // unticked / blank = not on this invoice
      const amount = Number(raw);
      if (!Number.isFinite(amount) || amount <= 0) ctx.addIssue({ code: "custom", path: ["lines"], message: "Each invoiced amount must be greater than 0." });
      else lines.push({ bookingId, amount: round2(amount) });
    });
    if (!lines.length) ctx.addIssue({ code: "custom", path: ["lines"], message: "Add at least one booking to the invoice." });
    if (d.dueDate && d.dueDate < d.invoiceDate) ctx.addIssue({ code: "custom", path: ["dueDate"], message: "Due date is before the invoice date." });
    return { projectId: d.projectId, invoiceNumber: d.invoiceNumber, invoiceDate: d.invoiceDate, dueDate: d.dueDate, taxAmount: round2(d.taxAmount), notes: d.notes, lines };
  });
export type InvoiceInput = z.infer<typeof invoiceSchema>;

export const invoiceMetaSchema = z.object({ dueDate: reqDate("Due date"), notes: optStr(2000) });
export const reasonSchema = z.object({ reason: z.string({ error: "Give a reason." }).trim().min(5, "Give a reason (at least 5 characters).").max(1000) });

export const receiptSchema = z
  .object({
    receivedDate: reqDate("Date received"),
    amount: z.preprocess((v) => (v === "" || v == null ? undefined : amountStr(v)), z.coerce.number({ error: "Enter the amount received." }).positive("Amount must be greater than 0.").max(1e11)),
    mode: z.enum(PAYMENT_MODES as [PaymentMode, ...PaymentMode[]], { error: "Choose how it was received." }),
    reference: optStr(120),
    notes: optStr(1000),
  })
  .superRefine((d, ctx) => {
    if (d.mode !== "CASH" && !d.reference) ctx.addIssue({ code: "custom", path: ["reference"], message: "Enter the UTR / cheque / transaction reference." });
  })
  .transform((d) => ({ ...d, amount: round2(d.amount) }));

// ───────────────────────── Invoiceable commission ─────────────────────────

/** Invoiced amount per booking on live (not cancelled) invoices. */
async function invoicedByBooking(db: Tx | typeof prisma, bookingIds: string[]) {
  if (!bookingIds.length) return new Map<string, number>();
  const rows = await db.commissionInvoiceLine.groupBy({ by: ["bookingId"], where: { bookingId: { in: bookingIds }, invoice: { status: { not: "CANCELLED" } } }, _sum: { amount: true } });
  return new Map(rows.map((r) => [r.bookingId, Number(r._sum.amount ?? 0)]));
}

/** Confirmed bookings of a project whose commission is earned (trigger reached) and not fully invoiced. */
export async function invoiceableBookings(projectId: string) {
  await requirePermission("commission", "view");
  const today = istToday();
  const bookings = await prisma.booking.findMany({
    where: { projectId, status: { in: SALE_STATUSES }, expectedCommission: { gt: 0 } },
    include: { unit: { select: { unitNumber: true } }, lead: { select: { code: true, customer: { select: { name: true } } } }, commissionRule: { select: { code: true, version: true, trigger: true, paymentDueDays: true } } },
    orderBy: { bookingDate: "asc" },
  });
  const inv = await invoicedByBooking(prisma, bookings.map((b) => b.id));
  return bookings.map((b) => {
    const invoiced = inv.get(b.id) ?? 0;
    const remaining = round2(Number(b.expectedCommission) - invoiced);
    const earned = !!b.triggerDate && b.triggerDate <= today;
    return { id: b.id, code: b.code, unit: b.unit.unitNumber, customer: b.lead.customer.name, leadCode: b.lead.code, bookingDate: b.bookingDate, saleValue: Number(b.saleValue), expected: Number(b.expectedCommission), invoiced, remaining, earned, triggerDate: b.triggerDate, rule: b.commissionRule, status: b.status };
  });
}

// ───────────────────────── Invoices ─────────────────────────

export async function createInvoice(input: InvoiceInput) {
  const actor = await requirePermission("commission", "create");
  const today = istToday();
  if (input.invoiceDate > today) throw new AppError("Invoice date cannot be in the future.", 400, { invoiceDate: "Future date." });
  const dupe = await prisma.commissionInvoice.findFirst({ where: { invoiceNumber: { equals: input.invoiceNumber, mode: "insensitive" } }, select: { code: true } });
  if (dupe) throw new AppError(`Invoice number ${input.invoiceNumber} is already used (${dupe.code}).`, 409, { invoiceNumber: "Already used." });
  const ids = input.lines.map((l) => l.bookingId);
  if (new Set(ids).size !== ids.length) throw new AppError("A booking appears twice on the invoice.");
  return prisma.$transaction(async (tx) => {
    const project = await tx.project.findUnique({ where: { id: input.projectId }, select: { id: true, name: true, developerId: true } });
    if (!project) throw new AppError("Project not found.", 400, { projectId: "Not found." });
    // Lock the bookings so two invoices cannot bill the same commission at once.
    await tx.$queryRaw`SELECT 1 FROM "Booking" WHERE "id" IN (${Prisma.join(ids)}) FOR UPDATE`;
    const bookings = await tx.booking.findMany({ where: { id: { in: ids } }, include: { commissionRule: { select: { paymentDueDays: true } } } });
    if (bookings.length !== ids.length) throw new AppError("One or more bookings were not found.");
    const inv = await invoicedByBooking(tx, ids);
    let latestTrigger: Date | null = null;
    let dueDays = 0;
    for (const l of input.lines) {
      const b = bookings.find((x) => x.id === l.bookingId)!;
      if (b.projectId !== project.id) throw new AppError(`${b.code} belongs to another project. An invoice covers one project.`);
      if (!SALE_STATUSES.includes(b.status) || b.expectedCommission == null) throw new AppError(`${b.code} is not a confirmed booking.`);
      if (!b.triggerDate || b.triggerDate > input.invoiceDate)
        throw new AppError(`Commission on ${b.code} is not yet due on ${fmtDate(input.invoiceDate, true)} (the agreed trigger ${b.triggerDate ? `happens on ${fmtDate(b.triggerDate, true)}` : "has not been recorded"}).`, 400, { lines: "Trigger not reached." });
      const remaining = round2(Number(b.expectedCommission) - (inv.get(b.id) ?? 0));
      if (l.amount > remaining + 0.001)
        throw new AppError(`${b.code}: ${fmtMoney(l.amount)} is more than the uninvoiced commission of ${fmtMoney(remaining)}.`, 400, { lines: "More than expected commission." });
      if (!latestTrigger || b.triggerDate > latestTrigger) latestTrigger = b.triggerDate;
      dueDays = Math.max(dueDays, b.commissionRule?.paymentDueDays ?? 0);
    }
    const amount = round2(input.lines.reduce((a, l) => a + l.amount, 0));
    const totalAmount = round2(amount + input.taxAmount);
    const dueDate = input.dueDate ?? new Date(input.invoiceDate.getTime() + (dueDays || 30) * 86400_000);
    const code = await nextCode(tx, "invoice");
    const invoice = await tx.commissionInvoice.create({
      data: {
        code, invoiceNumber: input.invoiceNumber, developerId: project.developerId, projectId: project.id, invoiceDate: input.invoiceDate, dueDate,
        amount, taxAmount: input.taxAmount, totalAmount, notes: input.notes, createdById: actor.id,
        lines: { create: input.lines.map((l) => ({ bookingId: l.bookingId, amount: l.amount })) },
      },
    });
    await audit(tx, actor, {
      action: "CREATE", entity: "CommissionInvoice", entityId: invoice.id,
      summary: `Issued invoice ${input.invoiceNumber} (${code}) to ${project.name}: commission ${fmtMoney(amount)}${input.taxAmount ? ` + tax ${fmtMoney(input.taxAmount)}` : ""}, due ${fmtDate(dueDate, true)}`,
      after: { ...input, amount, totalAmount, dueDate, bookings: bookings.map((b) => b.code) },
    });
    return invoice;
  });
}

async function lockInvoice(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "CommissionInvoice" WHERE "id" = ${id} FOR UPDATE`;
  const inv = await tx.commissionInvoice.findUnique({ where: { id } });
  if (!inv) throw new NotFoundError("Invoice");
  return inv;
}

const statusFor = (received: number, total: number): InvoiceStatus => (received <= 0 ? "ISSUED" : received >= total ? "PAID" : "PARTIALLY_PAID");

export async function updateInvoiceMeta(id: string, input: z.infer<typeof invoiceMetaSchema>) {
  const actor = await requirePermission("commission", "edit");
  return prisma.$transaction(async (tx) => {
    const inv = await lockInvoice(tx, id);
    if (inv.status === "CANCELLED") throw new AppError("A cancelled invoice cannot be changed.");
    if (input.dueDate < inv.invoiceDate) throw new AppError("Due date is before the invoice date.", 400, { dueDate: "Before invoice date." });
    await tx.commissionInvoice.update({ where: { id }, data: input });
    await audit(tx, actor, { action: "UPDATE", entity: "CommissionInvoice", entityId: id, summary: `Invoice ${inv.invoiceNumber}: due date ${fmtDate(input.dueDate, true)}`, before: { dueDate: inv.dueDate, notes: inv.notes }, after: input });
  });
}

export async function cancelInvoice(id: string, input: z.infer<typeof reasonSchema>) {
  const actor = await requirePermission("commission", "edit");
  return prisma.$transaction(async (tx) => {
    const inv = await lockInvoice(tx, id);
    if (inv.status === "CANCELLED") throw new AppError("This invoice is already cancelled.");
    if (Number(inv.amountReceived) > 0) throw new AppError("Money has been received against this invoice. Reverse the receipts first if they were recorded in error.", 409);
    await tx.commissionInvoice.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: input.reason, cancelledById: actor.id } });
    await audit(tx, actor, { action: "CANCEL", entity: "CommissionInvoice", entityId: id, summary: `Cancelled invoice ${inv.invoiceNumber}: ${input.reason}`, before: { status: inv.status }, after: { status: "CANCELLED", reason: input.reason } });
  });
}

export async function recordReceipt(invoiceId: string, input: z.infer<typeof receiptSchema>) {
  const actor = await requirePermission("commission", "create");
  if (input.receivedDate > istToday()) throw new AppError("The receipt date cannot be in the future.", 400, { receivedDate: "Future date." });
  return prisma.$transaction(async (tx) => {
    const inv = await lockInvoice(tx, invoiceId);
    if (inv.status === "CANCELLED") throw new AppError("This invoice is cancelled.");
    if (input.receivedDate < inv.invoiceDate) throw new AppError("The receipt date is before the invoice date.", 400, { receivedDate: "Before invoice date." });
    const outstanding = round2(Number(inv.totalAmount) - Number(inv.amountReceived));
    if (input.amount > outstanding + 0.001) throw new AppError(`Only ${fmtMoney(outstanding)} is outstanding on ${inv.invoiceNumber}.`, 400, { amount: "More than outstanding." });
    const received = round2(Number(inv.amountReceived) + input.amount);
    const code = await nextCode(tx, "receipt");
    const rc = await tx.commissionReceipt.create({ data: { code, invoiceId, receivedDate: input.receivedDate, amount: input.amount, mode: input.mode, reference: input.reference, notes: input.notes, createdById: actor.id } });
    const status = statusFor(received, Number(inv.totalAmount));
    await tx.commissionInvoice.update({ where: { id: invoiceId }, data: { amountReceived: received, status } });
    await audit(tx, actor, {
      action: "CREATE", entity: "CommissionReceipt", entityId: rc.id,
      summary: `Received ${fmtMoney(input.amount)} against ${inv.invoiceNumber} (${code}); invoice now ${INVOICE_STATUS_LABEL[status].toLowerCase()}`,
      after: { ...input, invoice: inv.invoiceNumber },
    });
    return rc;
  });
}

export async function reverseReceipt(id: string, input: z.infer<typeof reasonSchema>) {
  const actor = await requirePermission("commission", "approve");
  return prisma.$transaction(async (tx) => {
    const rc = await tx.commissionReceipt.findUnique({ where: { id } });
    if (!rc) throw new NotFoundError("Receipt");
    const inv = await lockInvoice(tx, rc.invoiceId);
    const fresh = await tx.commissionReceipt.findUniqueOrThrow({ where: { id } });
    if (fresh.reversedAt) throw new AppError("This receipt has already been reversed.");
    const received = round2(Number(inv.amountReceived) - Number(rc.amount));
    await tx.commissionReceipt.update({ where: { id }, data: { reversedAt: new Date(), reverseReason: input.reason, reversedById: actor.id } });
    await tx.commissionInvoice.update({ where: { id: inv.id }, data: { amountReceived: received, status: statusFor(received, Number(inv.totalAmount)) } });
    await audit(tx, actor, { action: "REVERSE", entity: "CommissionReceipt", entityId: id, summary: `Reversed receipt ${rc.code} (${fmtMoney(rc.amount)}) on ${inv.invoiceNumber}: ${input.reason}`, before: { amount: Number(rc.amount) }, after: { reversed: true, reason: input.reason } });
  });
}

// ───────────────────────── Queries ─────────────────────────

export const INVOICE_VIEWS = [["open", "Outstanding"], ["overdue", "Overdue"], ["PAID", "Paid"], ["CANCELLED", "Cancelled"], ["all", "All"]] as const;
export type InvoiceFilters = { view?: string; q?: string; project?: string; developer?: string; city?: string; range?: string; from?: string; to?: string };

export function invoiceWhere(f: InvoiceFilters, opts: { ignoreView?: boolean } = {}): Prisma.CommissionInvoiceWhereInput {
  const and: Prisma.CommissionInvoiceWhereInput[] = [];
  if (!opts.ignoreView) {
    const v = f.view ?? "open";
    if (v === "open") and.push({ status: { in: ["ISSUED", "PARTIALLY_PAID"] } });
    else if (v === "overdue") and.push({ status: { in: ["ISSUED", "PARTIALLY_PAID"] }, dueDate: { lt: istToday() } });
    else if (v !== "all") and.push({ status: v as InvoiceStatus });
  }
  if (f.project) and.push({ projectId: f.project });
  if (f.developer) and.push({ developerId: f.developer });
  if (f.city) and.push({ project: { city: { equals: f.city, mode: "insensitive" } } });
  const d = dateOnlyRange(f.range, f.from, f.to);
  if (d) and.push({ invoiceDate: d });
  if (f.q?.trim()) {
    const q = f.q.trim();
    and.push({ OR: [{ invoiceNumber: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }, { lines: { some: { booking: { code: { contains: q, mode: "insensitive" } } } } }] });
  }
  return and.length ? { AND: and } : {};
}

export async function listInvoices(f: InvoiceFilters & { skip: number; take: number }) {
  await requirePermission("commission", "view");
  const where = invoiceWhere(f);
  const base = invoiceWhere(f, { ignoreView: true });
  const today = istToday();
  const [rows, total, sums, counts] = await Promise.all([
    prisma.commissionInvoice.findMany({
      where, include: { project: { select: { id: true, name: true } }, developer: { select: { id: true, companyName: true } }, _count: { select: { lines: true } } },
      orderBy: [{ invoiceDate: "desc" }, { code: "desc" }], skip: f.skip, take: f.take,
    }),
    prisma.commissionInvoice.count({ where }),
    prisma.commissionInvoice.aggregate({ where, _sum: { amount: true, totalAmount: true, amountReceived: true } }),
    Promise.all(INVOICE_VIEWS.map(([k]) => prisma.commissionInvoice.count({ where: { AND: [base, invoiceWhere({ view: k })] } }))),
  ]);
  return {
    rows: rows.map((r) => ({ ...r, outstanding: r.status === "CANCELLED" ? 0 : round2(Number(r.totalAmount) - Number(r.amountReceived)), daysOverdue: daysBetween(r.dueDate, today) })),
    total,
    counts: Object.fromEntries(INVOICE_VIEWS.map(([k], i) => [k, counts[i]])),
    sums: { amount: Number(sums._sum.amount ?? 0), total: Number(sums._sum.totalAmount ?? 0), received: Number(sums._sum.amountReceived ?? 0) },
  };
}

export async function getInvoice(id: string) {
  await requirePermission("commission", "view");
  const inv = await prisma.commissionInvoice.findUnique({
    where: { id },
    include: {
      project: { select: { id: true, name: true, code: true } }, developer: { select: { id: true, companyName: true, gstNumber: true } },
      lines: { include: { booking: { include: { unit: { select: { unitNumber: true } }, lead: { select: { code: true, customer: { select: { name: true } } } }, commissionRule: { select: { code: true, version: true } } } } } },
      receipts: { include: { createdBy: { select: { name: true } }, reversedBy: { select: { name: true } }, documents: { where: { isArchived: false } } }, orderBy: { receivedDate: "asc" } },
      documents: { where: { isArchived: false }, include: { uploadedBy: { select: { name: true } } }, orderBy: { uploadedAt: "desc" } },
      createdBy: { select: { name: true } }, cancelledBy: { select: { name: true } },
    },
  });
  if (!inv) throw new NotFoundError("Invoice");
  return { ...inv, outstanding: inv.status === "CANCELLED" ? 0 : round2(Number(inv.totalAmount) - Number(inv.amountReceived)), daysOverdue: daysBetween(inv.dueDate, istToday()) };
}

export type ReceiptFilters = { q?: string; project?: string; developer?: string; mode?: string; range?: string; from?: string; to?: string; reversed?: string };
export function receiptWhere(f: ReceiptFilters): Prisma.CommissionReceiptWhereInput {
  const and: Prisma.CommissionReceiptWhereInput[] = [];
  if (f.reversed !== "1") and.push({ reversedAt: null });
  if (f.project) and.push({ invoice: { projectId: f.project } });
  if (f.developer) and.push({ invoice: { developerId: f.developer } });
  if (f.mode && PAYMENT_MODES.includes(f.mode as PaymentMode)) and.push({ mode: f.mode as PaymentMode });
  const d = dateOnlyRange(f.range, f.from, f.to);
  if (d) and.push({ receivedDate: d });
  if (f.q?.trim()) { const q = f.q.trim(); and.push({ OR: [{ code: { contains: q, mode: "insensitive" } }, { reference: { contains: q, mode: "insensitive" } }, { invoice: { invoiceNumber: { contains: q, mode: "insensitive" } } }] }); }
  return and.length ? { AND: and } : {};
}

export async function listReceipts(f: ReceiptFilters & { skip: number; take: number }) {
  await requirePermission("commission", "view");
  const where = receiptWhere(f);
  const [rows, total, sum] = await Promise.all([
    prisma.commissionReceipt.findMany({
      where, include: { invoice: { select: { id: true, invoiceNumber: true, project: { select: { name: true } }, developer: { select: { companyName: true } } } }, createdBy: { select: { name: true } } },
      orderBy: [{ receivedDate: "desc" }, { code: "desc" }], skip: f.skip, take: f.take,
    }),
    prisma.commissionReceipt.count({ where }),
    prisma.commissionReceipt.aggregate({ where: { AND: [where, { reversedAt: null }] }, _sum: { amount: true } }),
  ]);
  return { rows, total, sum: Number(sum._sum.amount ?? 0) };
}

// ───────────────────────── Summary & ageing ─────────────────────────

export type SummaryFilters = { project?: string; developer?: string; city?: string };
type Row = {
  projectId: string; project: string; developer: string; developerId: string; rule: string;
  bookings: number; saleValue: number; expected: number; earned: number; invoiced: number; toInvoice: number; invoiceTotal: number; received: number; outstanding: number;
  ageing: Record<AgeingKey, number>;
};
const emptyAgeing = () => Object.fromEntries(AGEING_BUCKETS.map((b) => [b.key, 0])) as Record<AgeingKey, number>;

/**
 * Project-wise commission position, as of today. Expected = all confirmed/registered bookings; earned = trigger reached;
 * invoiced = commission on live invoices (excl. tax); received = cash received (incl. tax); outstanding = invoice totals − received.
 */
export async function commissionSummary(f: SummaryFilters = {}) {
  await requirePermission("commission", "view");
  const today = istToday();
  const projWhere: Prisma.ProjectWhereInput = {};
  if (f.project) projWhere.id = f.project;
  if (f.developer) projWhere.developerId = f.developer;
  if (f.city) projWhere.city = { equals: f.city, mode: "insensitive" };
  const [bookings, invoices, rules] = await Promise.all([
    prisma.booking.findMany({ where: { status: { in: SALE_STATUSES }, project: projWhere }, select: { id: true, projectId: true, saleValue: true, expectedCommission: true, triggerDate: true } }),
    prisma.commissionInvoice.findMany({ where: { status: { not: "CANCELLED" }, project: projWhere }, select: { projectId: true, amount: true, totalAmount: true, amountReceived: true, dueDate: true } }),
    prisma.commissionRule.findMany({ where: { project: projWhere, effectiveFrom: { lte: today }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }] }, select: { projectId: true, commissionType: true, rate: true, fixedAmount: true, applicablePropertyType: true } }),
  ]);
  const projectIds = [...new Set([...bookings.map((b) => b.projectId), ...invoices.map((i) => i.projectId)])];
  const projects = await prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true, developer: { select: { id: true, companyName: true } } } });
  const rows = new Map<string, Row>();
  for (const p of projects) {
    const r = rules.filter((x) => x.projectId === p.id).map((x) => `${x.commissionType === "PERCENTAGE" ? `${Number(x.rate)}%` : fmtMoney(x.fixedAmount)}${x.applicablePropertyType ? ` (${x.applicablePropertyType.toLowerCase()})` : ""}`).join(", ");
    rows.set(p.id, { projectId: p.id, project: p.name, developer: p.developer.companyName, developerId: p.developer.id, rule: r || "No current rule", bookings: 0, saleValue: 0, expected: 0, earned: 0, invoiced: 0, toInvoice: 0, invoiceTotal: 0, received: 0, outstanding: 0, ageing: emptyAgeing() });
  }
  for (const b of bookings) {
    const r = rows.get(b.projectId)!;
    r.bookings++; r.saleValue += Number(b.saleValue); r.expected += Number(b.expectedCommission ?? 0);
    if (b.triggerDate && b.triggerDate <= today) r.earned += Number(b.expectedCommission ?? 0);
  }
  for (const i of invoices) {
    const r = rows.get(i.projectId)!;
    const out = Number(i.totalAmount) - Number(i.amountReceived);
    r.invoiced += Number(i.amount); r.invoiceTotal += Number(i.totalAmount); r.received += Number(i.amountReceived); r.outstanding += out;
    if (out > 0) r.ageing[ageingBucket(daysBetween(i.dueDate, today))] += out;
  }
  const list = [...rows.values()].map((r) => {
    const x = { ...r, toInvoice: Math.max(0, r.earned - r.invoiced) };
    for (const k of ["saleValue", "expected", "earned", "invoiced", "toInvoice", "invoiceTotal", "received", "outstanding"] as const) x[k] = round2(x[k]);
    return x;
  }).sort((a, b) => b.expected - a.expected || a.project.localeCompare(b.project));
  const totals = list.reduce(
    (t, r) => {
      for (const k of ["bookings", "saleValue", "expected", "earned", "invoiced", "toInvoice", "invoiceTotal", "received", "outstanding"] as const) t[k] = round2(t[k] + r[k]);
      for (const b of AGEING_BUCKETS) t.ageing[b.key] = round2(t.ageing[b.key] + r.ageing[b.key]);
      return t;
    },
    { bookings: 0, saleValue: 0, expected: 0, earned: 0, invoiced: 0, toInvoice: 0, invoiceTotal: 0, received: 0, outstanding: 0, ageing: emptyAgeing() },
  );
  // Developer-wise pending.
  const byDev = new Map<string, { id: string; name: string; outstanding: number; overdue: number; toInvoice: number }>();
  for (const r of list) {
    const d = byDev.get(r.developerId) ?? { id: r.developerId, name: r.developer, outstanding: 0, overdue: 0, toInvoice: 0 };
    d.outstanding = round2(d.outstanding + r.outstanding);
    d.overdue = round2(d.overdue + r.outstanding - r.ageing.notDue);
    d.toInvoice = round2(d.toInvoice + r.toInvoice);
    byDev.set(r.developerId, d);
  }
  return { rows: list, totals, developers: [...byDev.values()].filter((d) => d.outstanding + d.toInvoice > 0).sort((a, b) => b.outstanding - a.outstanding) };
}
