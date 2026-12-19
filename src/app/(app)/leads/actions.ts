"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { LeadStatus } from "@prisma/client";
import {
  activitySchema, addActivity, assignLeads, captureLead, changeLeadStatus, customerSchema, leadCaptureSchema, leadEditSchema, lookupMobile,
  resolveDuplicate, updateCustomer, updateLead,
} from "@/lib/services/leads";
import { cancelImport, commitLeadImport, previewLeadImport } from "@/lib/services/lead-import";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

export async function captureLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = leadCaptureSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let id: string;
  try {
    id = (await captureLead(parsed.data)).lead.id;
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/leads/${id}`);
}

export async function updateLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = leadEditSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    await updateLead(id, parsed.data);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/leads/${id}`);
}

export type MobileMatch = Awaited<ReturnType<typeof lookupMobile>>;
/** Live duplicate check from the capture form. */
export async function lookupMobileAction(mobile: string): Promise<MobileMatch> {
  try {
    return await lookupMobile(mobile);
  } catch {
    return null;
  }
}

export async function addActivityAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("leadId"));
  const parsed = activitySchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    await addActivity(id, parsed.data);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/leads/${id}`);
  return { ok: true, message: "Activity saved to the timeline." };
}

export async function changeStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("leadId"));
  try {
    const changed = await changeLeadStatus(id, String(fd.get("status")) as LeadStatus, String(fd.get("reason") ?? "") || null);
    revalidatePath(`/leads/${id}`);
    return { ok: true, message: changed ? "Status updated." : "The lead already has that status." };
  } catch (e) {
    return toActionError(e);
  }
}

export async function assignLeadsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ids = fd.getAll("ids").map(String).filter(Boolean);
  const to = String(fd.get("toUserId") ?? "");
  try {
    const n = await assignLeads(ids, to === "" || to === "none" ? null : to, String(fd.get("note") ?? "") || null);
    revalidatePath("/leads");
    if (ids.length === 1) revalidatePath(`/leads/${ids[0]}`);
    return { ok: true, message: n === 0 ? "No change — already assigned that way." : `${n} lead(s) ${to && to !== "none" ? "assigned" : "unassigned"}.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function updateCustomerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = customerSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    await updateCustomer(id, parsed.data);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/leads/customers/${id}`);
  return { ok: true, message: "Customer profile updated." };
}

export async function resolveDuplicateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await resolveDuplicate(String(fd.get("id")), String(fd.get("resolution")) as "NOT_DUPLICATE" | "CONFIRMED_DUPLICATE", String(fd.get("note") ?? "") || null);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath("/leads/duplicates");
  return { ok: true };
}

export async function previewImportAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the .xlsx workbook to import." };
  let id: string;
  try {
    id = (await previewLeadImport(file)).id;
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/leads/import/${id}`);
}

export async function commitImportAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  try {
    await commitLeadImport(id);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/leads/import/${id}`);
  return { ok: true };
}

export async function cancelImportAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  try {
    await cancelImport(id);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/leads/import/${id}`);
  return { ok: true };
}
