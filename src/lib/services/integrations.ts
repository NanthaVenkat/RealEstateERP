import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Integration } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit } from "../audit";
import { AppError } from "../errors";
import { decryptJson, encryptJson, maskSecret } from "../secrets";
import { DEFAULT_GRAPH_VERSION, GraphError, graphGet } from "../integrations/graph";

export type MetaConfig = { adAccountId: string | null; apiVersion: string; pageIds: string[]; leadAds: boolean; syncHourIst: number; syncDays: number };
export type MetaSecrets = { accessToken?: string; appSecret?: string; verifyToken?: string };

const DEFAULT_CONFIG: MetaConfig = { adAccountId: null, apiVersion: DEFAULT_GRAPH_VERSION, pageIds: [], leadAds: false, syncHourIst: 6, syncDays: 7 };
export const META_ACCOUNT_STATUS: Record<number, string> = { 1: "Active", 2: "Disabled", 3: "Unsettled (payment due)", 7: "Pending risk review", 8: "Pending settlement", 9: "In grace period", 100: "Pending closure", 101: "Closed" };

/** Server-only: the Meta integration with decrypted credentials. Never return this to a page. */
export async function loadMeta() {
  const row = await prisma.integration.findUnique({ where: { kind: "META_ADS" } });
  const config: MetaConfig = { ...DEFAULT_CONFIG, ...((row?.config as Partial<MetaConfig> | null) ?? {}) };
  const secrets = decryptJson<MetaSecrets>(row?.secrets) ?? {};
  return { row, config, secrets };
}

export type MetaView = {
  enabled: boolean;
  config: MetaConfig;
  hasAccessToken: boolean;
  accessTokenHint: string | null;
  hasAppSecret: boolean;
  verifyToken: string | null;
  webhookUrl: string;
  row: Pick<Integration, "approvalNote" | "approvedAt" | "accountName" | "currency" | "timezone" | "lastTestedAt" | "lastTestOk" | "lastTestMessage" | "updatedAt"> | null;
  approvedBy: string | null;
  keyMissing: boolean;
};

/** What the settings page may show. The verify token is shown only to users who can edit settings (it must be pasted into Meta). */
export async function getMetaView(): Promise<MetaView> {
  const actor = await requirePermission("settings", "view");
  const keyMissing = !process.env.INTEGRATION_SECRET_KEY;
  const row = await prisma.integration.findUnique({ where: { kind: "META_ADS" }, include: { approvedBy: { select: { name: true } } } });
  const config: MetaConfig = { ...DEFAULT_CONFIG, ...((row?.config as Partial<MetaConfig> | null) ?? {}) };
  let secrets: MetaSecrets = {};
  if (!keyMissing) try { secrets = decryptJson<MetaSecrets>(row?.secrets) ?? {}; } catch { secrets = {}; }
  const canEdit = actor.role === "SUPER_ADMIN";
  return {
    enabled: row?.enabled ?? false,
    config,
    hasAccessToken: !!secrets.accessToken,
    accessTokenHint: maskSecret(secrets.accessToken),
    hasAppSecret: !!secrets.appSecret,
    verifyToken: canEdit ? secrets.verifyToken ?? null : null,
    webhookUrl: `${(process.env.APP_URL || "").replace(/\/$/, "")}/api/webhooks/meta`,
    row: row ? { approvalNote: row.approvalNote, approvedAt: row.approvedAt, accountName: row.accountName, currency: row.currency, timezone: row.timezone, lastTestedAt: row.lastTestedAt, lastTestOk: row.lastTestOk, lastTestMessage: row.lastTestMessage, updatedAt: row.updatedAt } : null,
    approvedBy: row?.approvedBy?.name ?? null,
    keyMissing,
  };
}

const digits = (label: string) => z.string().trim().regex(/^\d{5,25}$/, `${label} is a number (digits only).`);
const optSecret = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : typeof v === "string" ? v.trim() : v), z.string().min(10, "That does not look like a complete value.").max(1000).optional());

