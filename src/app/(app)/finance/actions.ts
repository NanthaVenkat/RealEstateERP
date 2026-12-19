"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { budgetSchema, categorySchema, createExpense, decideExpense, decisionSchema, expenseSchema, saveBudgets, saveCategory, updateExpense, withdrawExpense } from "@/lib/services/expenses";
import { uploadDocument } from "@/lib/services/documents";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

const refresh = (id?: string) => { if (id) revalidatePath(`/finance/expenses/${id}`); revalidatePath("/finance/expenses"); revalidatePath("/finance"); };

export async function createExpenseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = expenseSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let id: string;
  try {
    id = (await createExpense(parsed.data)).id;
    const f = fd.get("bill");
    if (f instanceof File && f.size > 0) await uploadDocument({ expenseId: id }, "EXPENSE_BILL", f);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/finance/expenses/${id}`);
}

export async function updateExpenseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = expenseSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await updateExpense(id, parsed.data); } catch (e) { return toActionError(e); }
  refresh(id);
  return { ok: true, message: "Expense updated." };
}

export async function decideExpenseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = decisionSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await decideExpense(id, parsed.data); } catch (e) { return toActionError(e); }
  refresh(id);
  return { ok: true };
}

export async function withdrawExpenseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const reason = String(fd.get("reason") ?? "").trim();
  try { await withdrawExpense(id, reason || null); } catch (e) { return toActionError(e); }
  refresh(id);
  return { ok: true };
}

export async function saveBudgetsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = budgetSchema.safeParse(formToObject(fd, ["categoryId", "amount"]));
  if (!parsed.success) return zodErrors(parsed.error);
  let n: number;
  try { n = await saveBudgets(parsed.data); } catch (e) { return toActionError(e); }
  revalidatePath("/finance/budgets");
  revalidatePath("/finance");
  return { ok: true, message: n ? `Saved ${n} budget change${n === 1 ? "" : "s"}.` : "No changes to save." };
}

export async function saveCategoryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id") ?? "") || null;
  const parsed = categorySchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await saveCategory(id, parsed.data); } catch (e) { return toActionError(e); }
  revalidatePath("/finance/categories");
  return { ok: true, message: id ? "Category updated." : "Category added." };
}
