"use server";
import { revalidatePath } from "next/cache";
import { dismissLeadEvent, fetchRecentMetaLeads, linkCampaign, linkSchema, retryLeadEvent, syncMetaSpend, syncRangeSchema } from "@/lib/services/meta-ads";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

const refresh = () => { revalidatePath("/marketing/meta"); revalidatePath("/marketing/meta/leads"); revalidatePath("/marketing"); };

export async function linkCampaignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = linkSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await linkCampaign(parsed.data.campaignId, parsed.data.externalId); } catch (e) { return toActionError(e); }
  refresh();
  revalidatePath(`/marketing/${parsed.data.campaignId}`);
  return { ok: true, message: parsed.data.externalId ? "Linked." : "Unlinked." };
}

export async function syncSpendAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = syncRangeSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try {
    const r = await syncMetaSpend(parsed.data, "MANUAL");
    refresh();
    if (r.status === "FAILED") return { error: r.error ?? "Sync failed." };
    return { ok: true, message: `Sync ${r.status === "PARTIAL" ? "finished with warnings" : "complete"}: ${r.rowsWritten} campaign-day(s) stored.${r.error ? ` ${r.error}` : ""}` };
  } catch (e) { return toActionError(e); }
}

export async function fetchLeadsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const r = await fetchRecentMetaLeads(Number(fd.get("days") ?? 0), "MANUAL");
    refresh();
    if (r.status === "FAILED") return { error: r.error ?? "Fetch failed." };
    return { ok: true, message: `${r.rowsRead} lead(s) read from Meta, ${r.rowsWritten} captured or matched.` };
  } catch (e) { return toActionError(e); }
}

export async function retryLeadEventAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const r = await retryLeadEvent(String(fd.get("id")));
    refresh();
    return r.status === "PROCESSED" ? { ok: true, message: r.result ?? "Captured." } : { error: r.error ?? "Still failing." };
  } catch (e) { return toActionError(e); }
}

export async function dismissLeadEventAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try { await dismissLeadEvent(String(fd.get("id")), String(fd.get("reason") ?? "")); } catch (e) { return toActionError(e); }
  refresh();
  return { ok: true, message: "Dismissed." };
}
