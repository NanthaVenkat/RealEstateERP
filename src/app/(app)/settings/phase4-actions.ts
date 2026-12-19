"use server";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { metaConfigSchema, regenerateVerifyToken, saveMetaConfig, setMetaEnabled, testMetaConnection } from "@/lib/services/integrations";
import { runAllNow, runRuleNow, saveRule } from "@/lib/services/automation";
import { toActionError, type ActionState } from "@/lib/errors";
import { formToObject, zodErrors } from "@/lib/validation/common";

const fail = (e: unknown): ActionState => (e instanceof ZodError ? zodErrors(e) : toActionError(e));
const refreshIntegrations = () => { revalidatePath("/settings/integrations"); revalidatePath("/marketing/meta"); };

export async function saveMetaConfigAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = metaConfigSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  try { await saveMetaConfig(parsed.data); } catch (e) { return fail(e); }
  refreshIntegrations();
  return { ok: true, message: "Meta settings saved. Credentials are stored encrypted and are not shown again." };
}

export async function testMetaAction(_: ActionState): Promise<ActionState> {
  try {
    const r = await testMetaConnection();
    refreshIntegrations();
    return r.ok ? { ok: true, message: r.message } : { error: r.message };
  } catch (e) { return fail(e); }
}

export async function enableMetaAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try { await setMetaEnabled(true, String(fd.get("approvalNote") ?? "")); } catch (e) { return fail(e); }
  refreshIntegrations();
  return { ok: true, message: "Meta Ads integration switched on." };
}

export async function disableMetaAction(_: ActionState): Promise<ActionState> {
  try { await setMetaEnabled(false); } catch (e) { return fail(e); }
  refreshIntegrations();
  return { ok: true, message: "Meta Ads integration switched off." };
}

export async function regenerateVerifyTokenAction(_: ActionState): Promise<ActionState> {
  try { await regenerateVerifyToken(); } catch (e) { return fail(e); }
  refreshIntegrations();
  return { ok: true, message: "New verify token generated. Update it in the Meta app's webhook settings." };
}

export async function saveRuleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const o = formToObject(fd, ["userIds", "recipientIds"]);
  const key = String(o.key ?? "");
  const enabled = o.enabled === "on";
  delete o.key; delete o.enabled;
  try { await saveRule(key, enabled, o); } catch (e) { return fail(e); }
  revalidatePath("/settings/automation");
  return { ok: true, message: enabled ? "Saved. The rule is on." : "Saved. The rule is off." };
}

export async function runRuleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const r = await runRuleNow(String(fd.get("key") ?? ""));
    revalidatePath("/settings/automation");
    return r.status === "FAILED" ? { error: `Run failed: ${r.error}` } : { ok: true, message: r.summary ?? "Done." };
  } catch (e) { return fail(e); }
}

export async function runAllAction(_: ActionState): Promise<ActionState> {
  try {
    const r = await runAllNow();
    revalidatePath("/settings/automation");
    const failed = r.runs.filter((x) => x.status === "FAILED").length;
    return failed ? { error: `${r.runs.length} rule(s) ran; ${failed} failed. See the run history.` } : { ok: true, message: `${r.runs.length} rule(s) ran.` };
  } catch (e) { return fail(e); }
}
