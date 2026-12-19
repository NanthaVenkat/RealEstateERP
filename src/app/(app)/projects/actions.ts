"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { VerificationStatus } from "@prisma/client";
import { createProject, projectSchema, setProjectArchived, setProjectVerification, updateProject } from "@/lib/services/projects";
import { uploadDocument } from "@/lib/services/documents";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

export async function createProjectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = projectSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let id: string;
  try {
    id = (await createProject(parsed.data)).id;
    const brochure = fd.get("brochure");
    if (brochure instanceof File && brochure.size > 0) await uploadDocument({ projectId: id }, "BROCHURE", brochure);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/projects/${id}`);
}

export async function updateProjectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = projectSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    await updateProject(id, parsed.data);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/projects/${id}`);
}

export async function verifyProjectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  try {
    await setProjectVerification(id, String(fd.get("status")) as VerificationStatus);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/projects/${id}`);
  return { ok: true };
}

export async function archiveProjectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  try {
    await setProjectArchived(id, fd.get("archived") === "true");
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/projects/${id}`);
  return { ok: true };
}
