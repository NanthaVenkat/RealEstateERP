"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import {
  createPolicy, discardDraft, draftSchema, markReviewed, newPolicySchema, policySchema, publishDraft, publishSchema, reasonSchema,
  reviewSchema, saveDraft, setPolicyArchived, startNewVersion, updatePolicy, withdrawPolicy,
} from "@/lib/services/policies";
import { registerEntrySchema, updateRegisterEntry } from "@/lib/services/document-register";
import { uploadDocument } from "@/lib/services/documents";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

const fail = (e: unknown): ActionState => (e instanceof ZodError ? zodErrors(e) : toActionError(e));
const refresh = (id?: string) => { revalidatePath("/policies"); if (id) revalidatePath(`/policies/${id}`); };
const id = (fd: FormData) => String(fd.get("id") ?? "");

export async function createPolicyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = newPolicySchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let pid: string;
  try { pid = (await createPolicy(parsed.data)).id; } catch (e) { return fail(e); }
  refresh();
  redirect(`/policies/${pid}`);
}

export async function updatePolicyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = policySchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await updatePolicy(id(fd), parsed.data); } catch (e) { return fail(e); }
  refresh(id(fd));
  redirect(`/policies/${id(fd)}`);
}

export async function startVersionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try { await startNewVersion(id(fd)); } catch (e) { return fail(e); }
  refresh(id(fd));
  redirect(`/policies/${id(fd)}/draft`);
}

export async function saveDraftAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = draftSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await saveDraft(String(fd.get("versionId")), parsed.data); } catch (e) { return fail(e); }
  refresh(id(fd));
  return { ok: true, message: "Draft saved. It is not in force until a Super Admin publishes it." };
}

export async function attachPolicyFileAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file to attach." };
  try { await uploadDocument({ policyVersionId: String(fd.get("versionId")) }, "POLICY", file); } catch (e) { return fail(e); }
  refresh(id(fd));
  revalidatePath(`/policies/${id(fd)}/draft`);
  return { ok: true, message: "File attached to the draft." };
}

export async function publishAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = publishSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await publishDraft(String(fd.get("versionId")), parsed.data); } catch (e) { return fail(e); }
  refresh(id(fd));
  redirect(`/policies/${id(fd)}`);
}

export async function discardDraftAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = reasonSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await discardDraft(String(fd.get("versionId")), parsed.data.reason); } catch (e) { return fail(e); }
  refresh(id(fd));
  redirect(`/policies/${id(fd)}`);
}

export async function withdrawAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = reasonSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await withdrawPolicy(id(fd), parsed.data.reason); } catch (e) { return fail(e); }
  refresh(id(fd));
  return { ok: true, message: "Policy withdrawn. It is no longer in force." };
}

export async function reviewAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = reviewSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await markReviewed(id(fd), parsed.data); } catch (e) { return fail(e); }
  refresh(id(fd));
  return { ok: true, message: "Review recorded." };
}

export async function archivePolicyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const archived = fd.get("archived") === "1";
  try { await setPolicyArchived(id(fd), archived); } catch (e) { return fail(e); }
  refresh(id(fd));
  return { ok: true, message: archived ? "Policy archived." : "Policy restored." };
}

export async function updateRegisterAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = registerEntrySchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await updateRegisterEntry(id(fd), parsed.data); } catch (e) { return fail(e); }
  revalidatePath("/policies/documents");
  return { ok: true, message: "Register details saved." };
}
