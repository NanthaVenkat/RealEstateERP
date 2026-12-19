import "server-only";
import { z } from "zod";
import type { ExpenseStatus, PaymentMode, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit, diff } from "../audit";
import { nextCode } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { fmtDate, fmtMoney, istToday, round2 } from "../format";
import { optId, optStr, reqDate } from "../validation/common";
import { EXPENSE_STATUSES, PAYMENT_MODES } from "../finance-vocab";
import { dateOnlyRange } from "./bookings";

// ───────────────────────── Categories & budgets ─────────────────────────

export const categorySchema = z.object({
  name: z.string({ error: "Enter a category name." }).trim().min(2, "Enter a category name.").max(80),
  description: optStr(300),
  isActive: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
});

export async function listCategories(includeInactive = true) {
  await requirePermission("finance", "view");
  return prisma.expenseCategory.findMany({ where: includeInactive ? {} : { isActive: true }, orderBy: [{ isActive: "desc" }, { name: "asc" }], include: { _count: { select: { expenses: true } } } });
}

export async function saveCategory(id: string | null, input: z.infer<typeof categorySchema>) {
  const actor = await requirePermission("finance", id ? "edit" : "create");
  const dupe = await prisma.expenseCategory.findFirst({ where: { name: { equals: input.name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) } });
  if (dupe) throw new AppError(`A category named "${dupe.name}" already exists.`, 409, { name: "Already exists." });
  return prisma.$transaction(async (tx) => {
    if (!id) {
      const c = await tx.expenseCategory.create({ data: input });
      await audit(tx, actor, { action: "CREATE", entity: "ExpenseCategory", entityId: c.id, summary: `Added expense category "${c.name}"`, after: input });
      return c;
    }
    const before = await tx.expenseCategory.findUnique({ where: { id } });
    if (!before) throw new NotFoundError("Category");
    const changes = diff(before as unknown as Record<string, unknown>, input);
    const c = await tx.expenseCategory.update({ where: { id }, data: input });
    if (changes) await audit(tx, actor, { action: "UPDATE", entity: "ExpenseCategory", entityId: id, summary: `Updated expense category "${c.name}"`, ...changes });
    return c;
  });
}

/** "2026-12" → first day of that month (date-only). */
export function monthStart(ym: string | undefined, fallback = istToday()) {
  const m = ym?.match(/^(\d{4})-(\d{2})$/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return new Date(Date.UTC(+m[1], +m[2] - 1, 1));
  return new Date(Date.UTC(fallback.getUTCFullYear(), fallback.getUTCMonth(), 1));
}
export const nextMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
export const monthKey = (d: Date) => d.toISOString().slice(0, 7);
export const monthLabel = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", month: "short", year: "numeric" }).format(d);

export const budgetSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, "Choose a month."),
  categoryId: z.array(z.string()).default([]),
  amount: z.array(z.string()).default([]),
});

/** Set the month's budgets in one save; blank leaves a category without a budget. */
export async function saveBudgets(input: z.infer<typeof budgetSchema>) {
  const actor = await requirePermission("finance", "edit");
  const month = monthStart(input.month);
  const entries: { categoryId: string; amount: number | null }[] = [];
  input.categoryId.forEach((categoryId, i) => {
    const raw = (input.amount[i] ?? "").replace(/[,₹\s]/g, "");
    if (raw === "") return entries.push({ categoryId, amount: null });
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) throw new AppError("Budgets must be zero or more.", 400, { amount: "Invalid amount." });
    entries.push({ categoryId, amount: round2(n) });
  });
  return prisma.$transaction(async (tx) => {
    const existing = await tx.expenseBudget.findMany({ where: { month } });
    const changes: string[] = [];
    for (const e of entries) {
      const cur = existing.find((x) => x.categoryId === e.categoryId);
      if (e.amount == null) {
        if (cur && Number(cur.amount) !== 0) {
          await tx.expenseBudget.update({ where: { id: cur.id }, data: { amount: 0, updatedById: actor.id } });
          changes.push(`${e.categoryId}: ${Number(cur.amount)} → 0`);
        }
        continue;
      }
      if (cur && Number(cur.amount) === e.amount) continue;
      await tx.expenseBudget.upsert({ where: { categoryId_month: { categoryId: e.categoryId, month } }, create: { categoryId: e.categoryId, month, amount: e.amount, updatedById: actor.id }, update: { amount: e.amount, updatedById: actor.id } });
      changes.push(`${e.categoryId}: ${cur ? Number(cur.amount) : "—"} → ${e.amount}`);
    }
    if (changes.length) await audit(tx, actor, { action: "UPDATE", entity: "ExpenseBudget", summary: `Set ${changes.length} expense budget(s) for ${monthLabel(month)}`, after: { month: monthKey(month), changes } });
    return changes.length;
  });
}

