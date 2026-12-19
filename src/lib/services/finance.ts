import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { istToday, round2 } from "../format";
import { SALE_STATUSES } from "../finance-vocab";
import { effectiveSpend } from "./campaigns";
import { monthKey, monthLabel, monthStart, nextMonth } from "./expenses";
import { bookingWhere, type BookingFilters } from "./bookings";

const IST_OFFSET = 5.5 * 3600_000;
/** Date-only (UTC midnight) → the IST instant that day starts, for spend periods. */
const istInstant = (d: Date) => new Date(d.getTime() - IST_OFFSET);

export type FinanceDims = { developer?: string; project?: string; city?: string };

function projectFilter(f: FinanceDims): Prisma.ProjectWhereInput | undefined {
  const p: Prisma.ProjectWhereInput = {};
  if (f.project) p.id = f.project;
  if (f.developer) p.developerId = f.developer;
  if (f.city) p.city = { equals: f.city, mode: "insensitive" };
  return Object.keys(p).length ? p : undefined;
}

/** Campaigns whose spend counts for the dimension filter (all campaigns when unfiltered). */
async function campaignIds(f: FinanceDims) {
  const p = projectFilter(f);
  if (!p) return null;
  const rows = await prisma.campaign.findMany({ where: { projects: { some: { project: p } } }, select: { id: true } });
  return rows.map((r) => r.id);
}

export type MonthRow = {
  month: string; label: string; bookings: number; saleValue: number; expected: number; invoiced: number; received: number;
  adSpend: number; opex: number; net: number; outstandingEnd: number;
};

/**
 * Monthly financial report (cash basis, pending BBIT Finance's revenue-recognition decision):
 * net income = commission received − advertising spend − approved operating expenses.
 * Booking value, expected, invoiced and received commission are separate metrics and are never added together.
 */
export async function monthlyFinancials(fromYm: string | undefined, toYm: string | undefined, f: FinanceDims = {}) {
  await requirePermission("finance", "view");
  const today = istToday();
  const end = monthStart(toYm, today);
  let start = monthStart(fromYm, new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1)));
  if (start > end) start = end;
  const months: Date[] = [];
  for (let m = start; m <= end && months.length < 36; m = nextMonth(m)) months.push(m);
  const until = nextMonth(months[months.length - 1]);
  const p = projectFilter(f);
  const [bookings, invoices, receipts, expenses, cids] = await Promise.all([
    prisma.booking.findMany({ where: { status: { in: SALE_STATUSES }, bookingDate: { gte: start, lt: until }, ...(p ? { project: p } : {}) }, select: { bookingDate: true, saleValue: true, expectedCommission: true } }),
    prisma.commissionInvoice.findMany({ where: { invoiceDate: { lt: until }, ...(p ? { project: p } : {}) }, select: { id: true, invoiceDate: true, amount: true, totalAmount: true, status: true, cancelledAt: true } }),
    prisma.commissionReceipt.findMany({ where: { receivedDate: { lt: until }, ...(p ? { invoice: { project: p } } : {}) }, select: { receivedDate: true, amount: true, reversedAt: true } }),
    prisma.expense.findMany({ where: { status: "APPROVED", expenseDate: { gte: start, lt: until }, ...(f.project ? { projectId: f.project } : f.developer || f.city ? { project: p } : {}) }, select: { expenseDate: true, amount: true } }),
    campaignIds(f),
  ]);
  const spend = await Promise.all(months.map((m) => effectiveSpend(cids, { from: istInstant(m), to: istInstant(nextMonth(m)) })));
  const rows: MonthRow[] = months.map((m, i) => {
    const n = nextMonth(m);
    const inMonth = (d: Date) => d >= m && d < n;
    const sale = bookings.filter((b) => inMonth(b.bookingDate));
    const monthEndInstant = istInstant(n);
    // Outstanding at month end: invoices issued by then and not cancelled by then, less receipts by then and not reversed by then.
    const issued = invoices.filter((x) => x.invoiceDate < n && (x.status !== "CANCELLED" || (x.cancelledAt && x.cancelledAt >= monthEndInstant)));
    const paid = receipts.filter((r) => r.receivedDate < n && (!r.reversedAt || r.reversedAt >= monthEndInstant));
    const received = round2(receipts.filter((r) => inMonth(r.receivedDate) && !r.reversedAt).reduce((a, r) => a + Number(r.amount), 0));
    const adSpend = round2([...spend[i].values()].reduce((a, b) => a + b, 0));
    const opex = round2(expenses.filter((e) => inMonth(e.expenseDate)).reduce((a, e) => a + Number(e.amount), 0));
    return {
      month: monthKey(m), label: monthLabel(m),
      bookings: sale.length,
      saleValue: round2(sale.reduce((a, b) => a + Number(b.saleValue), 0)),
      expected: round2(sale.reduce((a, b) => a + Number(b.expectedCommission ?? 0), 0)),
      invoiced: round2(invoices.filter((x) => inMonth(x.invoiceDate) && x.status !== "CANCELLED").reduce((a, x) => a + Number(x.amount), 0)),
      received, adSpend, opex, net: round2(received - adSpend - opex),
      outstandingEnd: round2(issued.reduce((a, x) => a + Number(x.totalAmount), 0) - paid.reduce((a, r) => a + Number(r.amount), 0)),
    };
  });
  const totals = rows.reduce(
    (t, r) => ({ bookings: t.bookings + r.bookings, saleValue: round2(t.saleValue + r.saleValue), expected: round2(t.expected + r.expected), invoiced: round2(t.invoiced + r.invoiced), received: round2(t.received + r.received), adSpend: round2(t.adSpend + r.adSpend), opex: round2(t.opex + r.opex), net: round2(t.net + r.net) }),
    { bookings: 0, saleValue: 0, expected: 0, invoiced: 0, received: 0, adSpend: 0, opex: 0, net: 0 },
  );
  return { rows, totals, from: monthKey(start), to: monthKey(months[months.length - 1]) };
}

