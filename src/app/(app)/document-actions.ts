"use server";
import { revalidatePath } from "next/cache";
import type { DocumentKind } from "@prisma/client";
import { archiveDocument, uploadDocument, type DocOwner } from "@/lib/services/documents";
import { toActionError, type ActionState } from "@/lib/errors";

const KINDS: DocumentKind[] = ["AGREEMENT", "BROCHURE", "IMAGE", "FLOOR_PLAN", "LAYOUT_PLAN", "PRICE_LIST", "APPROVAL", "VISIT_EVIDENCE", "BOOKING_PROOF", "INVOICE", "PAYMENT_PROOF", "EXPENSE_BILL", "OTHER"];
const OWNER_FIELD: Record<string, keyof DocOwner> = {
  developer: "developerId", project: "projectId", commission: "commissionRuleId", siteVisit: "siteVisitId",
  booking: "bookingId", invoice: "invoiceId", receipt: "receiptId", expense: "expenseId",
};

export async function uploadDocumentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ownerType = String(fd.get("ownerType"));
  const ownerId = String(fd.get("ownerId"));
  const kind = String(fd.get("kind")) as DocumentKind;
  const file = fd.get("file");
  if (!KINDS.includes(kind)) return { error: "Choose a document type." };
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file to upload." };
  const field = OWNER_FIELD[ownerType];
  if (!field || !ownerId) return { error: "Unknown record." };
  const owner: DocOwner = { [field]: ownerId };
  try {
    await uploadDocument(owner, kind, file);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(String(fd.get("path") ?? "/"));
  return { ok: true, message: "File uploaded." };
}

export async function archiveDocumentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await archiveDocument(String(fd.get("id")));
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(String(fd.get("path") ?? "/"));
  return { ok: true };
}