export const metaConfigSchema = z.object({
  adAccountId: z.preprocess((v) => (typeof v === "string" ? v.trim().replace(/^act_/i, "") : v), digits("Ad account ID")),
  apiVersion: z.string().trim().regex(/^v\d{2}\.\d$/, "Use the form v23.0."),
  pageIds: z.preprocess(
    (v) => (typeof v === "string" ? v.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean) : v),
    z.array(digits("Each Facebook Page ID")).max(20, "At most 20 pages."),
  ),
  leadAds: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
  syncHourIst: z.coerce.number({ error: "Choose the hour." }).int().min(0).max(23),
  syncDays: z.coerce.number({ error: "Enter the number of days." }).int().min(1, "At least 1 day.").max(28, "At most 28 days."),
  accessToken: optSecret,
  appSecret: optSecret,
}).refine((d) => !d.leadAds || d.pageIds.length > 0, { message: "Add the Facebook Page ID(s) whose lead forms should be captured.", path: ["pageIds"] });
export type MetaConfigInput = z.infer<typeof metaConfigSchema>;

/** Save settings. Blank credential fields keep the stored value; credentials are never echoed back. */
export async function saveMetaConfig(input: MetaConfigInput) {
  const actor = await requirePermission("settings", "edit");
  const { row, config: before, secrets } = await loadMeta();
  const config: MetaConfig = { adAccountId: input.adAccountId, apiVersion: input.apiVersion, pageIds: input.pageIds, leadAds: input.leadAds, syncHourIst: input.syncHourIst, syncDays: input.syncDays };
  const next: MetaSecrets = { ...secrets, verifyToken: secrets.verifyToken ?? randomBytes(24).toString("base64url") };
  const replaced: string[] = [];
  if (input.accessToken) { next.accessToken = input.accessToken; replaced.push("access token"); }
  if (input.appSecret) { next.appSecret = input.appSecret; replaced.push("app secret"); }
  const accountChanged = before.adAccountId !== config.adAccountId;
  const changed = (Object.keys(config) as (keyof MetaConfig)[]).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(config[k]));
  if (row?.enabled && config.leadAds && !next.appSecret) throw new AppError("Lead Ads capture needs the Meta app secret to verify webhooks.", 400, { appSecret: "Required for Lead Ads." });
  return prisma.$transaction(async (tx) => {
    const saved = await tx.integration.upsert({
      where: { kind: "META_ADS" },
      create: { kind: "META_ADS", config, secrets: encryptJson(next), updatedById: actor.id },
      update: {
        config, secrets: encryptJson(next), updatedById: actor.id,
        // A different account (or token) must be tested again before it is used.
        ...(accountChanged || input.accessToken ? { lastTestOk: null, lastTestMessage: null, lastTestedAt: null, accountName: null, currency: null, timezone: null, ...(row?.enabled ? { enabled: false } : {}) } : {}),
      },
    });
    const parts = [...changed.map((k) => k), ...replaced.map((r) => `${r} replaced`)];
    await audit(tx, actor, {
      action: "INTEGRATION_UPDATE", entity: "Integration", entityId: "META_ADS",
      summary: `Meta Ads settings saved${parts.length ? `: ${parts.join(", ")}` : " (no changes)"}${row?.enabled && (accountChanged || input.accessToken) ? ". Integration switched off until the connection is tested again." : ""}`,
      before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, config[k]])),
    });
    return saved;
  });
}

export async function regenerateVerifyToken() {
  const actor = await requirePermission("settings", "edit");
  const { row, secrets } = await loadMeta();
  if (!row) throw new AppError("Save the Meta settings first.");
  await prisma.$transaction(async (tx) => {
    await tx.integration.update({ where: { kind: "META_ADS" }, data: { secrets: encryptJson({ ...secrets, verifyToken: randomBytes(24).toString("base64url") }), updatedById: actor.id } });
    await audit(tx, actor, { action: "INTEGRATION_UPDATE", entity: "Integration", entityId: "META_ADS", summary: "Meta webhook verify token regenerated (update it in the Meta app's webhook settings)" });
  });
}

