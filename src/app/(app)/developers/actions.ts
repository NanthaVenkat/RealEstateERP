"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { DeveloperNoteKind } from "@prisma/client";
import { addDeveloperNote, createDeveloper, developerSchema, setDeveloperArchived, updateDeveloper } from "@/lib/services/developers";
import { uploadDocument } from "@/lib/services/documents";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

export async function createDeveloperAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = developerSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let id: string;
  try {
    id = (await createDeveloper(parsed.data)).id;
    const agreement = fd.get("agreement");
    if (agreement instanceof File && agreement.size > 0) await uploadDocument({ developerId: id }, "AGREEMENT", agreement);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/developers/${id}`);
}

export async function updateDeveloperAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = developerSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    await updateDeveloper(id, parsed.data);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/developers/${id}`);
}

export async function addDeveloperNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("developerId"));
  try {
    await addDeveloperNote(id, String(fd.get("kind")) as DeveloperNoteKind, String(fd.get("body") ?? ""));
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/developers/${id}`);
  return { ok: true, message: "Note added." };
}

export async function archiveDeveloperAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  try {
    await setDeveloperArchived(id, fd.get("archived") === "true");
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/developers/${id}`);
  return { ok: true };
}