/** Category budgets vs approved spend for a month, plus what is still awaiting approval. */
export async function budgetVsActual(ym: string | undefined) {
  await requirePermission("finance", "view");
  const m = monthStart(ym);
  const n = nextMonth(m);
  const [cats, budgets, actual, pending] = await Promise.all([
    prisma.expenseCategory.findMany({ orderBy: { name: "asc" } }),
    prisma.expenseBudget.findMany({ where: { month: m } }),
    prisma.expense.groupBy({ by: ["categoryId"], where: { status: "APPROVED", expenseDate: { gte: m, lt: n } }, _sum: { amount: true } }),
    prisma.expense.groupBy({ by: ["categoryId"], where: { status: "SUBMITTED", expenseDate: { gte: m, lt: n } }, _sum: { amount: true } }),
  ]);
  const rows = cats
    .map((c) => {
      const budget = budgets.find((b) => b.categoryId === c.id);
      const a = Number(actual.find((x) => x.categoryId === c.id)?._sum.amount ?? 0);
      const pend = Number(pending.find((x) => x.categoryId === c.id)?._sum.amount ?? 0);
      const b = budget ? Number(budget.amount) : null;
      return { id: c.id, name: c.name, isActive: c.isActive, budget: b, actual: round2(a), pending: round2(pend), variance: b == null ? null : round2(b - a), used: b ? a / b : null };
    })
    .filter((r) => r.isActive || r.budget != null || r.actual > 0 || r.pending > 0);
  const totals = { budget: round2(rows.reduce((t, r) => t + (r.budget ?? 0), 0)), actual: round2(rows.reduce((t, r) => t + r.actual, 0)), pending: round2(rows.reduce((t, r) => t + r.pending, 0)) };
  return { month: monthKey(m), label: monthLabel(m), rows, totals: { ...totals, variance: round2(totals.budget - totals.actual) } };
}

/** Advertising budget vs actual per campaign (lifetime): approved budget, allocation, spend and balance. */
export async function advertisingBudgets(f: FinanceDims = {}) {
  await requirePermission("finance", "view");
  const p = projectFilter(f);
  const campaigns = await prisma.campaign.findMany({
    where: { isArchived: false, status: { not: "DRAFT" }, ...(p ? { projects: { some: { project: p } } } : {}) },
    select: { id: true, code: true, name: true, status: true, approvedBudget: true, allocatedBudget: true, startDate: true, endDate: true },
    orderBy: { startDate: "desc" },
  });
  const spend = await effectiveSpend(campaigns.map((c) => c.id));
  const rows = campaigns.map((c) => {
    const budget = c.allocatedBudget ?? c.approvedBudget;
    const s = round2(spend.get(c.id) ?? 0);
    return { ...c, approved: c.approvedBudget ? Number(c.approvedBudget) : null, allocated: c.allocatedBudget ? Number(c.allocatedBudget) : null, spend: s, balance: budget == null ? null : round2(Number(budget) - s), over: budget != null && s > Number(budget) };
  });
  return {
    rows,
    totals: { approved: round2(rows.reduce((t, r) => t + (r.approved ?? 0), 0)), spend: round2(rows.reduce((t, r) => t + r.spend, 0)), balance: round2(rows.reduce((t, r) => t + (r.balance ?? 0), 0)) },
  };
}

