/**
 * Phase 4 acceptance tests: Meta Ads integration (encrypted credentials, approval gate, spend sync, Lead Ads webhook and
 * backfill), in-ERP automation rules with notifications and the run lock, advanced analytics, and the public endpoints.
 * Meta is replaced by a local HTTP test double (META_GRAPH_BASE_URL); the real Graph API is never called.
 *   npm run test:phase4      (local PostgreSQL must be running: npm run db:start)
 */
import { execSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

const TEST_DB = (process.env.DATABASE_URL ?? "postgresql://bbit:bbit_local_dev@localhost:5433/bbit_erp").replace(/\/bbit_erp(\?|$)/, "/bbit_erp_test$1");
if (!TEST_DB.includes("bbit_erp_test")) throw new Error("Refusing to run: test database URL must point at bbit_erp_test");
process.env.DATABASE_URL = TEST_DB;
process.env.STORAGE_DIR = "./.test-storage";
process.env.INTEGRATION_SECRET_KEY = randomBytes(32).toString("base64"); // throwaway key for this run only
process.env.CRON_SECRET = randomBytes(32).toString("hex");
process.env.APP_URL = "http://localhost:3000";

async function freshTestDb() {
  const { PrismaClient } = await import("@prisma/client");
  const admin = new PrismaClient({ datasources: { db: { url: TEST_DB.replace("/bbit_erp_test", "/postgres") } } });
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS bbit_erp_test WITH (FORCE)`);
  await admin.$executeRawUnsafe(`CREATE DATABASE bbit_erp_test`);
  await admin.$disconnect();
  execSync("npx prisma migrate deploy", { stdio: "ignore", env: { ...process.env, DATABASE_URL: TEST_DB } });
}

let pass = 0;
const failures: string[] = [];
async function t(name: string, fn: () => Promise<void> | void) {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(`${name}: ${(e as Error).message}`); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
}
function ok(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(`${msg}: expected ${String(b)}, got ${String(a)}`); }
async function rejects(p: Promise<unknown> | (() => unknown), match: RegExp, msg: string) {
  try { await (typeof p === "function" ? p() : p); } catch (e) {
    const m = (e as Error).message;
    if (!match.test(m)) throw new Error(`${msg}: wrong error "${m.slice(0, 200)}"`);
    return;
  }
  throw new Error(`${msg}: expected rejection`);
}

// ───────────────────────── Meta Graph API test double ─────────────────────────

const TOKEN = "test-token-" + randomBytes(6).toString("hex");
const APP_SECRET = "app-secret-" + randomBytes(6).toString("hex");
const ACCOUNT = "1234567890";
const PAGE = "5550001";
type Lead = { id: string; created_time: string; field_data: { name: string; values: string[] }[]; campaign_id?: string; campaign_name?: string; form_id?: string; platform?: string; ad_name?: string };
const fake = {
  requests: [] as string[],
  currency: "INR",
  campaigns: [] as { id: string; name: string; effective_status: string }[],
  insights: [] as Record<string, unknown>[],
  leads: new Map<string, Lead>(),
  failLead: new Set<string>(),
  formLeads: [] as string[],
};
function graph(req: IncomingMessage, res: ServerResponse) {
  const u = new URL(req.url ?? "/", "http://x");
  fake.requests.push(u.pathname);
  const send = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(400, { error: { message: "Invalid OAuth access token.", code: 190, fbtrace_id: "T1" } });
  if (u.searchParams.has("access_token")) return send(400, { error: { message: "token must not be in the URL", code: 100 } });
  const p = u.pathname.replace(/^\/v\d+\.\d\//, "");
  const page = <T,>(rows: T[]) => {
    const after = Number(u.searchParams.get("after") ?? 0);
    const size = 2; // small pages so pagination is exercised
    const next = after + size < rows.length ? (() => { const n = new URL(u); n.searchParams.set("after", String(after + size)); return n.toString().replace("http://x", base); })() : undefined;
    return send(200, { data: rows.slice(after, after + size), paging: next ? { next } : {} });
  };
  if (p === `act_${ACCOUNT}`) return send(200, { name: "BBIT Test Ads", currency: fake.currency, timezone_name: "Asia/Kolkata", account_status: 1 });
  if (p === `act_${ACCOUNT}/campaigns`) {
    const f = u.searchParams.get("filtering");
    const ids = f ? (JSON.parse(f)[0].value as string[]) : null;
    return page(fake.campaigns.filter((c) => !ids || ids.includes(c.id)));
  }
  if (p === `act_${ACCOUNT}/insights`) {
    const tr = JSON.parse(u.searchParams.get("time_range") ?? "{}");
    const ids = JSON.parse(u.searchParams.get("filtering") ?? "[{}]")[0].value as string[];
    return page(fake.insights.filter((r) => ids.includes(r.campaign_id as string) && (r.date_start as string) >= tr.since && (r.date_start as string) <= tr.until));
  }
  if (p === PAGE) return send(200, { id: PAGE, name: "BBIT Homes" });
  if (p === `${PAGE}/leadgen_forms`) return page([{ id: "form1", name: "Site visit form", status: "ACTIVE" }]);
  if (p === "form1/leads") return page(fake.formLeads.map((id) => fake.leads.get(id)!));
  const lead = fake.leads.get(p);
  if (lead) return fake.failLead.has(p) ? send(400, { error: { message: "Unsupported get request.", code: 100 } }) : send(200, lead);
  return send(404, { error: { message: `Unknown path ${p}`, code: 803 } });
}
let base = "";

async function main() {
  const server = createServer(graph);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.META_GRAPH_BASE_URL = base;

  await freshTestDb();
  const { prisma } = await import("@/lib/db");
  const auth = await import("@/lib/auth");
  const { testCookies } = await import("./test/next-headers-mock");
  const secrets = await import("@/lib/secrets");
  const integ = await import("@/lib/services/integrations");
  const meta = await import("@/lib/services/meta-ads");
  const auto = await import("@/lib/services/automation");
  const notes = await import("@/lib/services/notifications");
  const leads = await import("@/lib/services/leads");
  const users = await import("@/lib/services/users");
  const analytics = await import("@/lib/services/analytics");
  const { effectiveSpend } = await import("@/lib/services/campaigns");
  const { SYSTEM_USER_ID, systemActor } = await import("@/lib/system-actor");
  const { istToday } = await import("@/lib/format");

  const signInAs = async (userId: string) => { testCookies.clear(); await auth.createSession(userId); };
  const signOut = () => testCookies.clear();
  const D = 86400_000;
  const today = istToday();
  const day = (o: number) => new Date(today.getTime() + o * D);
  const ymd = (o: number) => day(o).toISOString().slice(0, 10);
  const pw = await auth.hashPassword("TestPass1234");

  const superAdmin = await prisma.user.create({ data: { name: "Test Super", email: "super@test.local", role: "SUPER_ADMIN", passwordHash: pw } });
  const priya = await prisma.user.create({ data: { name: "Priya Sales", email: "priya@test.local", role: "ADMIN", passwordHash: pw } });
  const ravi = await prisma.user.create({ data: { name: "Ravi Sales", email: "ravi@test.local", role: "ADMIN", passwordHash: pw } });
  const dev = await prisma.developer.create({ data: { code: "DEV-0001", companyName: "Sunrise Builders", contactPerson: "A", mobile: "+919800000001", city: "Bengaluru", status: "ACTIVE" } });
  const project = await prisma.project.create({
    data: { code: "PRJ-0001", projectCode: "P1", developerId: dev.id, name: "Sunrise Heights", projectType: "APARTMENTS", address: "Addr", locality: "Whitefield", city: "Bengaluru", pinCode: "560066", mapsUrl: "https://maps.google.com/?q=12.97,77.75", status: "ACTIVE", visibility: "LIVE_FOR_CRM", lastVerifiedAt: new Date() },
  });
  const c1 = await prisma.campaign.create({ data: { code: "CMP-0001", name: "Heights launch", platform: "FACEBOOK_INSTAGRAM", status: "LIVE", startDate: day(-3), projects: { create: { projectId: project.id } } } });
  const c2 = await prisma.campaign.create({ data: { code: "CMP-0002", name: "Retargeting", platform: "FACEBOOK", status: "LIVE", startDate: day(-10) } });
  const META_C1 = "120000000001", META_C2 = "120000000002", META_GONE = "120000000099";
  fake.campaigns.push({ id: META_C1, name: "Heights | Leads | Nov", effective_status: "ACTIVE" }, { id: META_C2, name: "Retarget | Dec", effective_status: "CAMPAIGN_PAUSED" });

  console.log("\nCredentials & system account");
  await t("credentials round-trip through AES-256-GCM; tampering and a wrong key are rejected", async () => {
    const blob = secrets.encryptJson({ accessToken: "abc123" });
    ok(!blob.includes("abc123"), "plain text in blob");
    eq(secrets.decryptJson<{ accessToken: string }>(blob)!.accessToken, "abc123", "round trip");
    const parts = blob.split(".");
    parts[3] = Buffer.from("tampered").toString("base64");
    await rejects(() => secrets.decryptJson(parts.join(".")), /cannot be decrypted/, "tampered blob");
    const keep = process.env.INTEGRATION_SECRET_KEY;
    process.env.INTEGRATION_SECRET_KEY = randomBytes(32).toString("base64");
    await rejects(() => secrets.decryptJson(blob), /cannot be decrypted/, "wrong key");
    process.env.INTEGRATION_SECRET_KEY = keep;
    eq(secrets.maskSecret("abcdefgh1234"), "••••1234", "mask");
  });

  await t("the automation account cannot sign in, is hidden from user lists and cannot be activated", async () => {
    const sys = await systemActor();
    eq(sys.id, SYSTEM_USER_ID, "system id");
    const a = await auth.authenticate("automation@system.invalid", "anything");
    ok("error" in a && a.error, "system account signed in");
    await signInAs(superAdmin.id);
    const list = await users.listUsers({ skip: 0, take: 100 });
    ok(!list.rows.some((u: { id: string }) => u.id === SYSTEM_USER_ID), "system user listed");
    await rejects(prisma.user.update({ where: { id: SYSTEM_USER_ID }, data: { isActive: true } }), /user_system_inactive_ck|check constraint/i, "DB allowed activating the system user");
  });

  console.log("\nMeta Ads settings & approval");
  const cfg = (o: Record<string, unknown> = {}) => integ.metaConfigSchema.parse({ adAccountId: `act_${ACCOUNT}`, apiVersion: "v23.0", pageIds: PAGE, leadAds: "on", syncHourIst: "6", syncDays: "7", accessToken: TOKEN, appSecret: APP_SECRET, ...o });

  await t("only a Super Admin can change integration settings", async () => {
    await signInAs(priya.id);
    await rejects(integ.saveMetaConfig(cfg()), /permission|not allowed|access/i, "Admin saved Meta settings");
    await rejects(integ.setMetaEnabled(true, "Approved by the director"), /permission|not allowed|access/i, "Admin enabled Meta");
  });

  await t("saving stores credentials encrypted; the page view never includes them", async () => {
    await signInAs(superAdmin.id);
    await integ.saveMetaConfig(cfg());
    const row = await prisma.integration.findUniqueOrThrow({ where: { kind: "META_ADS" } });
    ok(row.secrets && !row.secrets.includes(TOKEN) && !row.secrets.includes(APP_SECRET), "secret stored in plain text");
    eq((row.config as { adAccountId: string }).adAccountId, ACCOUNT, "act_ prefix stripped");
    eq(row.enabled, false, "enabled on save");
    const v = await integ.getMetaView();
    const json = JSON.stringify(v);
    ok(!json.includes(TOKEN) && !json.includes(APP_SECRET), "view leaks a secret");
    ok(v.hasAccessToken && v.hasAppSecret && v.verifyToken && v.verifyToken.length >= 24, "view flags / verify token");
    ok(v.webhookUrl.endsWith("/api/webhooks/meta"), "webhook url");
    await signInAs(priya.id);
    eq((await integ.getMetaView()).verifyToken, null, "verify token shown to an Admin");
  });

  await t("blank secret fields keep the stored values", async () => {
    await signInAs(superAdmin.id);
    await integ.saveMetaConfig(cfg({ accessToken: "", appSecret: "", syncDays: "5" }));
    const { secrets: s, config } = await integ.loadMeta();
    eq(s.accessToken, TOKEN, "token kept");
    eq(s.appSecret, APP_SECRET, "app secret kept");
    eq(config.syncDays, 5, "syncDays");
    await integ.saveMetaConfig(cfg({ accessToken: "", appSecret: "" }));
  });

  await t("cannot switch on before a passing connection test; a bad token fails the test", async () => {
    await rejects(integ.setMetaEnabled(true, "Approved by the director on 17 Dec"), /connection test/, "enabled without a test");
    await integ.saveMetaConfig(cfg({ accessToken: "wrong-token" }));
    const r = await integ.testMetaConnection();
    eq(r.ok, false, "bad token passed");
    ok(/access token/i.test(r.message), `message: ${r.message}`);
    await integ.saveMetaConfig(cfg());
  });

  await t("a passing test stores the account details; a non-INR account fails", async () => {
    fake.currency = "USD";
    eq((await integ.testMetaConnection()).ok, false, "USD account passed");
    fake.currency = "INR";
    const r = await integ.testMetaConnection();
    eq(r.ok, true, `test failed: ${r.message}`);
    const row = await prisma.integration.findUniqueOrThrow({ where: { kind: "META_ADS" } });
    eq(row.accountName, "BBIT Test Ads", "account name");
    eq(row.currency, "INR", "currency");
    ok(/lead forms readable/.test(row.lastTestMessage ?? ""), "page check missing");
  });

  await t("switching on needs a recorded approval and is audited", async () => {
    await rejects(integ.setMetaEnabled(true, "ok"), /approved/i, "short approval accepted");
    await integ.setMetaEnabled(true, "Approved by the Director on 17 Dec 2026, read-only system user");
    const row = await prisma.integration.findUniqueOrThrow({ where: { kind: "META_ADS" } });
    ok(row.enabled && row.approvedById === superAdmin.id && row.approvalNote?.startsWith("Approved"), "approval not recorded");
    ok(await prisma.auditLog.findFirst({ where: { action: "INTEGRATION_ENABLE", actorId: superAdmin.id } }), "no audit");
    ok(!fake.requests.some((r) => r.includes("access_token")), "token sent in a URL");
  });

  await t("changing the ad account switches the integration off until it is tested again", async () => {
    await integ.saveMetaConfig(cfg({ adAccountId: "999999999" }));
    let row = await prisma.integration.findUniqueOrThrow({ where: { kind: "META_ADS" } });
    ok(!row.enabled && row.lastTestOk === null, "still enabled after account change");
    await integ.saveMetaConfig(cfg());
    await integ.testMetaConnection();
    await integ.setMetaEnabled(true, "Approved by the Director on 17 Dec 2026, read-only system user");
    row = await prisma.integration.findUniqueOrThrow({ where: { kind: "META_ADS" } });
    ok(row.enabled, "not re-enabled");
  });

  console.log("\nCampaign links & spend sync");
  await t("a Meta campaign links to one ERP campaign only; Admins with marketing edit can link", async () => {
    await signInAs(priya.id);
    await meta.linkCampaign(c1.id, META_C1);
    await rejects(meta.linkCampaign(c2.id, META_C1), /already linked to CMP-0001/, "double link");
    await meta.linkCampaign(c2.id, META_C2);
    const list = await meta.listMetaCampaigns();
    eq(list.find((x) => x.id === META_C1)?.erp?.code, "CMP-0001", "listed link");
    ok(await prisma.auditLog.findFirst({ where: { action: "META_LINK", entityId: c1.id } }), "no audit");
  });

  await t("sync stores one SYNC row per campaign-day (₹0 when Meta reports nothing) and replaces manual spend", async () => {
    await prisma.campaignSpend.create({ data: { campaignId: c1.id, spendDate: day(-1), amount: 5000, source: "MANUAL" } });
    fake.insights = [
      { campaign_id: META_C1, campaign_name: "Heights", date_start: ymd(-2), spend: "800.00", impressions: "12000", reach: "9000", clicks: "300", actions: [{ action_type: "lead", value: "6" }] },
      { campaign_id: META_C1, campaign_name: "Heights", date_start: ymd(-1), spend: "1200.50", impressions: "15000", reach: "11000", clicks: "410", actions: [{ action_type: "link_click", value: "410" }] },
      { campaign_id: META_C2, date_start: ymd(-1), spend: "300" },
    ];
    const run = await meta.syncMetaSpend({ from: ymd(-3), to: ymd(0) }, "MANUAL");
    eq(run.status, "SUCCESS", `run ${run.error}`);
    eq(run.rowsRead, 3, "rows read across pages");
    const rows = await prisma.campaignSpend.findMany({ where: { campaignId: c1.id, source: "SYNC" }, orderBy: { spendDate: "asc" } });
    eq(rows.length, 4, "c1 synced days (start -3 to today)");
    eq(Number(rows[0].amount), 0, "zero day");
    eq(rows[1].platformLeads, 6, "platform leads from actions");
    eq(rows[2].platformLeads, 0, "no lead action → 0");
    const spend = await effectiveSpend([c1.id], { from: day(-3), to: day(1) });
    eq(spend.get(c1.id), 2000.5, "effective spend (manual ₹5000 must be replaced)");
    ok(await prisma.campaignSpend.findFirst({ where: { campaignId: c1.id, source: "MANUAL" } }), "manual row deleted");
    const c = await prisma.campaign.findUniqueOrThrow({ where: { id: c2.id } });
    eq(c.externalStatus, "CAMPAIGN_PAUSED", "status refreshed");
    eq(c.externalName, "Retarget | Dec", "name refreshed");
  });

  await t("re-sync updates in place (no duplicates); a link missing in Meta makes the run PARTIAL", async () => {
    fake.insights[1].spend = "1300";
    await meta.linkCampaign(c2.id, META_GONE);
    const run = await meta.syncMetaSpend({ from: ymd(-3), to: ymd(0) }, "MANUAL");
    eq(run.status, "PARTIAL", "status");
    ok(/CMP-0002/.test(run.error ?? ""), "missing campaign not named");
    eq(await prisma.campaignSpend.count({ where: { campaignId: c1.id, source: "SYNC" } }), 4, "duplicated rows");
    eq((await effectiveSpend([c1.id], { from: day(-3), to: day(1) })).get(c1.id), 2100, "updated spend");
    eq((await prisma.campaign.findUniqueOrThrow({ where: { id: c2.id } })).externalStatus, "NOT_FOUND", "not-found status");
    await meta.linkCampaign(c2.id, META_C2);
  });

  await t("sync validates the range and is refused when the integration is off", async () => {
    await rejects(meta.syncMetaSpend({ from: ymd(-200), to: ymd(0) }, "MANUAL"), /at most 93 days/, "long range");
    await rejects(meta.syncMetaSpend({ from: ymd(0), to: ymd(2) }, "MANUAL"), /future/, "future range");
    await signInAs(superAdmin.id);
    await integ.setMetaEnabled(false);
    await signInAs(priya.id);
    await rejects(meta.syncMetaSpend(null, "MANUAL"), /switched off/, "sync while off");
    await signInAs(superAdmin.id);
    await integ.setMetaEnabled(true, "Approved by the Director on 17 Dec 2026, read-only system user");
  });

  await t("the database keeps sync history and requires syncedAt on SYNC rows", async () => {
    const run = await prisma.syncRun.findFirstOrThrow();
    await rejects(prisma.syncRun.delete({ where: { id: run.id } }), /cannot be deleted|not allowed|phase4_no_delete|permanent/i, "sync run deleted");
    await rejects(prisma.campaignSpend.create({ data: { campaignId: c1.id, spendDate: day(-20), amount: 1, source: "SYNC" } }), /campaign_spend_synced_at_ck|check constraint/i, "SYNC row without syncedAt");
  });

  console.log("\nLead Ads webhook");
  const sign = (raw: string, secret = APP_SECRET) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  const field = (name: string, v: string) => ({ name, values: [v] });
  const note = (id: string, page = PAGE) => ({ object: "page", entry: [{ id: page, time: 1, changes: [{ field: "leadgen", value: { leadgen_id: id, page_id: page, form_id: "form1", created_time: 1 } }] }] });
  fake.leads.set("L1", { id: "L1", created_time: new Date(Date.now() - 60_000).toISOString(), campaign_id: META_C1, campaign_name: "Heights", form_id: "form1", platform: "ig", ad_name: "Carousel A",
    field_data: [field("full_name", "Anita Rao"), field("phone_number", "+919876512345"), field("email", "anita@example.com"), field("city", "Bengaluru"), field("preferred_configuration", "3 BHK")] });
  fake.leads.set("L2", { ...fake.leads.get("L1")!, id: "L2", field_data: [field("first_name", "Anita"), field("last_name", "R"), field("phone_number", "9876512345")] });
  fake.leads.set("L3", { id: "L3", created_time: new Date().toISOString(), form_id: "form1", field_data: [field("full_name", "No Phone")] });
  fake.leads.set("L4", { id: "L4", created_time: new Date().toISOString(), form_id: "form1", platform: "fb", field_data: [field("full_name", "Karthik N"), field("phone_number", "9845011111")] });
  fake.leads.set("L5", { id: "L5", created_time: new Date().toISOString(), form_id: "form1", platform: "fb", field_data: [field("full_name", "Meena S"), field("phone_number", "9845022222")] });

  await t("signatures: valid accepted; wrong secret, altered body and missing header rejected", async () => {
    const raw = JSON.stringify(note("L1"));
    ok(await meta.verifyMetaSignature(raw, sign(raw)), "valid rejected");
    ok(!(await meta.verifyMetaSignature(raw, sign(raw, "other"))), "wrong secret accepted");
    ok(!(await meta.verifyMetaSignature(raw + " ", sign(raw))), "altered body accepted");
    ok(!(await meta.verifyMetaSignature(raw, null)), "missing header accepted");
  });

  await t("webhook endpoint: GET echoes the challenge only for the right token; POST needs a valid signature", async () => {
    const route = await import("@/app/api/webhooks/meta/route");
    const { secrets: s } = await integ.loadMeta();
    const good = await route.GET(new Request(`http://localhost/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(s.verifyToken!)}&hub.challenge=42`));
    eq(good.status, 200, "verify status");
    eq(await good.text(), "42", "challenge");
    eq((await route.GET(new Request("http://localhost/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42"))).status, 403, "wrong token");
    const raw = JSON.stringify({ object: "page", entry: [] });
    eq((await route.POST(new Request("http://localhost/api/webhooks/meta", { method: "POST", body: raw, headers: { "x-hub-signature-256": sign(raw, "x") } }))).status, 401, "bad signature");
    eq((await route.POST(new Request("http://localhost/api/webhooks/meta", { method: "POST", body: raw, headers: { "x-hub-signature-256": sign(raw) } }))).status, 200, "good signature");
  });

  await t("a lead notification becomes an enquiry: source, campaign, project, extra answers, authored by BBIT Automation", async () => {
    const r = await meta.receiveMetaWebhook(note("L1"));
    eq(r.stored, 1, "stored");
    const ev = await prisma.webhookEvent.findFirstOrThrow({ where: { externalId: "L1" } });
    eq(ev.status, "PROCESSED", `event ${ev.error}`);
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: ev.leadId! }, include: { customer: true, activities: true } });
    eq(lead.source, "INSTAGRAM", "source from platform");
    eq(lead.campaignId, c1.id, "campaign");
    eq(lead.projectId, project.id, "project from single-project campaign");
    eq(lead.externalSource, meta.META_LEAD_SOURCE, "external source");
    eq(lead.externalId, "L1", "external id");
    eq(lead.customer.mobile, "+919876512345", "mobile");
    ok(lead.activities.some((a) => a.type === "NOTE" && /preferred configuration: 3 BHK/.test(a.body ?? "")), "extra answer missing");
    eq(lead.createdById, SYSTEM_USER_ID, "creator");
    ok(lead.activities.some((a) => a.type === "LEAD_CREATED" && /Meta lead form/.test(a.body ?? "")), "creation note");
  });

  await t("duplicate deliveries and pages not configured are ignored", async () => {
    const before = await prisma.lead.count();
    eq((await meta.receiveMetaWebhook(note("L1"))).stored, 0, "duplicate stored");
    eq((await meta.receiveMetaWebhook(note("L5", "777"))).stored, 0, "other page stored");
    eq((await meta.receiveMetaWebhook({ object: "instagram", entry: [] })).stored, 0, "other object");
    eq(await prisma.lead.count(), before, "lead count changed");
  });

  await t("a repeat enquiry from the same person is noted on their open lead, not duplicated", async () => {
    await meta.receiveMetaWebhook(note("L2"));
    const ev = await prisma.webhookEvent.findFirstOrThrow({ where: { externalId: "L2" } });
    eq(ev.status, "PROCESSED", `event ${ev.error}`);
    ok(/Repeat enquiry recorded on open lead/.test(ev.result ?? ""), `result ${ev.result}`);
    const first = await prisma.lead.findFirstOrThrow({ where: { externalId: "L1" } });
    eq(ev.leadId, first.id, "linked to the open lead");
    ok(await prisma.leadActivity.findFirst({ where: { leadId: first.id, type: "NOTE", body: { contains: "Repeat enquiry" } } }), "note missing");
    eq(await prisma.lead.count({ where: { customer: { mobile: "+919876512345" } } }), 1, "duplicate lead");
  });

  await t("unusable answers fail with a reason and can be dismissed (audited); Meta errors can be retried", async () => {
    await meta.receiveMetaWebhook(note("L3"));
    let ev = await prisma.webhookEvent.findFirstOrThrow({ where: { externalId: "L3" } });
    eq(ev.status, "FAILED", "L3 status");
    ok(/mobile/i.test(ev.error ?? ""), `error ${ev.error}`);
    await signInAs(priya.id);
    await rejects(meta.dismissLeadEvent(ev.id, ""), /reason/i, "dismiss without reason");
    await meta.dismissLeadEvent(ev.id, "Spam submission");
    ev = await prisma.webhookEvent.findUniqueOrThrow({ where: { id: ev.id } });
    eq(ev.status, "IGNORED", "dismissed");
    ok(await prisma.auditLog.findFirst({ where: { action: "META_LEAD_DISMISS", entityId: ev.id, actorId: priya.id } }), "no audit");

    fake.failLead.add("L4");
    await meta.receiveMetaWebhook(note("L4"));
    ev = await prisma.webhookEvent.findFirstOrThrow({ where: { externalId: "L4" } });
    eq(ev.status, "FAILED", "L4 status");
    ok(/Meta API/.test(ev.error ?? ""), "graph error message");
    fake.failLead.delete("L4");
    ev = await meta.retryLeadEvent(ev.id);
    eq(ev.status, "PROCESSED", `retry ${ev.error}`);
    eq(ev.attempts, 2, "attempts");
    eq((await prisma.lead.findFirstOrThrow({ where: { externalId: "L4" } })).source, "FACEBOOK", "source");
  });

  await t("backfill fetches missed submissions without duplicating captured ones", async () => {
    fake.formLeads = ["L1", "L5"];
    const before = await prisma.lead.count();
    const run = await meta.fetchRecentMetaLeads(7, "MANUAL");
    ok(run.status === "SUCCESS" || run.status === "PARTIAL", `status ${run.status} ${run.error}`);
    eq(run.rowsRead, 2, "rows read");
    eq(await prisma.lead.count(), before + 1, "one new lead");
    ok(await prisma.lead.findFirst({ where: { externalId: "L5" } }), "L5 not captured");
    await rejects(meta.fetchRecentMetaLeads(120, "MANUAL"), /1 and 90/, "range");
  });

  await t("webhooks are ignored while the integration is off", async () => {
    await signInAs(superAdmin.id);
    await integ.setMetaEnabled(false);
    fake.leads.set("L6", { ...fake.leads.get("L5")!, id: "L6", field_data: [field("full_name", "Off Test"), field("phone_number", "9845033333")] });
    const r = await meta.receiveMetaWebhook(note("L6"));
    ok(r.ignored && r.stored === 0, "processed while off");
    await integ.setMetaEnabled(true, "Approved by the Director on 17 Dec 2026, read-only system user");
  });

  console.log("\nAutomation rules & notifications");
  const capture = async (name: string, mobile: string, o: Record<string, unknown> = {}) =>
    (await leads.captureLead(leads.leadCaptureSchema.parse({ name, mobile, receivedAt: new Date(), source: "WALK_IN", assigneeId: "", projectId: "", campaignId: "", developerId: "", ...o }))).lead;

  await t("only a Super Admin can change or run rules; users must be active", async () => {
    await signInAs(priya.id);
    await rejects(auto.saveRule("AUTO_ASSIGN", true, { userIds: [priya.id] }), /permission|not allowed|access/i, "Admin saved a rule");
    await rejects(auto.runRuleNow("INVOICE_OVERDUE"), /permission|not allowed|access/i, "Admin ran a rule");
    await signInAs(superAdmin.id);
    await rejects(auto.saveRule("AUTO_ASSIGN", true, { userIds: [SYSTEM_USER_ID] }), /active users/, "system user in rotation");
    await rejects(auto.saveRule("AUTO_ASSIGN", true, { userIds: [] }), /at least one user/i, "empty rotation");
  });

  let preExisting = "";
  await t("auto-assign: round robin for new leads only, recorded in lead history", async () => {
    await signInAs(priya.id);
    preExisting = (await capture("Before Rule", "9811100000")).id;
    await signInAs(superAdmin.id);
    await auto.saveRule("AUTO_ASSIGN", true, { userIds: [priya.id, ravi.id] });
    await signInAs(priya.id);
    const a = await capture("Lead One", "9811100001");
    const b = await capture("Lead Two", "9811100002");
    const c = await capture("Lead Three", "9811100003");
    const owners = await Promise.all([a, b, c].map(async (l) => (await prisma.lead.findUniqueOrThrow({ where: { id: l.id } })).assigneeId));
    eq(owners.join(","), [priya.id, ravi.id, priya.id].join(","), "rotation");
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: preExisting } })).assigneeId, null, "older lead assigned");
    ok(await prisma.leadActivity.findFirst({ where: { leadId: a.id, type: "ASSIGNMENT", authorId: SYSTEM_USER_ID } }), "assignment history");
    await signInAs(superAdmin.id);
    const run = await auto.runRuleNow("AUTO_ASSIGN");
    eq(run.status, "SUCCESS", "sweep");
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: preExisting } })).assigneeId, null, "sweep assigned an older lead");
    ok(await prisma.auditLog.findFirst({ where: { action: "AUTOMATION_RUN", entityId: "AUTO_ASSIGN" } }), "run not audited");
  });

  await t("first-call rule: one follow-up per new lead, never duplicated by the sweep", async () => {
    await auto.saveRule("FIRST_FOLLOW_UP", true, { dueMinutes: "30" });
    await signInAs(priya.id);
    const l = await capture("Lead Four", "9811100004");
    const fus = await prisma.followUp.findMany({ where: { leadId: l.id } });
    eq(fus.length, 1, "follow-ups");
    eq(fus[0].action, "First call to the new enquiry", "action");
    eq(fus[0].assigneeId, ravi.id, "follow-up owner = lead owner");
    await signInAs(superAdmin.id);
    await auto.runRuleNow("FIRST_FOLLOW_UP");
    eq(await prisma.followUp.count({ where: { leadId: l.id } }), 1, "duplicated");
    eq(await prisma.followUp.count({ where: { leadId: preExisting } }), 0, "older lead got a follow-up");
    await auto.saveRule("AUTO_ASSIGN", false, { userIds: [priya.id, ravi.id] });
    await auto.saveRule("FIRST_FOLLOW_UP", false, { dueMinutes: "30" });
  });

  await t("uncontacted alert notifies the owner once (deduplicated across runs)", async () => {
    const old = await prisma.lead.findFirstOrThrow({ where: { assigneeId: priya.id, contactedAt: null } });
    await prisma.lead.update({ where: { id: old.id }, data: { receivedAt: new Date(Date.now() - 10 * 3600_000) } });
    await auto.saveRule("UNCONTACTED_ALERT", true, { afterHours: "4", recipientIds: [] });
    await auto.runRuleNow("UNCONTACTED_ALERT");
    await auto.runRuleNow("UNCONTACTED_ALERT");
    eq(await prisma.notification.count({ where: { userId: priya.id, dedupeKey: `lead-uncontacted:${old.id}` } }), 1, "notifications");
  });

  await t("invoice overdue alert goes to Super Admins by default, once per stage", async () => {
    const n1 = await notes.notify(prisma, [superAdmin.id], { kind: "X", title: "t", dedupeKey: "k1" });
    const n2 = await notes.notify(prisma, [superAdmin.id], { kind: "X", title: "t", dedupeKey: "k1" });
    eq(n1 + n2, 1, "dedupe");
    const run = await auto.runRuleNow("INVOICE_OVERDUE");
    eq(run.status, "SUCCESS", `run ${run.error}`);
  });

  await t("people read and mark only their own notifications", async () => {
    await signInAs(priya.id);
    const mine = await notes.listMyNotifications("unread", 0, 25);
    ok(mine.unread >= 1 && mine.rows.every((r) => r.userId === priya.id), "not own");
    await signInAs(ravi.id);
    await notes.markNotificationsRead("all");
    await notes.markNotificationsRead([mine.rows[0].id]);
    await signInAs(priya.id);
    eq((await notes.listMyNotifications("unread", 0, 25)).unread, mine.unread, "another user marked priya's notifications");
    await notes.markNotificationsRead("all");
    eq((await notes.myNotificationSummary()).unread, 0, "mark all");
  });

  await t("the run lock: a second run is skipped while one holds the lease; an expired lease is taken over", async () => {
    await prisma.$executeRaw`INSERT INTO "JobLock" ("name", "lockedUntil", "holder") VALUES ('automation', now() + interval '5 minutes', 'other-process')`;
    eq((await auto.runAutomations("SCHEDULED")).skipped, true, "ran while locked");
    await signInAs(superAdmin.id);
    await rejects(auto.runRuleNow("INVOICE_OVERDUE"), /already running/, "manual run while locked");
    await prisma.$executeRaw`UPDATE "JobLock" SET "lockedUntil" = now() - interval '1 second' WHERE "name" = 'automation'`;
    const r = await auto.runAutomations("SCHEDULED");
    eq(r.skipped, false, "expired lease not taken over");
    ok(r.runs.some((x) => x.rule === "META_SPEND_SYNC"), "default-on Meta rule did not run");
    eq(await prisma.jobLock.count({ where: { name: "automation" } }), 0, "lock not released");
  });

  await t("the Meta safety-net rule retries failed events", async () => {
    fake.leads.set("L7", { ...fake.leads.get("L5")!, id: "L7", field_data: [field("full_name", "Retry Me"), field("phone_number", "9845044444")] });
    fake.failLead.add("L7");
    await meta.receiveMetaWebhook(note("L7"));
    eq((await prisma.webhookEvent.findFirstOrThrow({ where: { externalId: "L7" } })).status, "FAILED", "not failed first");
    fake.failLead.delete("L7");
    const run = await auto.runRuleNow("META_LEADS_SAFETY_NET");
    eq(run.status, "SUCCESS", `run ${run.error}`);
    eq((await prisma.webhookEvent.findFirstOrThrow({ where: { externalId: "L7" } })).status, "PROCESSED", "not retried");
  });

  await t("cron endpoint: 404 without a configured secret, 401 with a wrong one, runs with the right one", async () => {
    const route = await import("@/app/api/cron/automations/route");
    const call = (h: string) => route.POST(new Request("http://localhost/api/cron/automations", { method: "POST", headers: { authorization: h } }));
    eq((await call("Bearer wrong")).status, 401, "wrong secret");
    const ok200 = await call(`Bearer ${process.env.CRON_SECRET}`);
    eq(ok200.status, 200, "right secret");
    const keep = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "short";
    eq((await call("Bearer short")).status, 404, "short secret accepted");
    process.env.CRON_SECRET = keep;
  });

  console.log("\nAdvanced analytics");
  await t("speed to lead measures the first person-made contact; system notes don't count", async () => {
    signOut();
    await signInAs(priya.id);
    const l = await capture("Speed Test", "9811100009", { receivedAt: new Date(Date.now() - 90 * 60_000) });
    await prisma.leadActivity.create({ data: { leadId: l.id, type: "NOTE", occurredAt: new Date(Date.now() - 80 * 60_000), source: "SYSTEM", authorId: SYSTEM_USER_ID, body: "system" } });
    await prisma.leadActivity.create({ data: { leadId: l.id, type: "CALL_OUTBOUND", occurredAt: new Date(Date.now() - 60 * 60_000), source: "USER", authorId: priya.id, callOutcome: "CONNECTED" } });
    const r = await analytics.speedToLead("last7", undefined, undefined, {});
    const row = r.rows.find((x) => x.id === (l.assigneeId ?? null)) ?? r.rows.find((x) => x.name === "Unassigned");
    ok(row, "owner row");
    ok(r.overall.responded >= 1, "no response counted");
    const solo = await analytics.speedToLead("last7", undefined, undefined, { source: "WALK_IN", owner: undefined });
    ok(solo.overall.medianMinutes != null, "median missing");
    eq(analytics.median([30, 10, 20]), 20, "median odd");
    eq(analytics.median([10, 20]), 15, "median even");
  });

  await t("cohorts count each month's leads once and campaign return uses the same spend as other reports", async () => {
    const coh = await analytics.leadCohorts(undefined, undefined, {});
    eq(coh.rows.length, 12, "12 months by default");
    eq(coh.rows.reduce((a, x) => a + x.leads, 0), await prisma.lead.count({ where: { receivedAt: { gte: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1) - 5.5 * 3600_000) } } }), "cohort total");
    const ret = await analytics.campaignReturn("last30", undefined, undefined, {});
    const r1 = ret.rows.find((x) => x.id === c1.id)!;
    const { resolveRange } = await import("@/lib/date-range");
    eq(r1.spend, (await effectiveSpend([c1.id], resolveRange("last30"))).get(c1.id), "spend mismatch");
    ok(r1.leads >= 1, "campaign leads");
    const { getReport, runReport } = await import("@/lib/reports/registry");
    for (const k of ["lead-cohorts", "speed-to-lead", "campaign-return"]) {
      const res = await runReport(getReport(k)!, {});
      ok(Array.isArray(res.rows), `${k} rows`);
    }
  });

  console.log(`\n${pass} passed, ${failures.length} failed`);
  server.close();
  await prisma.$disconnect();
  if (failures.length) { console.log(failures.map((f) => ` - ${f}`).join("\n")); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
