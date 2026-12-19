"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSession, requirePermission, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { changeOwnPassword } from "@/lib/services/users";
import { getSettings } from "@/lib/settings";
import { toActionError, type ActionState } from "@/lib/errors";

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireUser();
  const next = String(fd.get("password") ?? "");
  if (next !== String(fd.get("confirm") ?? "")) return { error: "New passwords do not match.", fieldErrors: { confirm: "Does not match." } };
  try {
    await changeOwnPassword(me, String(fd.get("current") ?? ""), next);
    await createSession(me.id); // old sessions are invalidated by passwordChangedAt; keep this browser signed in
  } catch (e) {
    return toActionError(e);
  }
  return { ok: true, message: "Password changed. Other devices have been signed out." };
}

const schema = z.object({
  organisationName: z.string().trim().min(2).max(200),
  verificationStaleDays: z.coerce.number().int().min(1, "At least 1 day.").max(365),
  agreementExpiryWarningDays: z.coerce.number().int().min(1).max(365),
});

export async function saveSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await requirePermission("settings", "edit");
    const parsed = schema.safeParse(Object.fromEntries(fd.entries()));
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const before = await getSettings();
    await prisma.$transaction(async (tx) => {
      for (const [key, value] of Object.entries(parsed.data)) await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
      await audit(tx, actor, { action: "UPDATE", entity: "Setting", summary: "Updated system settings", before, after: parsed.data });
    });
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath("/settings");
  return { ok: true, message: "Settings saved." };
}
