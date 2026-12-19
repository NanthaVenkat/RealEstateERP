"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";
import {
  cancelFollowUp, cancelSchema, closeFollowUp, completeSchema, followUpPlanSchema, missSchema, postponeFollowUp, postponeSchema, reassignFollowUps, scheduleFollowUp,
} from "@/lib/services/followups";
import { closeVisit, completeVisit, rescheduleVisit, scheduleVisit, visitCloseSchema, visitCompleteSchema, visitRescheduleSchema, visitScheduleSchema } from "@/lib/services/site-visits";
import { matchProjects, recordSuggestionResponse, requirementFromLead, responseSchema, shareProjects, shareSchema } from "@/lib/services/matching";
import { createTemplate, recordWhatsApp, sendSchema, templateSchema, updateTemplate } from "@/lib/services/communications";

/** Follow-ups, visits and messages change worklists, reminders and the lead page together: refresh the whole app shell. */
const refresh = () => revalidatePath("/", "layout");

async function run(fn: () => Promise<unknown>, message: string): Promise<ActionState> {
  try {
    await fn();
  } catch (e) {
    return toActionError(e);
  }
  refresh();
  return { ok: true, message };
}

// ───────── Follow-ups ─────────

export async function scheduleFollowUpAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const p = followUpPlanSchema.safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  return run(() => scheduleFollowUp(String(fd.get("leadId")), p.data), "Follow-up scheduled.");
}

export async function closeFollowUpAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const status = fd.get("status") === "MISSED" ? "MISSED" : "COMPLETED";
  const p = (status === "MISSED" ? missSchema : completeSchema).safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  return run(() => closeFollowUp(String(fd.get("id")), status, p.data), status === "MISSED" ? "Marked as missed." : "Follow-up completed.");
}

export async function postponeFollowUpAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const p = postponeSchema.safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  return run(() => postponeFollowUp(String(fd.get("id")), p.data), "Follow-up postponed.");
}

export async function cancelFollowUpAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const p = cancelSchema.safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  return run(() => cancelFollowUp(String(fd.get("id")), p.data.reason), "Follow-up cancelled.");
}

export async function reassignFollowUpsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ids = fd.getAll("ids").map(String).filter(Boolean);
  const to = String(fd.get("toUserId") ?? "");
  if (!to) return { error: "Choose the new owner." };
  let n = 0;
  try {
    n = await reassignFollowUps(ids, to === "none" ? null : to);
  } catch (e) {
    return toActionError(e);
  }
  refresh();
  return { ok: true, message: n ? `${n} follow-up(s) reassigned.` : "No change: already with that owner." };
}

// ───────── Site visits ─────────

export async function scheduleVisitAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const p = visitScheduleSchema.safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  return run(() => scheduleVisit(String(fd.get("leadId")), p.data), "Site visit scheduled.");
}

export async function rescheduleVisitAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const p = visitRescheduleSchema.safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  let newId: string;
  try {
    newId = (await rescheduleVisit(String(fd.get("id")), p.data)).id;
  } catch (e) {
    return toActionError(e);
  }
  refresh();
  // On a visit's own page, follow the visit to its new record.
  if (fd.get("follow") === "1") redirect(`/site-visits/${newId}`);
  return { ok: true, message: "Visit rescheduled." };
}

export async function completeVisitAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const p = visitCompleteSchema.safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  return run(() => completeVisit(String(fd.get("id")), p.data), "Visit completed and next step scheduled.");
}

export async function closeVisitAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const status = fd.get("status") === "NO_SHOW" ? "NO_SHOW" : "CANCELLED";
  const p = visitCloseSchema.safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  return run(() => closeVisit(String(fd.get("id")), status, p.data), status === "NO_SHOW" ? "Recorded as no-show." : "Visit cancelled.");
}

// ───────── Matching ─────────

export async function shareProjectsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const leadId = String(fd.get("leadId"));
  const p = shareSchema.safeParse(formToObject(fd, ["projectIds"]));
  if (!p.success) return zodErrors(p.error);
  let n = 0;
  try {
    // Snapshot what the customer was told, from a fresh match on the lead's requirement.
    const { lead, req } = await requirementFromLead(leadId);
    const anchor = lead.project?.latitude != null && lead.project.longitude != null ? { lat: lead.project.latitude, lng: lead.project.longitude, label: lead.project.name } : null;
    const r = await matchProjects({ ...req, includeNotLive: true, radiusKm: 100 }, anchor);
    const snap = new Map(r.matches.map((m) => [m.project.id, { category: m.category!, distanceKm: m.distanceKm, matchingUnits: m.matchingUnits, priceFrom: m.priceFrom }]));
    n = await shareProjects(leadId, p.data, snap);
  } catch (e) {
    return toActionError(e);
  }
  refresh();
  return { ok: true, message: `${n} project(s) recorded as shared. Record the customer's response when it comes in.` };
}

export async function suggestionResponseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const p = responseSchema.safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  return run(() => recordSuggestionResponse(String(fd.get("id")), p.data), "Response recorded.");
}

// ───────── WhatsApp ─────────

export async function recordWhatsAppAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const p = sendSchema.safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  return run(() => recordWhatsApp(String(fd.get("leadId")), p.data), "WhatsApp message recorded in the customer history.");
}

export async function saveTemplateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("id") ?? "");
  const p = templateSchema.safeParse(formToObject(fd));
  if (!p.success) return zodErrors(p.error);
  try {
    if (id) await updateTemplate(id, p.data);
    else await createTemplate(p.data);
  } catch (e) {
    const err = toActionError(e);
    return /same name/.test(err.error ?? "") ? { error: "A template with this name already exists.", fieldErrors: { name: "Name already used." } } : err;
  }
  refresh();
  if (!id) redirect("/follow-ups/templates");
  return { ok: true, message: "Template saved." };
}
