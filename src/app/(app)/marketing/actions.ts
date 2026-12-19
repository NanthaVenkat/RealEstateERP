"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  addSpend, campaignFormToObject, campaignSchema, createCampaign, deleteSpend, importSpend, setCampaignArchived, spendSchema, updateCampaign, updateSpend,
} from "@/lib/services/campaigns";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

export async function createCampaignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = campaignSchema.safeParse(campaignFormToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let id: string;
  try {
    id = (await createCampaign(parsed.data)).id;
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/marketing/${id}`);
}

export async function updateCampaignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  const parsed = campaignSchema.safeParse(campaignFormToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    await updateCampaign(id, parsed.data);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/marketing/${id}`);
}

export async function archiveCampaignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id"));
  try {
    await setCampaignArchived(id, fd.get("archived") === "true");
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/marketing/${id}`);
  return { ok: true };
}

export async function addSpendAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const campaignId = String(fd.get("campaignId"));
  const parsed = spendSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    await addSpend(campaignId, parsed.data);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/marketing/${campaignId}`);
  return { ok: true, message: "Spend recorded." };
}

export async function updateSpendAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = spendSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    await updateSpend(String(fd.get("spendId")), parsed.data);
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/marketing/${String(fd.get("campaignId"))}`);
  return { ok: true, message: "Spend entry updated." };
}

export async function deleteSpendAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    await deleteSpend(String(fd.get("spendId")));
  } catch (e) {
    return toActionError(e);
  }
  revalidatePath(`/marketing/${String(fd.get("campaignId"))}`);
  return { ok: true };
}

export async function importSpendAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const campaignId = String(fd.get("campaignId"));
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an .xlsx or .csv file." };
  if (file.size > 5 * 1024 * 1024) return { error: "The file is larger than 5 MB." };
  try {
    const r = await importSpend(campaignId, file);
    revalidatePath(`/marketing/${campaignId}`);
    return { ok: true, message: `Imported: ${r.created} new day(s), ${r.updated} updated.` };
  } catch (e) {
    return toActionError(e);
  }
}
