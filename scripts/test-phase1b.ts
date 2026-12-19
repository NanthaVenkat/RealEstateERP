/**
 * Phase 1B acceptance tests: campaigns, spend, lead capture, CRM timeline, assignment, duplicates, legacy import.
 * Runs the real service layer against the scratch database bbit_erp_test (recreated on every run).
 *   npm run test:phase1b      (local PostgreSQL must be running: npm run db:start)
 */
import { execSync } from "node:child_process";
import ExcelJS from "exceljs";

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
async function rejects(p: Promise<unknown>, match: RegExp, msg: string) {
  try { await p; } catch (e) {
    const m = (e as Error).message;
    if (!match.test(m)) throw new Error(`${msg}: wrong error "${m.slice(0, 200)}"`);
    return;
  }
  throw new Error(`${msg}: expected rejection`);
}
async function xlsx(sheet: string, rows: unknown[][], name = "file.xlsx") {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  rows.forEach((r) => ws.addRow(r));
  const buf = await wb.xlsx.writeBuffer();
  return new File([buf as ArrayBuffer], name, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

async function main() {
  await freshTestDb();
  const { prisma } = await import("@/lib/db");
  const auth = await import("@/lib/auth");
  const { testCookies } = await import("./test/next-headers-mock");
  const camp = await import("@/lib/services/campaigns");
  const leads = await import("@/lib/services/leads");
  const imp = await import("@/lib/services/lead-import");
  const dash = await import("@/lib/services/dashboard");
  const { normaliseMobile } = await import("@/lib/phone");

  const signInAs = async (userId: string) => { testCookies.clear(); await auth.createSession(userId); };
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const istToday = camp.istDate();
  const daysAgo = (n: number) => new Date(istToday.getTime() - n * 86400_000);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const pw = await auth.hashPassword("TestPass1234");

  const superAdmin = await prisma.user.create({ data: { name: "Test Super", email: "super@test.local", role: "SUPER_ADMIN", passwordHash: pw } });
  const admin = await prisma.user.create({ data: { name: "Priya Caller", email: "priya@test.local", role: "ADMIN", passwordHash: pw } });
  const admin2 = await prisma.user.create({ data: { name: "Ravi Caller", email: "ravi@test.local", role: "ADMIN", passwordHash: pw } });
  const inactive = await prisma.user.create({ data: { name: "Gone User", email: "gone@test.local", role: "ADMIN", passwordHash: pw, isActive: false } });
  const dev = await prisma.developer.create({ data: { code: "DEV-0001", companyName: "Sunrise Builders", contactPerson: "A", mobile: "+919800000001", city: "Bengaluru", status: "ACTIVE" } });
  const mkProject = (code: string, name: string) => prisma.project.create({
    data: { code, projectCode: code, developerId: dev.id, name, projectType: "APARTMENTS", address: "Addr", locality: "Whitefield", city: "Bengaluru", pinCode: "560066", mapsUrl: "https://maps.google.com/?q=12.9,77.7", status: "ACTIVE" },
  });
  const pA = await mkProject("PRJ-0001", "Sunrise Heights");
  const pB = await mkProject("PRJ-0002", "Sunrise Meadows");
  const pC = await mkProject("PRJ-0003", "Sunrise Villas");

  console.log("\nPermissions");
  await t("Signed-out caller cannot read campaigns or leads", async () => {
    testCookies.clear();
    await rejects(camp.listCampaigns({ skip: 0, take: 10 }), /sign in|signed in|Unauthor|session|log in/i, "campaigns");
    await rejects(leads.listLeads({ skip: 0, take: 10 }), /sign in|signed in|Unauthor|session|log in/i, "leads");
  });
  await signInAs(admin.id);
  await t("Admin has organisation-wide marketing and CRM access (sees leads assigned to others)", async () => {
    const { can } = await import("@/lib/rbac");
    for (const a of ["view", "create", "edit", "export"] as const) { ok(can("ADMIN", "marketing", a), `marketing.${a}`); ok(can("ADMIN", "leads", a), `leads.${a}`); }
  });

  console.log("\nCampaigns & budgets");
  const campaignBase = {
    name: "Heights Launch FB", platform: "FACEBOOK", placement: "Feed", objective: "Lead generation", externalId: null, ownerId: admin.id, status: "LIVE",
    startDate: iso(daysAgo(20)), endDate: null, approvedBudget: "100000", allocatedBudget: "80000", allocationMethod: "PERCENT", notes: null,
    projects: [{ projectId: pA.id, allocationPct: "60" }, { projectId: pB.id, allocationPct: "40" }],
  };
  let c1!: { id: string; code: string };
  await t("Create a multi-project campaign with percentage allocation (code, audit)", async () => {
    c1 = await camp.createCampaign(camp.campaignSchema.parse(campaignBase));
    eq(c1.code, "CMP-0001", "code");
    eq(await prisma.campaignProject.count({ where: { campaignId: c1.id } }), 2, "projects linked");
    ok(await prisma.auditLog.findFirst({ where: { entity: "Campaign", entityId: c1.id, action: "CREATE" } }), "audited");
  });
  await t("Percentages over 100% are rejected", () => {
    const r = camp.campaignSchema.safeParse({ ...campaignBase, projects: [{ projectId: pA.id, allocationPct: "70" }, { projectId: pB.id, allocationPct: "40" }] });
    ok(!r.success && /cannot exceed 100/.test(r.error.issues[0].message), "sum > 100 rejected");
  });
  await t("Allocated budget above approved budget is rejected (form and database)", async () => {
    const r = camp.campaignSchema.safeParse({ ...campaignBase, allocatedBudget: "150000" });
    ok(!r.success, "schema rejects");
    await rejects(prisma.campaign.update({ where: { id: c1.id }, data: { allocatedBudget: 150000 } }), /campaign_budget_ck/, "DB CHECK");
  });
  await t("Shared/unallocated spend needs no projects; EQUAL/PERCENT need at least one", () => {
    ok(camp.campaignSchema.safeParse({ ...campaignBase, allocationMethod: "UNALLOCATED", projects: [] }).success, "unallocated ok");
    ok(!camp.campaignSchema.safeParse({ ...campaignBase, allocationMethod: "EQUAL", projects: [] }).success, "equal needs projects");
  });

  console.log("\nSpend (manual, import, no double counting)");
  const sp = (date: Date, amount: number) => camp.spendSchema.parse({ spendDate: iso(date), amount: String(amount), impressions: "1000", reach: "800", clicks: "40", notes: "" });
  await t("Record manual daily spend", async () => {
    await camp.addSpend(c1.id, sp(daysAgo(3), 5000));
    await camp.addSpend(c1.id, sp(daysAgo(2), 7000));
    eq((await camp.effectiveSpend([c1.id])).get(c1.id), 12000, "total");
  });
  await t("Same day twice, future dates and dates before the campaign start are rejected", async () => {
    await rejects(camp.addSpend(c1.id, sp(daysAgo(3), 100)), /already recorded/, "duplicate day");
    await rejects(camp.addSpend(c1.id, sp(new Date(istToday.getTime() + 2 * 86400_000), 100)), /future/, "future");
    await rejects(camp.addSpend(c1.id, sp(daysAgo(25), 100)), /before the campaign start/, "before start");
  });
  await t("Database blocks a second manual/import row for the same day", () =>
    rejects(prisma.campaignSpend.create({ data: { campaignId: c1.id, spendDate: daysAgo(3), amount: 1, source: "IMPORT" } }), /Unique constraint|campaign_spend_entered_day_uq/, "partial unique"));
  await t("A synced row replaces manual spend for that day (counted once)", async () => {
    await prisma.campaignSpend.create({ data: { campaignId: c1.id, spendDate: daysAgo(2), amount: 6500, source: "SYNC", syncedAt: new Date() } });
    eq((await camp.effectiveSpend([c1.id])).get(c1.id), 11500, "5000 manual + 6500 synced (7000 manual ignored)");
    await prisma.campaignSpend.deleteMany({ where: { source: "SYNC" } });
  });
  await t("Spend import: valid file updates existing days and adds new ones", async () => {
    const f = await xlsx("Sheet1", [["Day", "Amount spent (INR)", "Impressions", "Reach", "Link clicks"], [iso(daysAgo(3)), 5500, 1200, 900, 50], [`${String(daysAgo(1).getUTCDate()).padStart(2, "0")}/${String(daysAgo(1).getUTCMonth() + 1).padStart(2, "0")}/${daysAgo(1).getUTCFullYear()}`, "3,000", 700, 600, 20]]);
    const r = await camp.importSpend(c1.id, f);
    eq(r.updated, 1, "updated"); eq(r.created, 1, "created");
    eq((await camp.effectiveSpend([c1.id])).get(c1.id), 5500 + 7000 + 3000, "total after import");
  });
  await t("Spend import with any bad row saves nothing", async () => {
    const before = await prisma.campaignSpend.count();
    const f = await xlsx("Sheet1", [["Date", "Spend"], [iso(daysAgo(5)), 100], ["not a date", 50]]);
    await rejects(camp.importSpend(c1.id, f), /Nothing was imported.*Row 3/, "bad row");
    eq(await prisma.campaignSpend.count(), before, "no partial import");
  });
  await t("Spend edit and delete are audited", async () => {
    const row = await prisma.campaignSpend.findFirstOrThrow({ where: { campaignId: c1.id, spendDate: daysAgo(1) } });
    await camp.updateSpend(row.id, sp(daysAgo(1), 3200));
    await camp.deleteSpend(row.id);
    ok(await prisma.auditLog.findFirst({ where: { action: "SPEND_EDIT" } }), "edit audited");
    ok(await prisma.auditLog.findFirst({ where: { action: "SPEND_DELETE" } }), "delete audited");
    eq((await camp.effectiveSpend([c1.id])).get(c1.id), 12500, "total");
  });

  console.log("\nLead capture & customer de-duplication");
  const leadBase = {
    name: "Anita Rao", mobile: "098765 43210", altMobile: "", email: "anita@example.com", city: "Bengaluru", assigneeId: admin.id, remarks: "Wants 3 BHK near school",
    receivedAt: leads.toIstLocal(new Date(Date.now() - 3600_000)), source: "FACEBOOK", campaignId: "", developerId: "", projectId: pA.id, priority: "WARM",
    propertyType: "APARTMENT", budgetMin: "8000000", budgetMax: "12000000", preferredArea: "Whitefield", preferredCity: "Bengaluru", bhk: "3", plotSize: "", facing: "East", purpose: "SELF_USE", timeline: "WITHIN_3_MONTHS", preferences: "",
  };
  let l1!: { id: string; code: string; customerId: string };
  await t("Mobile numbers normalise to one identity", () => {
    for (const v of ["9876543210", "098765 43210", "+91 98765-43210", "919876543210", "0091 9876543210"]) eq(normaliseMobile(v), "+919876543210", v);
    eq(normaliseMobile("12345"), null, "short"); eq(normaliseMobile("+44 7700 900123"), "+447700900123", "UK");
  });
  await t("Capture a lead: customer created, developer derived from project, history + assignment written", async () => {
    const r = await leads.captureLead(leads.leadCaptureSchema.parse({ ...leadBase, campaignId: c1.id }));
    l1 = r.lead;
    eq(r.reusedCustomer, false, "new customer");
    eq(r.customer.mobile, "+919876543210", "normalised");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } });
    eq(lead.code, "LD-00001", "code"); eq(lead.developerId, dev.id, "developer derived"); eq(lead.assigneeId, admin.id, "assigned");
    eq(lead.status, "CALLING_PENDING", "assigned new lead moves to calling pending");
    const types = (await prisma.leadActivity.findMany({ where: { leadId: l1.id } })).map((a) => a.type).sort().join(",");
    eq(types, "ASSIGNMENT,LEAD_CREATED,NOTE,STATUS_CHANGE", "timeline");
    eq(await prisma.leadAssignment.count({ where: { leadId: l1.id } }), 1, "ownership history");
  });
  await t("Same customer enquiring about another project reuses the customer profile", async () => {
    const r = await leads.captureLead(leads.leadCaptureSchema.parse({ ...leadBase, mobile: "+91 98765 43210", projectId: pB.id, assigneeId: "" }));
    eq(r.reusedCustomer, true, "reused");
    eq(await prisma.customer.count(), 1, "one customer");
    eq(await prisma.lead.count({ where: { customerId: l1.customerId } }), 2, "two enquiries");
  });
  await t("A second open enquiry for the same customer and project is refused", () =>
    rejects(leads.captureLead(leads.leadCaptureSchema.parse({ ...leadBase, assigneeId: "" })), /already has an open enquiry LD-00001/, "dup open"));
  await t("Name mismatch on the same mobile is flagged for review, not merged", async () => {
    const r = await leads.captureLead(leads.leadCaptureSchema.parse({ ...leadBase, name: "Sunil Rao", projectId: pC.id, assigneeId: "", email: "" }));
    ok(await prisma.duplicateCandidate.findFirst({ where: { leadId: r.lead.id, status: "OPEN", reason: { contains: "Sunil Rao" } } }), "flagged");
    eq((await prisma.customer.findUniqueOrThrow({ where: { id: l1.customerId } })).name, "Anita Rao", "name unchanged");
  });
  await t("Same email on a different mobile is flagged", async () => {
    const r = await leads.captureLead(leads.leadCaptureSchema.parse({ ...leadBase, name: "Anita R", mobile: "9988776655", projectId: "", assigneeId: "" }));
    ok(await prisma.duplicateCandidate.findFirst({ where: { leadId: r.lead.id, reason: { contains: "anita@example.com" } } }), "email flag");
    eq(await prisma.customer.count(), 2, "separate customer kept");
  });
  await t("Invalid mobile, future received date and inverted budget are rejected", async () => {
    await rejects(leads.captureLead(leads.leadCaptureSchema.parse({ ...leadBase, mobile: "12345", projectId: "" })), /valid mobile/, "mobile");
    await rejects(leads.captureLead(leads.leadCaptureSchema.parse({ ...leadBase, mobile: "9123456780", receivedAt: leads.toIstLocal(new Date(Date.now() + 86400_000)) })), /future/, "future");
    ok(!leads.leadCaptureSchema.safeParse({ ...leadBase, budgetMin: "5000000", budgetMax: "100" }).success, "budget");
  });
  await t("Assigning to an inactive user is refused", () => rejects(leads.assignLeads([l1.id], inactive.id, null), /active user/, "inactive"));

  console.log("\nActivity timeline & status");
  const act = (o: Record<string, string>) => leads.activitySchema.parse({ occurredAt: "", callOutcome: "", body: "", projectId: "", customerResponse: "", templateName: "", newStatus: "", reason: "", ...o });
  await t("A call must record its outcome", () => { ok(!leads.activitySchema.safeParse({ type: "CALL_OUTBOUND" }).success, "outcome required"); });
  await t("Connected call sets first-contact time; call + status change in one step", async () => {
    await leads.addActivity(l1.id, act({ type: "CALL_OUTBOUND", callOutcome: "CONNECTED", body: "Discussed budget", newStatus: "QUALIFIED" }));
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } });
    eq(lead.status, "QUALIFIED", "status"); ok(lead.contactedAt && lead.qualifiedAt && lead.lastActivityAt, "stage stamps");
    ok(await prisma.leadActivity.findFirst({ where: { leadId: l1.id, type: "STATUS_CHANGE", statusFrom: "CALLING_PENDING", statusTo: "QUALIFIED" } }), "status history");
  });
  await t("Customer rejecting one project does not close the lead", async () => {
    await leads.addActivity(l1.id, act({ type: "PROJECT_SHARED", projectId: pC.id, customerResponse: "Not interested — too far" }));
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } })).status, "QUALIFIED", "still open");
  });
  await t("Future activity time is refused", () => rejects(leads.addActivity(l1.id, act({ type: "NOTE", body: "x", occurredAt: leads.toIstLocal(new Date(Date.now() + 3 * 3600_000)) })), /future/, "future"));
  await t("Dropping needs a reason; reopening a closed lead needs a reason", async () => {
    await rejects(leads.changeLeadStatus(l1.id, "DROPPED", null), /reason/, "drop reason");
    await leads.changeLeadStatus(l1.id, "SITE_VISIT_COMPLETED", null);
    await leads.changeLeadStatus(l1.id, "DROPPED", "Budget mismatch");
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } })).closeReason, "Budget mismatch", "reason stored");
    await rejects(leads.changeLeadStatus(l1.id, "FOLLOW_UP", ""), /reopening/, "reopen reason");
    await leads.changeLeadStatus(l1.id, "FOLLOW_UP", "Customer called back");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } });
    eq(lead.closeReason, null, "cleared"); ok(lead.visitedAt, "visit stamp kept after drop/reopen");
  });
  await t("History is append-only and leads cannot be deleted (database triggers)", async () => {
    const a = await prisma.leadActivity.findFirstOrThrow({ where: { leadId: l1.id } });
    await rejects(prisma.leadActivity.update({ where: { id: a.id }, data: { body: "rewritten" } }), /append-only/, "activity update");
    await rejects(prisma.leadActivity.delete({ where: { id: a.id } }), /append-only/, "activity delete");
    await rejects(prisma.leadAssignment.deleteMany({ where: { leadId: l1.id } }), /append-only/, "assignment delete");
    await rejects(prisma.lead.delete({ where: { id: l1.id } }), /cannot be deleted/, "lead delete");
  });
  await t("Bulk reassignment keeps ownership history and audit", async () => {
    const ids = (await prisma.lead.findMany({ select: { id: true } })).map((x) => x.id);
    const n = await leads.assignLeads(ids, admin2.id, "Rebalancing");
    eq(n, ids.length, "all changed");
    eq(await prisma.lead.count({ where: { assigneeId: admin2.id } }), ids.length, "assigned");
    eq(await prisma.auditLog.count({ where: { action: "ASSIGN" } }), ids.length + 1, "audited (incl. capture)");
    eq(await leads.assignLeads(ids, admin2.id, null), 0, "no-op re-assign writes nothing");
  });
  await t("Search finds leads by mobile digits, name and lead ID", async () => {
    eq((await leads.listLeads({ q: "98765 43210", skip: 0, take: 50 })).total, 3, "mobile");
    eq((await leads.listLeads({ q: "anita", skip: 0, take: 50 })).total, 4, "name");
    eq((await leads.listLeads({ q: "LD-00002", skip: 0, take: 50 })).total, 1, "code");
    eq((await leads.listLeads({ assignee: "none", skip: 0, take: 50 })).total, 0, "unassigned filter");
  });
  await t("Duplicate review: confirming marks the lead Invalid without deleting anything", async () => {
    const flag = await prisma.duplicateCandidate.findFirstOrThrow({ where: { reason: { contains: "Sunil Rao" } } });
    await leads.resolveDuplicate(flag.id, "CONFIRMED_DUPLICATE", "Same family, same enquiry");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: flag.leadId } });
    eq(lead.status, "INVALID", "invalid"); ok(/Duplicate of/.test(lead.closeReason ?? ""), "reason");
    await rejects(leads.resolveDuplicate(flag.id, "NOT_DUPLICATE", null), /already been resolved/, "resolved once");
  });

  console.log("\nCampaign performance");
  await t("Campaign results: leads, qualified, visits, cost per lead and project-wise allocation", async () => {
    const c = await camp.getCampaign(c1.id);
    eq(c.metrics.leads, 1, "leads"); eq(c.metrics.qualified, 1, "qualified"); eq(c.metrics.visits, 1, "visits");
    eq(c.metrics.spend, 12500, "spend");
    eq(camp.costPer(c.metrics.spend, c.metrics.leads), 12500, "CPL");
    eq(c.remaining, 80000 - 12500, "remaining = allocated − spend");
    const heights = c.projectRows.find((p) => p.id === pA.id)!;
    eq(heights.spend, 7500, "60% of spend"); eq(heights.leads, 1, "project leads");
    eq(Math.round(c.unallocatedSpend), 0, "fully allocated");
  });
  await t("Unlinking a project that has campaign leads is refused", () =>
    rejects(camp.updateCampaign(c1.id, camp.campaignSchema.parse({ ...campaignBase, projects: [{ projectId: pB.id, allocationPct: "40" }] })), /unlinking/, "unlink"));
  await t("No leads → cost per lead is undefined, not ₹0", () => { eq(camp.costPer(5000, 0), null, "null CPL"); });

  console.log("\nLegacy workbook import");
  const H = ["Developer/Company", "Project", "Customer Name", "Contact", "Email", "Lead Received Date", "Last Calling Date", "Remarks", "Next Follow-up", "Lead Status", "Potential", "Source", "Site Visited", "Booked"];
  const recv = new Date(Date.UTC(2025, 2, 5, 10, 30)); // Excel wall time 05-Mar-2025 10:30
  const rows: unknown[][] = [
    H,
    ["Sunrise Builders", "Sunrise Heights", "Kiran M", "98450 11111", "kiran@example.com", recv, new Date(Date.UTC(2025, 2, 7)), "Called twice, wants corner flat", "12/03/2025", "Follow up", "High Potential", "Facebook", "No", "No"],
    ["Sunrise Builders", "Sunrise Heights", "Kiran M", "+91 9845011111", "", "06/03/2025", "", "Repeat enquiry", "", "Interested", "Potential", "fb", "", ""],
    ["Unknown Devs", "Ghost Tower", "Lata", "9845022222", "", "2025-03-08", "", "", "", "Weird Status", "", "Walk-in", "Yes", "No"],
    ["Sunrise Builders", "Sunrise Meadows", "Anita Rao", "9876543210", "", "09-Mar-2025", "", "Old lead", "", "Booked", "", "Referral", "Yes", "Yes"],
    ["", "", "Bad Phone", "12345", "", "10/03/2025", "", "", "", "New", "", "", "", ""],
    ["", "", "No Date", "9845033333", "", "", "", "", "", "New", "", "", "", ""],
    ["", "", "Mohan", "9845044444", "", "01/01/2099", "", "", "", "New", "", "", "", ""],
    ["", "", "Ravi Different", "9988776655", "", "11/03/2025", "", "", "", "Not interested", "", "", "", ""],
  ];
  let batchId = "";
  await t("Preview: maps legacy columns, validates rows and keeps the original workbook", async () => {
    const f = await xlsx("All Leads", rows, "Consolidated_Leads.xlsx");
    const b = await imp.previewLeadImport(f);
    batchId = b.id;
    eq(b.totalRows, 8, "rows"); eq(b.errorRows, 3, "errors: bad phone, no date, future date"); eq(b.sheetName, "All Leads", "sheet");
    ok(b.storageKey, "original file stored");
    eq(await prisma.lead.count({ where: { importBatchId: b.id } }), 0, "preview writes no leads");
    const p = await imp.getImportBatch(b.id);
    eq(p.summary.existingCustomers, 2, "2 mobiles already known"); eq(p.summary.newCustomers, 2, "2 new");
    const rec = (p.sample.find((r) => r.row === 2))!;
    eq(rec.receivedAt, new Date(Date.UTC(2025, 2, 5, 5, 0)).toISOString(), "10:30 IST stored as 05:00 UTC");
    eq(rec.status, "FOLLOW_UP", "status mapped"); eq(rec.priority, "HOT", "potential mapped"); eq(rec.source, "FACEBOOK", "source mapped"); eq(rec.projectId, pA.id, "project matched");
    const unk = p.sample.find((r) => r.row === 4)!;
    eq(unk.status, "NEW", "unknown status → New"); ok(unk.warnings.some((w) => /not recognised/.test(w)), "warned");
    eq(unk.developerId, null, "unmatched developer not linked"); eq(unk.source, "WALK_IN", "walk-in");
  });
  await t("Commit: creates leads, reuses customers, keeps remarks and flags as legacy history", async () => {
    const r = await imp.commitLeadImport(batchId);
    eq(r.leads, 5, "5 valid rows → 5 leads"); eq(r.newCustomers, 2, "new customers"); eq(r.linkedCustomers, 2, "linked to existing"); eq(r.skippedRows, 3, "skipped");
    const kiran = await prisma.lead.findFirstOrThrow({ where: { importBatchId: batchId, customer: { mobile: "+919845011111" } }, orderBy: { receivedAt: "asc" }, include: { activities: true } });
    ok(kiran.activities.some((a) => a.type === "LEGACY_NOTE" && a.source === "LEGACY_IMPORT" && a.authorId === null && a.body!.includes("corner flat")), "remark preserved, author unknown");
    ok(kiran.activities.some((a) => a.body?.includes("Next follow-up: 12/03/2025")), "follow-up kept as history");
    const booked = await prisma.lead.findFirstOrThrow({ where: { importBatchId: batchId, status: "BOOKED" } });
    eq(booked.bookedAt, null, "booking date not inferred"); eq(booked.visitedAt, null, "visit date not inferred"); ok(booked.closeReason?.includes("Legacy status"), "closed with legacy reason");
  });
  await t("Import flags uncertain duplicates instead of merging", async () => {
    const flags = await prisma.duplicateCandidate.findMany({ where: { importBatchId: batchId } });
    ok(flags.some((f) => /Repeat enquiry in the workbook/.test(f.reason)), "repeat in file");
    ok(flags.some((f) => /name "Ravi Different" differs/.test(f.reason)), "name mismatch on known mobile");
    eq(await prisma.customer.count({ where: { mobile: "+919988776655" } }), 1, "no duplicate customer");
  });
  await t("An import cannot be committed twice", () => rejects(imp.commitLeadImport(batchId), /already been committed/, "double commit"));
  await t("A file without a mobile column is refused with a clear message", async () => {
    await rejects(imp.previewLeadImport(await xlsx("S", [["Name", "Date"], ["A", "01/01/2025"]])), /No mobile\/contact column/, "no mobile");
  });

  console.log("\nDashboard (marketing & CRM)");
  await t("Dashboard funnel and marketing KPIs come from live records", async () => {
    const r = await dash.getDashboard({ range: "all" });
    const total = await prisma.lead.count();
    eq(r.leads.total, total, "lead total");
    eq(r.leads.byStatus.BOOKED, 1, "booked (legacy status)");
    eq(r.marketing.spend, 12500, "spend");
    eq(r.marketing.live, 1, "live campaigns");
    eq(r.leads.unassigned, await prisma.lead.count({ where: { assigneeId: null, status: { notIn: ["BOOKED", "DROPPED", "NOT_INTERESTED", "INVALID"] } } }), "open unassigned");
    const f = await dash.getDashboard({ range: "all", campaign: c1.id });
    eq(f.leads.total, 1, "campaign filter");
    const s = await dash.getDashboard({ range: "all", source: "WALK_IN" });
    eq(s.leads.total, 1, "source filter");
    const o = await dash.getDashboard({ range: "all", owner: admin2.id });
    eq(o.leads.total, await prisma.lead.count({ where: { assigneeId: admin2.id } }), "employee filter");
  });

  console.log(`\n${pass} passed, ${failures.length} failed`);
  await prisma.$disconnect();
  if (failures.length) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