/** Sales figures for the dashboard and sales report: only confirmed / registered bookings count. */
export async function salesKpis(f: BookingFilters) {
  const where = bookingWhere({ ...f, view: "active" });
  const [agg, byProject, cancelled, initiated] = await Promise.all([
    prisma.booking.aggregate({ where, _count: { _all: true }, _sum: { saleValue: true, expectedCommission: true } }),
    prisma.booking.groupBy({ by: ["projectId"], where, _count: { _all: true }, _sum: { saleValue: true } }),
    prisma.booking.count({ where: bookingWhere({ ...f, view: "CANCELLED" }) }),
    prisma.booking.count({ where: bookingWhere({ ...f, view: "INITIATED" }) }),
  ]);
  const projects = await prisma.project.findMany({ where: { id: { in: byProject.map((r) => r.projectId) } }, select: { id: true, name: true, developer: { select: { id: true, companyName: true } } } });
  const perProject = byProject
    .map((r) => { const pr = projects.find((x) => x.id === r.projectId)!; return { id: r.projectId, name: pr.name, developerId: pr.developer.id, developer: pr.developer.companyName, count: r._count._all, value: Number(r._sum.saleValue ?? 0) }; })
    .sort((a, b) => b.value - a.value);
  const devMap = new Map<string, { id: string; name: string; count: number; value: number }>();
  for (const r of perProject) {
    const d = devMap.get(r.developerId) ?? { id: r.developerId, name: r.developer, count: 0, value: 0 };
    d.count += r.count; d.value += r.value; devMap.set(r.developerId, d);
  }
  return {
    confirmed: agg._count._all, saleValue: Number(agg._sum.saleValue ?? 0), expected: Number(agg._sum.expectedCommission ?? 0), cancelled, initiated,
    perProject, perDeveloper: [...devMap.values()].sort((a, b) => b.value - a.value),
  };
}

/** Finance figures for the dashboard period. Outstanding and ageing are as of today. */
export async function financeKpis(range: { from: Date | null; to: Date | null }, f: FinanceDims, outstanding: { outstanding: number; overdue: number; toInvoice: number }) {
  const p = projectFilter(f);
  const d = range.from || range.to ? { ...(range.from ? { gte: istToday(range.from) } : {}), ...(range.to ? { lt: istToday(range.to) } : {}) } : undefined;
  const [expected, invoiced, received, opex, cids] = await Promise.all([
    prisma.booking.aggregate({ where: { status: { in: SALE_STATUSES }, ...(d ? { bookingDate: d } : {}), ...(p ? { project: p } : {}) }, _sum: { expectedCommission: true } }),
    prisma.commissionInvoice.aggregate({ where: { status: { not: "CANCELLED" }, ...(d ? { invoiceDate: d } : {}), ...(p ? { project: p } : {}) }, _sum: { amount: true } }),
    prisma.commissionReceipt.aggregate({ where: { reversedAt: null, ...(d ? { receivedDate: d } : {}), ...(p ? { invoice: { project: p } } : {}) }, _sum: { amount: true } }),
    prisma.expense.aggregate({ where: { status: "APPROVED", ...(d ? { expenseDate: d } : {}), ...(f.project ? { projectId: f.project } : f.developer || f.city ? { project: p } : {}) }, _sum: { amount: true } }),
    campaignIds(f),
  ]);
  const spend = await effectiveSpend(cids, range);
  const adSpend = round2([...spend.values()].reduce((a, b) => a + b, 0));
  const rec = Number(received._sum.amount ?? 0);
  const ox = Number(opex._sum.amount ?? 0);
  return {
    expected: Number(expected._sum.expectedCommission ?? 0), invoiced: Number(invoiced._sum.amount ?? 0), received: rec,
    ...outstanding, adSpend, opex: ox, net: round2(rec - adSpend - ox),
  };
}