// ───────────────────────── Expenses ─────────────────────────

export const expenseSchema = z.object({
  expenseDate: reqDate("Expense date"),
  categoryId: z.string({ error: "Choose a category." }).min(1, "Choose a category."),
  amount: z.preprocess((v) => (v === "" || v == null ? undefined : typeof v === "string" ? v.replace(/[,₹\s]/g, "") : v), z.coerce.number({ error: "Enter the amount." }).positive("Amount must be greater than 0.").max(1e10)),
  payee: z.string({ error: "Enter the vendor / payee." }).trim().min(2, "Enter the vendor / payee.").max(150),
  description: z.string({ error: "Describe the expense." }).trim().min(3, "Describe the expense.").max(1000),
  paymentMode: z.preprocess((v) => (v === "" ? null : v), z.enum(PAYMENT_MODES as [PaymentMode, ...PaymentMode[]]).nullable()),
  reference: optStr(120),
  projectId: optId,
  campaignId: optId,
}).transform((d) => ({ ...d, amount: round2(d.amount) }));
export type ExpenseInput = z.infer<typeof expenseSchema>;

export const decisionSchema = z.object({ decision: z.enum(["APPROVED", "REJECTED"]), note: optStr(1000) });

async function checkRefs(input: ExpenseInput, currentCategoryId?: string) {
  if (input.expenseDate > istToday()) throw new AppError("The expense date cannot be in the future.", 400, { expenseDate: "Future date." });
  const cat = await prisma.expenseCategory.findUnique({ where: { id: input.categoryId } });
  if (!cat) throw new AppError("Category not found.", 400, { categoryId: "Not found." });
  if (!cat.isActive && cat.id !== currentCategoryId) throw new AppError(`"${cat.name}" is inactive.`, 400, { categoryId: "Inactive category." });
  if (input.projectId && !(await prisma.project.findUnique({ where: { id: input.projectId }, select: { id: true } }))) throw new AppError("Project not found.", 400, { projectId: "Not found." });
  if (input.campaignId && !(await prisma.campaign.findUnique({ where: { id: input.campaignId }, select: { id: true } }))) throw new AppError("Campaign not found.", 400, { campaignId: "Not found." });
  return cat;
}

export async function createExpense(input: ExpenseInput) {
  const actor = await requirePermission("finance", "create");
  const cat = await checkRefs(input);
  return prisma.$transaction(async (tx) => {
    const code = await nextCode(tx, "expense");
    const e = await tx.expense.create({ data: { ...input, code, submittedById: actor.id } });
    await audit(tx, actor, { action: "CREATE", entity: "Expense", entityId: e.id, summary: `Submitted expense ${code}: ${cat.name}, ${fmtMoney(input.amount)} to ${input.payee} (${fmtDate(input.expenseDate, true)})`, after: input });
    return e;
  });
}

export async function updateExpense(id: string, input: ExpenseInput) {
  const actor = await requirePermission("finance", "edit");
  const before = await prisma.expense.findUnique({ where: { id } });
  if (!before) throw new NotFoundError("Expense");
  if (before.status !== "SUBMITTED") throw new AppError("Only an expense awaiting approval can be edited.");
  await checkRefs(input, before.categoryId);
  return prisma.$transaction(async (tx) => {
    const res = await tx.expense.updateMany({ where: { id, status: "SUBMITTED" }, data: input });
    if (res.count !== 1) throw new AppError("The expense was decided by someone else. Reload and try again.", 409);
    const changes = diff(before as unknown as Record<string, unknown>, input);
    if (changes) await audit(tx, actor, { action: "UPDATE", entity: "Expense", entityId: id, summary: `Updated expense ${before.code}`, ...changes });
  });
}

/** Approve or reject. The person who submitted an expense cannot decide it. */
export async function decideExpense(id: string, input: z.infer<typeof decisionSchema>) {
  const actor = await requirePermission("finance", "approve");
  const e = await prisma.expense.findUnique({ where: { id } });
  if (!e) throw new NotFoundError("Expense");
  if (e.status !== "SUBMITTED") throw new AppError("This expense has already been decided or withdrawn.");
  if (e.submittedById === actor.id) throw new AppError("You submitted this expense, so someone else must approve or reject it.", 403);
  if (input.decision === "REJECTED" && !input.note) throw new AppError("Give the reason for rejecting.", 400, { note: "Reason required." });
  return prisma.$transaction(async (tx) => {
    const res = await tx.expense.updateMany({ where: { id, status: "SUBMITTED" }, data: { status: input.decision, decidedAt: new Date(), decidedById: actor.id, decisionNote: input.note } });
    if (res.count !== 1) throw new AppError("The expense was changed by someone else. Reload and try again.", 409);
    await audit(tx, actor, { action: input.decision === "APPROVED" ? "APPROVE" : "REJECT", entity: "Expense", entityId: id, summary: `${input.decision === "APPROVED" ? "Approved" : "Rejected"} expense ${e.code} (${fmtMoney(e.amount)})${input.note ? `: ${input.note}` : ""}`, before: { status: "SUBMITTED" }, after: input });
  });
}

