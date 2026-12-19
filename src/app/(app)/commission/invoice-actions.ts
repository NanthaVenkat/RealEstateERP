"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cancelInvoice, createInvoice, invoiceMetaSchema, invoiceSchema, reasonSchema, recordReceipt, receiptSchema, reverseReceipt, updateInvoiceMeta } from "@/lib/services/receivables";
import { uploadDocument } from "@/lib/services/documents";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

const refresh = (id: string) => { revalidatePath(`/commission/invoices/${id}`); revalidatePath("/commission/invoices"); revalidatePath("/commission/receivables"); };
const file = (fd: FormData, k: string) => { const f = fd.get(k); return f instanceof File && f.size > 0 ? f : null; };

export async function createInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = invoiceSchema.safeParse(formToObject(fd, ["lineBooking", "lineAmount"]));
  if (!parsed.success) return zodErrors(parsed.error);
  let id: string;
  try {
    id = (await createInvoice(parsed.data)).id;
    const f = file(fd, "copy");
    if (f) await uploadDocument({ invoiceId: id }, "INVOICE", f);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/commission/invoices/${id}`);
}

export async function updateInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = invoiceMetaSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await updateInvoiceMeta(id, parsed.data); } catch (e) { return toActionError(e); }
  refresh(id);
  return { ok: true, message: "Invoice updated." };
}

export async function cancelInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = reasonSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await cancelInvoice(id, parsed.data); } catch (e) { return toActionError(e); }
  refresh(id);
  return { ok: true };
}

export async function recordReceiptAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("invoiceId"));
  const parsed = receiptSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    const r = await recordReceipt(id, parsed.data);
    const f = file(fd, "proof");
    if (f) await uploadDocument({ receiptId: r.id }, "PAYMENT_PROOF", f);
  } catch (e) {
    return toActionError(e);
  }
  refresh(id);
  revalidatePath("/commission/receipts");
  return { ok: true, message: "Receipt recorded." };
}

export async function reverseReceiptAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const invoiceId = String(fd.get("invoiceId"));
  const parsed = reasonSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await reverseReceipt(String(fd.get("id")), parsed.data); } catch (e) { return toActionError(e); }
  refresh(invoiceId);
  revalidatePath("/commission/receipts");
  return { ok: true };
}
