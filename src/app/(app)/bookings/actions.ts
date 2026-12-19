"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  bookingSchema, cancelBooking, cancelSchema, commissionPreview, confirmBooking, createBooking, registerBooking, registerSchema,
  setTriggerDate, triggerSchema, updateBooking,
} from "@/lib/services/bookings";
import { uploadDocument } from "@/lib/services/documents";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";
import { ZodError } from "zod";

const refresh = (id: string) => { revalidatePath(`/bookings/${id}`); revalidatePath("/bookings"); };

export async function createBookingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = bookingSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let id: string;
  try {
    id = (await createBooking(parsed.data)).id;
    const f = fd.get("proof");
    if (f instanceof File && f.size > 0) await uploadDocument({ bookingId: id }, "BOOKING_PROOF", f);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/bookings/${id}`);
}

export async function updateBookingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  try {
    await updateBooking(id, formToObject(fd));
  } catch (e) {
    if (e instanceof ZodError) return zodErrors(e);
    return toActionError(e);
  }
  refresh(id);
  return { ok: true, message: "Booking updated." };
}

export async function confirmBookingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  try { await confirmBooking(id); } catch (e) { return toActionError(e); }
  refresh(id);
  return { ok: true };
}

export async function registerBookingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = registerSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await registerBooking(id, parsed.data); } catch (e) { return toActionError(e); }
  refresh(id);
  return { ok: true };
}

export async function triggerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = triggerSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await setTriggerDate(id, parsed.data); } catch (e) { return toActionError(e); }
  refresh(id);
  return { ok: true };
}

export async function cancelBookingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = cancelSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await cancelBooking(id, parsed.data); } catch (e) { return toActionError(e); }
  refresh(id);
  return { ok: true };
}

/** Commission preview for the booking form (read-only). */
export async function previewCommissionAction(unitId: string, bookingDate: string, saleValue: string) {
  const d = new Date(bookingDate);
  if (!unitId || Number.isNaN(d.getTime())) return { state: "incomplete" as const };
  const v = Number(saleValue.replace(/[,₹\s]/g, ""));
  try {
    const p = await commissionPreview(unitId, d, Number.isFinite(v) && v > 0 ? v : null);
    return p ? { state: "ok" as const, ...p } : { state: "none" as const };
  } catch {
    return { state: "incomplete" as const };
  }
}
