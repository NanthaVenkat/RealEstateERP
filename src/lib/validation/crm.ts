import { z } from "zod";
import { FOLLOW_UP_CHANNELS, istLocalToDate } from "../lead-vocab";
import { optId, optStr } from "./common";

/** Shared Zod pieces for follow-ups and site visits. Date/times arrive from <input type="datetime-local"> in IST. */
const toInstant = (v: unknown) => (typeof v === "string" ? istLocalToDate(v) ?? "invalid" : v);
export const reqIstDateTime = (label: string) =>
  z.preprocess((v) => (v === "" || v == null ? undefined : toInstant(v)), z.date({ error: `${label} is required.` }));
export const optIstDateTime = (label: string) =>
  z.preprocess((v) => (v === "" || v == null ? null : toInstant(v)), z.date({ error: `Enter a valid ${label.toLowerCase()}.` }).nullable());
export const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
export const channelEnum = z.enum(FOLLOW_UP_CHANNELS as [string, ...string[]], { error: "Choose how to follow up." }) as unknown as z.ZodType<(typeof FOLLOW_UP_CHANNELS)[number]>;

/** A follow-up to schedule: when, what, how and who. */
export const followUpPlanSchema = z.object({
  dueAt: reqIstDateTime("Follow-up date/time"),
  action: z.string({ error: "Describe the next action." }).trim().min(1, "Describe the next action.").max(500),
  channel: channelEnum,
  assigneeId: optId,
});
export type FollowUpPlanInput = z.infer<typeof followUpPlanSchema>;

/** Optional "next follow-up" fields (prefixed next*) on forms that close an interaction. */
export const nextFollowUpShape = {
  nextDueAt: optIstDateTime("Next follow-up date/time"),
  nextAction: optStr(500),
  nextChannel: z.preprocess((v) => (v === "" || v == null ? "CALL" : v), channelEnum),
  nextAssigneeId: optId,
};
export function refineNext(d: { nextDueAt: Date | null; nextAction: string | null }, ctx: z.RefinementCtx, required = false) {
  if (required && !d.nextDueAt) ctx.addIssue({ code: "custom", path: ["nextDueAt"], message: "Set the next follow-up date/time." });
  if (d.nextDueAt && !d.nextAction) ctx.addIssue({ code: "custom", path: ["nextAction"], message: "Describe the next action." });
  if (!d.nextDueAt && d.nextAction) ctx.addIssue({ code: "custom", path: ["nextDueAt"], message: "Set the date/time for this action." });
}
export function nextPlan(d: { nextDueAt: Date | null; nextAction: string | null; nextChannel: (typeof FOLLOW_UP_CHANNELS)[number]; nextAssigneeId: string | null }) {
  return d.nextDueAt && d.nextAction ? { dueAt: d.nextDueAt, action: d.nextAction, channel: d.nextChannel, assigneeId: d.nextAssigneeId } : null;
}
