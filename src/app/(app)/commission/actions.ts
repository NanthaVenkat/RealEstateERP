"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createRule, endRule, reviseRule, revisionSchema, ruleSchema } from "@/lib/services/commission";
import { uploadDocument } from "@/lib/services/documents";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

export async function createRuleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = ruleSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let id: string;
  try {
    id = (await createRule(parsed.data)).id;
    const f = fd.get("agreement");
    if (f instanceof File && f.size > 0) await uploadDocument({ commissionRuleId: id }, "AGREEMENT", f);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/commission/${id}`);
}

export async function reviseRuleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = revisionSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let id: string;
  try {
    id = (await reviseRule(String(fd.get("id")), parsed.data)).id;
    const f = fd.get("agreement");
    if (f instanceof File && f.size > 0) await uploadDocument({ commissionRuleId: id }, "AGREEMENT", f);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/commission/${id}`);
}

export async function endRuleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const end = String(fd.get("endDate") ?? "");
  if (!end) return { error: "Choose an end date." };
  try {
    await endRule(id, new Date(end), String(fd.get("reason") ?? ""));
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/commission/${id}`);
  return { ok: true };
}