export async function withdrawExpense(id: string, reason: string | null) {
  const actor = await requirePermission("finance", "edit");
  const e = await prisma.expense.findUnique({ where: { id } });
  if (!e) throw new NotFoundError("Expense");
  return prisma.$transaction(async (tx) => {
    const res = await tx.expense.updateMany({ where: { id, status: "SUBMITTED" }, data: { status: "WITHDRAWN", decisionNote: reason } });
    if (res.count !== 1) throw new AppError("Only an expense awaiting approval can be withdrawn.");
    await audit(tx, actor, { action: "WITHDRAW", entity: "Expense", entityId: id, summary: `Withdrew expense ${e.code}${reason ? `: ${reason}` : ""}`, before: { status: "SUBMITTED" }, after: { status: "WITHDRAWN", reason } });
  });
}

export type ExpenseFilters = { status?: string; category?: string; project?: string; campaign?: string; q?: string; range?: string; from?: string; to?: string; submitter?: string };

export function expenseWhere(f: ExpenseFilters, opts: { ignoreStatus?: boolean } = {}): Prisma.ExpenseWhereInput {
  const and: Prisma.ExpenseWhereInput[] = [];
  if (!opts.ignoreStatus && f.status && f.status !== "all" && EXPENSE_STATUSES.includes(f.status as ExpenseStatus)) and.push({ status: f.status as ExpenseStatus });
  if (f.category) and.push({ categoryId: f.category });
  if (f.project) and.push({ projectId: f.project });
  if (f.campaign) and.push({ campaignId: f.campaign });
  if (f.submitter) and.push({ submittedById: f.submitter });
  const d = dateOnlyRange(f.range, f.from, f.to);
  if (d) and.push({ expenseDate: d });
  if (f.q?.trim()) { const q = f.q.trim(); and.push({ OR: [{ code: { contains: q, mode: "insensitive" } }, { payee: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }, { reference: { contains: q, mode: "insensitive" } }] }); }
  return and.length ? { AND: and } : {};
}

export async function listExpenses(f: ExpenseFilters & { skip: number; take: number }) {
  await requirePermission("finance", "view");
  const where = expenseWhere(f);
  const base = expenseWhere(f, { ignoreStatus: true });
  const [rows, total, byStatus, approvedSum] = await Promise.all([
    prisma.expense.findMany({
      where, include: { category: { select: { name: true } }, project: { select: { id: true, name: true } }, campaign: { select: { id: true, name: true } }, submittedBy: { select: { name: true } }, decidedBy: { select: { name: true } } },
      orderBy: [{ expenseDate: "desc" }, { code: "desc" }], skip: f.skip, take: f.take,
    }),
    prisma.expense.count({ where }),
    prisma.expense.groupBy({ by: ["status"], where: base, _count: { _all: true }, _sum: { amount: true } }),
    prisma.expense.aggregate({ where: { AND: [where, { status: "APPROVED" }] }, _sum: { amount: true } }),
  ]);
  const counts: Record<string, number> = Object.fromEntries(EXPENSE_STATUSES.map((s) => [s, byStatus.find((x) => x.status === s)?._count._all ?? 0]));
  counts.all = Object.values(counts).reduce((a, b) => a + b, 0);
  const pendingAmount = Number(byStatus.find((x) => x.status === "SUBMITTED")?._sum.amount ?? 0);
  return { rows, total, counts, approvedTotal: Number(approvedSum._sum.amount ?? 0), pendingAmount };
}

export async function getExpense(id: string) {
  await requirePermission("finance", "view");
  const e = await prisma.expense.findUnique({
    where: { id },
    include: {
      category: true, project: { select: { id: true, name: true } }, campaign: { select: { id: true, name: true, code: true } },
      submittedBy: { select: { id: true, name: true } }, decidedBy: { select: { name: true } },
      documents: { where: { isArchived: false }, include: { uploadedBy: { select: { name: true } } }, orderBy: { uploadedAt: "desc" } },
    },
  });
  if (!e) throw new NotFoundError("Expense");
  const history = await prisma.auditLog.findMany({ where: { entity: "Expense", entityId: id }, include: { actor: { select: { name: true } } }, orderBy: { at: "asc" } });
  return { ...e, history };
}
