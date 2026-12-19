"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createUser, setUserActive, updateUser, userSchema } from "@/lib/services/users";
import { requirePermission } from "@/lib/auth";
import { issueResetLink } from "@/lib/password-reset";
import { prisma } from "@/lib/db";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

export async function createUserAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = userSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let id: string;
  try {
    id = (await createUser({ ...parsed.data, password: String(fd.get("password") ?? "") })).id;
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/users/${id}`);
}

export async function updateUserAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = userSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    await updateUser(id, parsed.data);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/users/${id}`);
  return { ok: true, message: "User updated." };
}

export async function setUserActiveAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  try {
    await setUserActive(id, fd.get("active") === "true");
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/users/${id}`);
  revalidatePath("/users");
  return { ok: true };
}

/** Super Admin issues a one-time reset link to hand over securely (no email service yet). */
export async function issueResetLinkAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await requirePermission("users", "edit");
    const id = String(fd.get("id"));
    const u = await prisma.user.findUnique({ where: { id } });
    if (!u || !u.isActive) return { error: "User not found or inactive." };
    const link = await issueResetLink(id);
    await prisma.auditLog.create({ data: { actorId: actor.id, action: "PASSWORD_RESET_ISSUED", entity: "User", entityId: id, summary: `Reset link issued for ${u.email}` } });
    return { ok: true, message: link };
  } catch (e) {
    return toActionError(e);
  }
}
