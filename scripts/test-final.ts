/**
 * Final phase acceptance tests: policies (drafts, publishing, versions fixed once published, review, withdrawal,
 * archiving), who sees what, policy attachments, the document register (visibility, filters, expiry details), the two
 * alert rules, the exports and the database rules behind them.
 *   npm run test:final      (local PostgreSQL must be running: npm run db:start)
 */
import { execSync } from "node:child_process";

const TEST_DB = (process.env.DATABASE_URL ?? "postgresql://bbit:bbit_local_dev@localhost:5433/bbit_erp").replace(/\/bbit_erp(\?|$)/, "/bbit_erp_test$1");
if (!TEST_DB.includes("bbit_erp_test")) throw new Error("Refusing to run: test database URL must point at bbit_erp_test");
process.env.DATABASE_URL = TEST_DB;
process.env.STORAGE_DIR = "./.test-storage";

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

async function main() {
  await freshTestDb();
  const { prisma } = await import("@/lib/db");
  const auth = await import("@/lib/auth");
  const { testCookies } = await import("./test/next-headers-mock");
  const pol = await import("@/lib/services/policies");
  const reg = await import("@/lib/services/document-register");
  const docs = await import("@/lib/services/documents");
  const auto = await import("@/lib/services/automation");
  const { istToday } = await import("@/lib/format");

  const signInAs = async (userId: string) => { testCookies.clear(); await auth.createSession(userId); };
  const D = 86400_000;
  const today = istToday();
  const day = (o: number) => new Date(today.getTime() + o * D);
  const ymd = (o: number) => day(o).toISOString().slice(0, 10);
  const pw = await auth.hashPassword("TestPass1234");
  const PERM = /permission|not allowed|access/i;

  const sup = await prisma.user.create({ data: { name: "Test Super", email: "super@test.local", role: "SUPER_ADMIN", passwordHash: pw } });
  const adm = await prisma.user.create({ data: { name: "Asha Admin", email: "asha@test.local", role: "ADMIN", passwordHash: pw } });
  const dev = await prisma.developer.create({ data: { code: "DEV-0001", companyName: "Sunrise Builders", contactPerson: "A", mobile: "+919800000001", city: "Bengaluru", status: "ACTIVE", agreementExpiryDate: day(200) } });
  const proj = await prisma.project.create({ data: { code: "PRJ-0001", projectCode: "P1", developerId: dev.id, name: "Sunrise Heights", projectType: "APARTMENTS", address: "A", locality: "Whitefield", city: "Bengaluru", pinCode: "560066", mapsUrl: "https://maps.google.com/?q=1,2", status: "ACTIVE" } });
  const pdf = (name: string) => new File([Buffer.from("%PDF-1.4\n% test\n")], name, { type: "application/pdf" });
  const text = "1. Purpose\nThis policy explains how customer phone numbers may be used.\n\n2. Rules\n- Only for the enquiry they gave them for.";

  console.log("\nPolicies: permissions & drafts");
  await t("Admins cannot create, edit or publish policies", async () => {
    await signInAs(adm.id);
    await rejects(pol.createPolicy(pol.newPolicySchema.parse({ title: "X policy", category: "HR", body: text })), PERM, "Admin created");
  });

  let p1 = "";
  await t("a new policy starts as draft v1 with a code; validation catches short text and bad intervals", async () => {
    await signInAs(sup.id);
    ok(!pol.newPolicySchema.safeParse({ title: "Short", category: "HR", body: "too short" }).success, "short body accepted");
    ok(!pol.newPolicySchema.safeParse({ title: "Interval", category: "HR", body: text, reviewIntervalMonths: "0" }).success, "0-month interval accepted");
    const p = await pol.createPolicy(pol.newPolicySchema.parse({ title: "Customer data handling", category: "DATA_PROTECTION", body: text, ownerId: adm.id, reviewIntervalMonths: "12", description: "How we use customer details" }));
    p1 = p.id;
    eq(p.code, "POL-0001", "code");
    const v = await prisma.policyVersion.findMany({ where: { policyId: p.id } });
    eq(v.length, 1, "versions"); eq(v[0].status, "DRAFT", "status"); eq(v[0].version, 1, "number");
    ok(await prisma.auditLog.findFirst({ where: { entity: "Policy", entityId: p.id, action: "CREATE" } }), "no audit");
  });

  await t("drafts are hidden from people who cannot edit policies", async () => {
    await signInAs(adm.id);
    const l = await pol.listPolicies({ view: "all", skip: 0, take: 25 });
    eq(l.total, 0, "Admin sees an unpublished policy");
    eq(l.editor, false, "Admin is editor");
    await rejects(pol.getPolicy(p1), /not found/i, "Admin opened a draft-only policy");
    await signInAs(sup.id);
    eq((await pol.listPolicies({ view: "drafts", skip: 0, take: 25 })).total, 1, "Super Admin drafts");
  });

  let v1Doc = "";
  await t("files attach only to drafts and draft files are not downloadable by readers", async () => {
    const v1 = await prisma.policyVersion.findFirstOrThrow({ where: { policyId: p1 } });
    v1Doc = (await docs.uploadDocument({ policyVersionId: v1.id }, "POLICY", pdf("consent-form.pdf"))).id;
    await rejects(docs.uploadDocument({ developerId: dev.id }, "POLICY", pdf("x.pdf")), /policy draft/, "POLICY kind on a developer");
    await signInAs(adm.id);
    await rejects(docs.getDocumentForDownload(v1Doc), PERM, "Admin downloaded a draft attachment");
    await signInAs(sup.id);
    ok(await docs.getDocumentForDownload(v1Doc), "Super Admin download");
  });

  console.log("\nPublishing & versions");
  await t("publishing v1 sets the effective date, a default review date from the interval, and is audited", async () => {
    await signInAs(adm.id);
    const v1 = await prisma.policyVersion.findFirstOrThrow({ where: { policyId: p1 } });
    await rejects(pol.publishDraft(v1.id, pol.publishSchema.parse({ effectiveFrom: ymd(0) })), PERM, "Admin published");
    await signInAs(sup.id);
    await rejects(pol.publishDraft(v1.id, pol.publishSchema.parse({ effectiveFrom: ymd(0), reviewDue: ymd(-1) })), /on or after/, "review before effective");
    const u = await pol.publishDraft(v1.id, pol.publishSchema.parse({ effectiveFrom: ymd(0) }));
    eq(u.status, "PUBLISHED", "status");
    eq(u.reviewDue?.toISOString().slice(0, 10), new Date(Date.UTC(today.getUTCFullYear() + 1, today.getUTCMonth(), today.getUTCDate())).toISOString().slice(0, 10), "default review in 12 months");
    eq(u.publishedById, sup.id, "publisher");
    ok(await prisma.auditLog.findFirst({ where: { action: "POLICY_PUBLISH", entityId: p1 } }), "no audit");
  });

  await t("readers now see the policy and can download its published attachment, which can no longer be removed", async () => {
    await signInAs(adm.id);
    const g = await pol.getPolicy(p1);
    eq(g.policy.versions.length, 1, "versions visible");
    eq(g.editor, false, "editor");
    ok(await docs.getDocumentForDownload(v1Doc), "Admin download after publishing");
    await signInAs(sup.id);
    await rejects(docs.archiveDocument(v1Doc), /published policy/, "published attachment removed");
    const v1 = await prisma.policyVersion.findFirstOrThrow({ where: { policyId: p1 } });
    await rejects(docs.uploadDocument({ policyVersionId: v1.id }, "POLICY", pdf("late.pdf")), /only be attached to a draft/, "attached to published");
  });

  await t("the database fixes published wording, allows one published and one draft per policy, and never deletes", async () => {
    const v1 = await prisma.policyVersion.findFirstOrThrow({ where: { policyId: p1, version: 1 } });
    await rejects(prisma.policyVersion.update({ where: { id: v1.id }, data: { body: v1.body + " edited" } }), /cannot be changed/, "published body edited");
    await rejects(prisma.policyVersion.update({ where: { id: v1.id }, data: { status: "DRAFT", publishedAt: null, publishedById: null, effectiveFrom: null } }), /cannot be changed|cannot move/, "back to draft");
    await rejects(prisma.policyVersion.create({ data: { policyId: p1, version: 9, body: text, status: "PUBLISHED", publishedAt: new Date(), publishedById: sup.id, effectiveFrom: today } }), /policy_one_published|Unique constraint/i, "second published");
    await rejects(prisma.policyVersion.delete({ where: { id: v1.id } }), /cannot be deleted/, "version deleted");
    await rejects(prisma.policy.delete({ where: { id: p1 } }), /cannot be deleted/, "policy deleted");
    await rejects(prisma.document.create({ data: { kind: "POLICY", fileName: "x.pdf", mimeType: "application/pdf", sizeBytes: 1, storageKey: "x/1.pdf", developerId: dev.id } }), /document_policy_kind_ck|check constraint/i, "POLICY doc without version");
  });

  await t("a new version starts from the wording in force; one draft at a time; publishing needs a change note and supersedes v1", async () => {
    const d = await pol.startNewVersion(p1);
    eq(d.version, 2, "version");
    eq(d.body, text, "copied wording");
    await rejects(pol.startNewVersion(p1), /already has a draft/, "second draft");
    await rejects(pol.publishDraft(d.id, pol.publishSchema.parse({ effectiveFrom: ymd(1) })), /what changed/i, "published without change note");
    await pol.saveDraft(d.id, pol.draftSchema.parse({ body: text + "\n\n3. Retention\nDelete numbers of closed enquiries after 2 years.", changeNote: "Added a retention rule" }));
    await pol.publishDraft(d.id, pol.publishSchema.parse({ effectiveFrom: ymd(1), reviewDue: ymd(20) }));
    const vs = await prisma.policyVersion.findMany({ where: { policyId: p1 }, orderBy: { version: "asc" } });
    eq(vs.map((v) => v.status).join(","), "SUPERSEDED,PUBLISHED", "statuses");
    ok(vs[0].closedAt && vs[0].closedById === sup.id, "superseded not stamped");
    await rejects(pol.saveDraft(vs[1].id, pol.draftSchema.parse({ body: text })), /Only a draft/, "edited published via service");
  });

  await t("discarding a draft needs a reason and keeps it in history; the next draft takes the next number", async () => {
    const d = await pol.startNewVersion(p1);
    eq(d.version, 3, "v3");
    ok(!pol.reasonSchema.safeParse({ reason: "" }).success, "empty reason accepted");
    await pol.discardDraft(d.id, "Not needed after all");
    eq((await prisma.policyVersion.findUniqueOrThrow({ where: { id: d.id } })).status, "DISCARDED", "discarded");
    await rejects(prisma.policyVersion.update({ where: { id: d.id }, data: { status: "DRAFT", closedAt: null } }), /cannot move|cannot be changed/, "reopened discarded");
    const d4 = await pol.startNewVersion(p1);
    eq(d4.version, 4, "v4");
    await signInAs(adm.id);
    const g = await pol.getPolicy(p1);
    ok(g.policy.versions.every((v) => v.status !== "DRAFT" && v.status !== "DISCARDED"), "Admin sees drafts or discarded versions");
    await signInAs(sup.id);
    await pol.discardDraft(d4.id, "Clean up for the next tests");
  });

  console.log("\nReview, withdrawal & archive");
  await t("recording a review moves only the review date (future dates only) and is audited", async () => {
    const before = await prisma.policyVersion.findFirstOrThrow({ where: { policyId: p1, status: "PUBLISHED" } });
    await rejects(pol.markReviewed(p1, pol.reviewSchema.parse({ reviewDue: ymd(0) })), /future/, "past review date");
    await pol.markReviewed(p1, pol.reviewSchema.parse({ reviewDue: ymd(365), note: "Checked by legal" }));
    const after = await prisma.policyVersion.findUniqueOrThrow({ where: { id: before.id } });
    eq(after.reviewDue?.toISOString().slice(0, 10), ymd(365), "review date");
    eq(after.body, before.body, "body changed");
    ok(await prisma.auditLog.findFirst({ where: { action: "POLICY_REVIEW", entityId: p1, summary: { contains: "Checked by legal" } } }), "no audit");
    await signInAs(adm.id);
    await rejects(pol.markReviewed(p1, pol.reviewSchema.parse({ reviewDue: ymd(400) })), PERM, "Admin reviewed");
    await signInAs(sup.id);
  });

  await t("archiving needs the policy out of force; withdrawing keeps the history readable", async () => {
    await rejects(pol.setPolicyArchived(p1, true), /Withdraw/, "archived while in force");
    await pol.withdrawPolicy(p1, "Replaced by the group data policy");
    const vs = await prisma.policyVersion.findMany({ where: { policyId: p1, status: "PUBLISHED" } });
    eq(vs.length, 0, "still published");
    eq((await pol.listPolicies({ view: "withdrawn", skip: 0, take: 25 })).total, 1, "withdrawn view");
    await signInAs(adm.id);
    ok((await pol.getPolicy(p1)).policy.versions.some((v) => v.status === "WITHDRAWN"), "Admin can't read the withdrawn version");
    await signInAs(sup.id);
    await pol.setPolicyArchived(p1, true);
    eq((await pol.listPolicies({ view: "archived", skip: 0, take: 25 })).total, 1, "archived view");
    await rejects(pol.startNewVersion(p1), /Restore/, "new version on archived");
    await pol.setPolicyArchived(p1, false);
  });

  await t("the list counts and summary match the records", async () => {
    const p2 = await pol.createPolicy(pol.newPolicySchema.parse({ title: "Site visit safety", category: "OPERATIONS", body: text }));
    const v = await prisma.policyVersion.findFirstOrThrow({ where: { policyId: p2.id } });
    await pol.publishDraft(v.id, pol.publishSchema.parse({ effectiveFrom: ymd(-400), reviewDue: ymd(-5) }));
    const s = await pol.policySummary();
    eq(s.inForce, 1, "in force"); eq(s.overdue, 1, "overdue"); eq(s.drafts, 0, "drafts");
    const l = await pol.listPolicies({ view: "review", skip: 0, take: 25 });
    eq(l.total, 1, "review due view");
    eq((await pol.listPolicies({ view: "inforce", q: "safety", skip: 0, take: 25 })).total, 1, "search");
    eq((await pol.listPolicies({ view: "inforce", category: "HR", skip: 0, take: 25 })).total, 0, "category filter");
  });

  console.log("\nDocument register");
  const mk = (o: Record<string, unknown>) => prisma.document.create({ data: { fileName: "f.pdf", mimeType: "application/pdf", sizeBytes: 2048, storageKey: `t/${Math.random()}.pdf`, kind: "OTHER", uploadedById: sup.id, ...o } as never });
  const agreement = await mk({ kind: "AGREEMENT", fileName: "sunrise-agreement.pdf", developerId: dev.id });
  const approval = await mk({ kind: "APPROVAL", fileName: "rera.pdf", projectId: proj.id, expiryDate: day(10), reference: "PRM/KA/RERA/1251" });
  const old = await mk({ kind: "PRICE_LIST", fileName: "old-prices.pdf", projectId: proj.id, isArchived: true });
  const expired = await mk({ kind: "APPROVAL", fileName: "fire-noc.pdf", projectId: proj.id, expiryDate: day(-3) });

  await t("the register lists every current file with where it belongs; removed files only on request", async () => {
    await signInAs(adm.id);
    const r = await reg.listRegister({}, 0, 50);
    const ids = r.rows.map((x) => x.id);
    ok(ids.includes(agreement.id) && ids.includes(approval.id) && ids.includes(expired.id), "missing files");
    ok(!ids.includes(old.id), "removed file listed");
    ok(ids.includes(v1Doc), "published policy file missing");
    eq(reg.ownerOfRow(r.rows.find((x) => x.id === approval.id)!).href, `/projects/${proj.id}`, "owner link");
    ok((await reg.listRegister({ archived: "1" }, 0, 50)).rows.some((x) => x.id === old.id), "removed view");
  });

  await t("draft policy files never appear in the register for readers", async () => {
    await signInAs(sup.id);
    const d = await pol.startNewVersion(p1);
    const f = await docs.uploadDocument({ policyVersionId: d.id }, "POLICY", pdf("draft-annex.pdf"));
    ok((await reg.listRegister({}, 0, 50)).rows.some((x) => x.id === f.id), "Super Admin can't see draft file");
    await signInAs(adm.id);
    ok(!(await reg.listRegister({}, 0, 50)).rows.some((x) => x.id === f.id), "Admin sees a draft file");
    await signInAs(sup.id);
    await pol.discardDraft(d.id, "Test draft");
  });

  await t("expiry views, developer and type filters and the summary agree", async () => {
    await signInAs(adm.id);
    const has = async (f: Record<string, string>, id: string) => (await reg.listRegister(f, 0, 50)).rows.some((x) => x.id === id);
    ok(await has({ expiry: "expired" }, expired.id) && !(await has({ expiry: "expired" }, approval.id)), "expired view");
    ok(await has({ expiry: "30" }, approval.id) && !(await has({ expiry: "30" }, expired.id)), "30-day view");
    ok(await has({ expiry: "none" }, agreement.id), "no-expiry view");
    ok(await has({ developer: dev.id }, approval.id), "developer filter misses its project's files");
    ok(!(await has({ kind: "AGREEMENT" }, approval.id)), "type filter");
    ok(await has({ q: "PRM/KA" }, approval.id), "search by reference");
    const s = await reg.registerSummary();
    eq(s.expired, 1, "expired count"); eq(s.soon30, 1, "soon count"); eq(s.noExpiryAgreements, 1, "agreements without expiry");
  });

  await t("register details are saved with the record's edit permission and audited; policy files need policy rights", async () => {
    await signInAs(adm.id);
    await reg.updateRegisterEntry(agreement.id, reg.registerEntrySchema.parse({ title: "Channel partner agreement 2026", reference: "SB/CPA/26", expiryDate: ymd(200) }));
    const a = await prisma.document.findUniqueOrThrow({ where: { id: agreement.id } });
    eq(a.expiryDate?.toISOString().slice(0, 10), ymd(200), "expiry");
    eq(a.registerUpdatedById, adm.id, "updated by");
    ok(await prisma.auditLog.findFirst({ where: { action: "DOCUMENT_REGISTER", entityId: agreement.id, actorId: adm.id } }), "no audit");
    await rejects(reg.updateRegisterEntry(v1Doc, reg.registerEntrySchema.parse({ title: "x" })), PERM, "Admin edited a policy file");
    await rejects(reg.updateRegisterEntry(old.id, reg.registerEntrySchema.parse({ title: "x" })), /removed/, "edited a removed file");
    ok(!reg.registerEntrySchema.safeParse({ expiryDate: "not-a-date" }).success, "bad date accepted");
  });

  console.log("\nAlerts & exports");
  await t("document-expiry and policy-review rules notify once per stage", async () => {
    await signInAs(sup.id);
    await auto.saveRule("DOCUMENT_EXPIRY", true, { withinDays: "30", recipientIds: [] });
    await auto.saveRule("POLICY_REVIEW_DUE", true, { withinDays: "30", recipientIds: [] });
    await auto.runRuleNow("DOCUMENT_EXPIRY");
    await auto.runRuleNow("DOCUMENT_EXPIRY");
    const n = await prisma.notification.findMany({ where: { userId: sup.id, kind: { in: ["DOCUMENT_EXPIRING", "DOCUMENT_EXPIRED"] } } });
    eq(n.length, 2, "document notifications (rera soon + fire noc expired)");
    ok(n.every((x) => !x.href?.includes(".pdf")), "file name in a link");
    const r = await auto.runRuleNow("POLICY_REVIEW_DUE");
    eq(r.status, "SUCCESS", `run ${r.error}`);
    eq(await prisma.notification.count({ where: { kind: "POLICY_REVIEW_DUE" } }), 1, "policy review notifications (Super Admin; the owner is unset)");
  });

  await t("exports: Admins can export policies and the register; each export is audited", async () => {
    await signInAs(adm.id);
    const route = await import("@/app/api/export/[report]/route");
    for (const report of ["policies", "documents"]) {
      const res = await route.GET(new Request(`http://localhost/api/export/${report}?view=all`), { params: Promise.resolve({ report }) });
      eq(res.status, 200, `${report} status`);
      ok((await res.arrayBuffer()).byteLength > 1000, `${report} empty`);
      ok(await prisma.auditLog.findFirst({ where: { action: "EXPORT", entityId: report, actorId: adm.id } }), `${report} not audited`);
    }
  });

  console.log(`\n${pass} passed, ${failures.length} failed`);
  await prisma.$disconnect();
  if (failures.length) { console.log(failures.map((f) => ` - ${f}`).join("\n")); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