/** Check the token can read the ad account (and pages, for Lead Ads). Stores the account name, currency and timezone. */
export async function testMetaConnection() {
  const actor = await requirePermission("settings", "edit");
  const { row, config, secrets } = await loadMeta();
  if (!row || !config.adAccountId || !secrets.accessToken) throw new AppError("Enter the ad account ID and access token, then save, before testing.");
  let ok = false;
  let message: string;
  let account: { name?: string; currency?: string; timezone_name?: string; account_status?: number } = {};
  const warnings: string[] = [];
  try {
    account = await graphGet(`act_${config.adAccountId}`, { token: secrets.accessToken, version: config.apiVersion, params: { fields: "name,currency,timezone_name,account_status" }, retries: 1 });
    if (account.currency && account.currency !== "INR") warnings.push(`The ad account bills in ${account.currency}. Spend is recorded in INR, so the sync will refuse to run until the account currency is INR.`);
    if (account.timezone_name && account.timezone_name !== "Asia/Kolkata") warnings.push(`The ad account's timezone is ${account.timezone_name}; daily spend dates follow that timezone, not IST.`);
    if (account.account_status && account.account_status !== 1) warnings.push(`Account status: ${META_ACCOUNT_STATUS[account.account_status] ?? account.account_status}.`);
    if (config.leadAds) {
      for (const p of config.pageIds) {
        try {
          const page = await graphGet<{ name?: string }>(p, { token: secrets.accessToken, version: config.apiVersion, params: { fields: "name" }, retries: 1 });
          await graphGet(`${p}/leadgen_forms`, { token: secrets.accessToken, version: config.apiVersion, params: { fields: "id", limit: 1 }, retries: 1 });
          warnings.push(`Page ${page.name ?? p}: lead forms readable.`);
        } catch (e) {
          throw new GraphError(`Page ${p}: ${e instanceof Error ? e.message : "cannot be read"} (the token needs leads_retrieval and pages_manage_ads / pages_read_engagement for this page).`, 400);
        }
      }
      if (!secrets.appSecret) warnings.push("Lead Ads needs the app secret before it can be switched on.");
    }
    ok = !account.currency || account.currency === "INR";
    message = `Connected to "${account.name ?? `act_${config.adAccountId}`}".${warnings.length ? ` ${warnings.join(" ")}` : ""}`;
  } catch (e) {
    message = e instanceof GraphError ? `Meta API: ${e.message}${e.isAuth ? " Check the access token and its permissions (ads_read)." : ""}` : "Could not test the connection.";
  }
  await prisma.$transaction(async (tx) => {
    await tx.integration.update({
      where: { kind: "META_ADS" },
      data: { lastTestedAt: new Date(), lastTestOk: ok, lastTestMessage: message.slice(0, 2000), accountName: account.name ?? null, currency: account.currency ?? null, timezone: account.timezone_name ?? null },
    });
    await audit(tx, actor, { action: "INTEGRATION_TEST", entity: "Integration", entityId: "META_ADS", summary: `Meta Ads connection test ${ok ? "passed" : "failed"}: ${message.slice(0, 300)}` });
  });
  return { ok, message };
}

export const enableSchema = z.object({ approvalNote: z.string({ error: "Record who approved the integration." }).trim().min(10, "Record who approved the integration and when (at least 10 characters).").max(1000) });

/** Switch the integration on (needs a passing test and a recorded approval) or off. */
export async function setMetaEnabled(enabled: boolean, approvalNote?: string) {
  const actor = await requirePermission("settings", "edit");
  const { row, config, secrets } = await loadMeta();
  if (!row) throw new AppError("Save the Meta settings first.");
  if (enabled) {
    const note = enableSchema.parse({ approvalNote }).approvalNote;
    if (!config.adAccountId || !secrets.accessToken) throw new AppError("Enter the ad account ID and access token first.");
    if (!row.lastTestOk) throw new AppError("Run a successful connection test before switching the integration on.");
    if (row.currency && row.currency !== "INR") throw new AppError(`The ad account bills in ${row.currency}; only INR accounts can be synced.`);
    if (config.leadAds && !secrets.appSecret) throw new AppError("Lead Ads capture needs the app secret.", 400, { appSecret: "Required for Lead Ads." });
    await prisma.$transaction(async (tx) => {
      await tx.integration.update({ where: { kind: "META_ADS" }, data: { enabled: true, approvalNote: note, approvedAt: new Date(), approvedById: actor.id, updatedById: actor.id } });
      await audit(tx, actor, { action: "INTEGRATION_ENABLE", entity: "Integration", entityId: "META_ADS", summary: `Meta Ads integration switched on. Approval: ${note}` });
    });
  } else {
    await prisma.$transaction(async (tx) => {
      await tx.integration.update({ where: { kind: "META_ADS" }, data: { enabled: false, updatedById: actor.id } });
      await audit(tx, actor, { action: "INTEGRATION_DISABLE", entity: "Integration", entityId: "META_ADS", summary: "Meta Ads integration switched off (no syncs; webhooks ignored)" });
    });
  }
}
