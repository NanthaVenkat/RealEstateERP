/**
 * Phase 1A acceptance tests. Runs the real service layer against a throw-away database (bbit_erp_test).
 *   npm run test:phase1a      (local PostgreSQL must be running: npm run db:start)
 */
import { execSync } from "node:child_process";

const TEST_DB = (process.env.DATABASE_URL ?? "postgresql://bbit:bbit_local_dev@localhost:5433/bbit_erp").replace(/\/bbit_erp(\?|$)/, "/bbit_erp_test$1");
if (!TEST_DB.includes("bbit_erp_test")) throw new Error("Refusing to run: test database URL must point at bbit_erp_test");
process.env.DATABASE_URL = TEST_DB;
process.env.STORAGE_DIR = "./.test-storage";

/** Recreate the scratch test database (never any other database) and apply migrations to it. */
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
  try {
    await fn();
    pass++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(`${name}: ${(e as Error).message}`);
    console.log(`  ✗ ${name}\n      ${(e as Error).message}`);
  }
}
function ok(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(`${msg}: expected ${String(b)}, got ${String(a)}`); }
async function rejects(p: Promise<unknown>, match: RegExp, msg: string) {
  try { await p; } catch (e) {
    const m = (e as Error).message;
    if (!match.test(m)) throw new Error(`${msg}: wrong error "${m.slice(0, 160)}"`);
    return;
  }
  throw new Error(`${msg}: expected rejection`);
}

async function main() {
  await freshTestDb();
  const { prisma } = await import("@/lib/db");
  const auth = await import("@/lib/auth");
  const { testCookies } = await import("./test/next-headers-mock");
  const users = await import("@/lib/services/users");
  const devs = await import("@/lib/services/developers");
  const projects = await import("@/lib/services/projects");
  const inv = await import("@/lib/services/inventory");
  const comm = await import("@/lib/services/commission");
  const dash = await import("@/lib/services/dashboard");
  const { can } = await import("@/lib/rbac");
  const { resolveRange } = await import("@/lib/date-range");
  const { loginAction, resetPasswordAction } = await import("@/app/(auth)/actions");
  const { issueResetLink } = await import("@/lib/password-reset");

  const signInAs = async (userId: string) => { testCookies.clear(); await auth.createSession(userId); };
  const d = (s: string) => new Date(`${s}T00:00:00Z`);

  // ── Setup ──
  const superAdmin = await prisma.user.create({ data: { name: "Test Super", email: "super@test.local", role: "SUPER_ADMIN", passwordHash: await auth.hashPassword("SuperPass123") } });
  await signInAs(superAdmin.id);

  console.log("\nAuthentication & sessions");
  let admin!: { id: string };
  await t("Super Admin creates an Admin (password hashed, audit written)", async () => {
    admin = await users.createUser({ name: "Test Admin", email: "Admin@Test.local", phone: null, designation: null, role: "ADMIN", password: "AdminPass123" });
    const row = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
    eq(row.email, "admin@test.local", "email normalised");
    ok(row.passwordHash.startsWith("$2"), "bcrypt hash stored");
    ok(await prisma.auditLog.findFirst({ where: { entity: "User", entityId: admin.id, action: "CREATE" } }), "audit entry");
  });
  await t("Weak password rejected", () => rejects(users.createUser({ name: "X", email: "x@test.local", phone: null, designation: null, role: "ADMIN", password: "short" }), /at least 10/, "weak pw"));
  await t("Login works and sets a hashed session", async () => {
    testCookies.clear();
    const fd = new FormData(); fd.set("email", "admin@test.local"); fd.set("password", "AdminPass123");
    await rejects(loginAction({}, fd), /REDIRECT \//, "login redirects home");
    const token = testCookies.jar.get(auth.SESSION_COOKIE)!;
    ok(token, "cookie set");
    ok(await prisma.session.findUnique({ where: { id: auth.sha256(token) } }), "only hash stored");
    eq((await auth.getCurrentUser())?.role, "ADMIN", "current user");
  });
  await t("Account locks after 5 failed logins", async () => {
    for (let i = 0; i < 5; i++) await auth.authenticate("admin@test.local", "wrong-password-1");
    const r = await auth.authenticate("admin@test.local", "AdminPass123");
    ok("error" in r && /locked/.test(r.error), "locked");
    await prisma.user.update({ where: { id: admin.id }, data: { lockedUntil: null, failedLoginCount: 0 } });
  });
  await t("Password reset link is single-use and revokes sessions", async () => {
    const link = await issueResetLink(admin.id);
    const token = new URL(link).searchParams.get("token")!;
    const fd = new FormData(); fd.set("token", token); fd.set("password", "NewAdminPass456"); fd.set("confirm", "NewAdminPass456");
    eq((await resetPasswordAction({}, fd)).ok, true, "reset ok");
    eq(await prisma.session.count({ where: { userId: admin.id } }), 0, "sessions revoked");
    ok(/invalid or has expired/.test((await resetPasswordAction({}, fd)).error ?? ""), "token reuse rejected");
    ok(!("error" in (await auth.authenticate("admin@test.local", "NewAdminPass456"))), "new password works");
  });

  console.log("\nRole-based access (backend enforced)");
  await t("Both roles have organisation-wide operational access", () => {
    for (const m of ["dashboard", "developers", "projects", "inventory", "commission"] as const)
      for (const a of ["view", "create", "edit", "export"] as const) ok(can("ADMIN", m, a) && can("SUPER_ADMIN", m, a), `${m}.${a}`);
  });
  await signInAs(admin.id);
  await t("Admin cannot create users (server rejects, denial audited)", async () => {
    await rejects(users.createUser({ name: "Y", email: "y@test.local", phone: null, designation: null, role: "SUPER_ADMIN", password: "Whatever12345" }), /permission/, "createUser");
    ok(await prisma.auditLog.findFirst({ where: { actorId: admin.id, action: "ACCESS_DENIED" } }), "denial logged");
  });
  await t("Admin cannot edit or deactivate users", async () => {
    await rejects(users.updateUser(admin.id, { name: "Me", email: "admin@test.local", phone: null, designation: null, role: "SUPER_ADMIN" }), /permission/, "self-promotion");
    await rejects(users.setUserActive(superAdmin.id, false), /permission/, "deactivate");
  });
  await t("Admin can view the user list but not audit logs or edit settings", async () => {
    ok((await users.listUsers({ skip: 0, take: 10 })).total >= 2, "list");
    ok(!can("ADMIN", "auditLogs", "view") && !can("ADMIN", "settings", "edit") && can("SUPER_ADMIN", "auditLogs", "view"), "matrix");
  });
  await t("Signed-out caller is rejected", async () => {
    testCookies.clear();
    await rejects(devs.listDevelopers({ skip: 0, take: 5 }), /session has expired/, "no session");
  });
  await signInAs(superAdmin.id);
  await t("Last active Super Admin cannot be deactivated or demoted", async () => {
    await rejects(users.setUserActive(superAdmin.id, false), /own account/, "self deactivate");
    await rejects(users.updateUser(superAdmin.id, { name: "S", email: "super@test.local", phone: null, designation: null, role: "ADMIN" }), /own role/, "self demote");
  });
  await t("Deactivating a user ends their sessions", async () => {
    await signInAs(admin.id); const adminToken = testCookies.jar.get(auth.SESSION_COOKIE)!;
    await signInAs(superAdmin.id);
    await users.setUserActive(admin.id, false);
    eq(await prisma.session.count({ where: { id: auth.sha256(adminToken) } }), 0, "session removed");
    await users.setUserActive(admin.id, true);
  });

  console.log("\nDeveloper management");
  const devInput = (over: Record<string, unknown> = {}) => devs.developerSchema.parse({
    companyName: "Skyline Builders Pvt Ltd", contactPerson: "R. Kumar", mobile: "98450 12345", city: "Bengaluru", status: "ACTIVE",
    gstNumber: "29ABCDE1234F1Z5", agreementStartDate: "2026-01-01", agreementExpiryDate: "2027-12-31", ...over,
  });
  let dev!: { id: string; code: string };
  await t("Developer created with auto ID and onboarding note", async () => {
    dev = await devs.createDeveloper(devInput());
    ok(/^DEV-\d{4}$/.test(dev.code), `code ${dev.code}`);
    eq(await prisma.developerNote.count({ where: { developerId: dev.id, kind: "STATUS_CHANGE" } }), 1, "note");
  });
  await t("Validation: bad GSTIN, bad mobile, expiry before start", () => {
    ok(!devs.developerSchema.safeParse({ ...devInput(), gstNumber: "BADGST" }).success, "gst");
    ok(!devs.developerSchema.safeParse({ ...devInput(), mobile: "12345" }).success, "mobile");
    ok(!devs.developerSchema.safeParse({ ...devInput(), agreementStartDate: "2026-05-01", agreementExpiryDate: "2026-01-01" }).success, "dates");
  });
  await t("Duplicate company name rejected (case-insensitive)", () => rejects(devs.createDeveloper(devInput({ companyName: "skyline builders pvt ltd" })), /already exists/, "dup"));
  await t("Status change is logged in append-only history", async () => {
    await devs.updateDeveloper(dev.id, devInput({ status: "SUSPENDED" }));
    eq(await prisma.developerNote.count({ where: { developerId: dev.id, kind: "STATUS_CHANGE" } }), 2, "notes");
    await rejects(prisma.developerNote.deleteMany({ where: { developerId: dev.id } }), /append-only/, "delete blocked");
    await devs.updateDeveloper(dev.id, devInput({ status: "ACTIVE" }));
  });

  console.log("\nProject management");
  const projInput = (over: Record<string, unknown> = {}) => projects.projectSchema.parse({
    developerId: dev.id, name: "Skyline Meadows", projectCode: "sky-mdw-01", projectType: "PLOTS", propertyCategory: "RESIDENTIAL",
    address: "Sy. No. 12, Sarjapur Road", locality: "Sarjapur", city: "Bengaluru", pinCode: "562125",
    mapsUrl: "https://www.google.com/maps/place/X/@12.8601,77.7864,15z", totalUnits: "10", startingPrice: "45,00,000", priceMin: "4500000", priceMax: "9000000",
    amenities: "Clubhouse, Park", status: "ACTIVE", visibility: "LIVE_FOR_CRM", ...over,
  });
  let plots!: { id: string; code: string }, apts!: { id: string };
  await t("Google Maps location is mandatory and must be a Maps link", () => {
    ok(!projects.projectSchema.safeParse({ ...projInput(), mapsUrl: "" }).success, "empty");
    ok(!projects.projectSchema.safeParse({ ...projInput(), mapsUrl: "https://example.com/somewhere" }).success, "non-maps");
  });
  await t("Project created; code normalised; coordinates read from Maps link", async () => {
    plots = await projects.createProject(projInput());
    const p = await prisma.project.findUniqueOrThrow({ where: { id: plots.id } });
    eq(p.projectCode, "SKY-MDW-01", "code upper");
    eq(p.latitude, 12.8601, "lat"); eq(p.longitude, 77.7864, "lng");
    eq(Number(p.startingPrice), 4500000, "price parsed");
    apts = await projects.createProject(projInput({ name: "Skyline Towers", projectCode: "SKY-TWR-01", projectType: "APARTMENTS" }));
  });
  await t("Duplicate project code rejected by database", () => rejects(projects.createProject(projInput({ name: "Other" })), /Unique constraint|unique/i, "dup code"));
  await t("Price range and date logic enforced", () => {
    ok(!projects.projectSchema.safeParse({ ...projInput(), priceMin: "9000000", priceMax: "100" }).success, "price");
    ok(!projects.projectSchema.safeParse({ ...projInput(), launchDate: "2027-01-01", expectedCompletionDate: "2026-01-01" }).success, "dates");
  });
  await t("Editing price on a verified project resets it to Needs Review", async () => {
    await projects.setProjectVerification(plots.id, "VERIFIED");
    await projects.updateProject(plots.id, projInput({ startingPrice: "4600000" }));
    eq((await prisma.project.findUniqueOrThrow({ where: { id: plots.id } })).verificationStatus, "NEEDS_REVIEW", "reset");
    await projects.setProjectVerification(plots.id, "VERIFIED");
    await projects.updateProject(plots.id, projInput({ startingPrice: "4600000", landmarks: "Near Wipro" }));
    eq((await prisma.project.findUniqueOrThrow({ where: { id: plots.id } })).verificationStatus, "VERIFIED", "non-commercial edit keeps verification");
  });
  await t("A developer with active projects cannot be archived", () => rejects(devs.setDeveloperArchived(dev.id, true), /active project/, "archive"));

  console.log("\nInventory");
  await t("Series creates 10 plots, each with an initial history row", async () => {
    const n = await inv.createSeries(inv.seriesSchema.parse({ projectId: plots.id, prefix: "P-", start: 1, count: 10, pad: 2, propertyType: "PLOT", plotArea: "1200", dimensions: "30x40", price: "4800000" }));
    eq(n, 10, "created");
    eq(await prisma.unitStatusHistory.count({ where: { unit: { projectId: plots.id } } }), 10, "history");
  });
  await t("Unit type must fit project type; unit numbers unique per project", async () => {
    await rejects(inv.createUnit(inv.unitSchema.parse({ projectId: plots.id, unitNumber: "A-101", propertyType: "APARTMENT" })), /cannot hold/, "type");
    await rejects(inv.createSeries(inv.seriesSchema.parse({ projectId: plots.id, prefix: "P-", start: 5, count: 2, pad: 2, propertyType: "PLOT" })), /already exist/, "dup");
  });
  const units = await prisma.unit.findMany({ where: { projectId: plots.id }, orderBy: { unitNumber: "asc" } });
  await t("Booking/holding units updates live counts; booked never counted as available", async () => {
    await inv.changeUnitStatus([units[0].id, units[1].id], "BOOKED", null);
    await inv.changeUnitStatus([units[2].id], "ON_HOLD", "Customer token pending");
    await inv.changeUnitStatus([units[3].id], "SOLD", null);
    const c = (await projects.inventoryByProject([plots.id]))[plots.id];
    eq(c.AVAILABLE, 6, "available"); eq(c.BOOKED, 2, "booked"); eq(c.ON_HOLD, 1, "hold"); eq(c.SOLD, 1, "sold"); eq(c.TOTAL, 10, "total");
    const avail = await prisma.unit.findMany({ where: inv.unitWhere({ project: plots.id, status: "AVAILABLE" }) });
    ok(!avail.some((u) => u.id === units[0].id || u.id === units[1].id), "booked unit absent from available list");
  });
  await t("Reverting a booked/sold unit requires a reason; sold cannot go back to booked", async () => {
    await rejects(inv.changeUnitStatus([units[0].id], "AVAILABLE", null), /Give a reason/, "no reason");
    await rejects(inv.changeUnitStatus([units[3].id], "BOOKED", "x"), /already sold/, "sold→booked");
    await inv.changeUnitStatus([units[0].id], "AVAILABLE", "Booking cancelled by customer");
    const h = await prisma.unitStatusHistory.findMany({ where: { unitId: units[0].id }, orderBy: { changedAt: "asc" } });
    eq(h.map((x) => `${x.fromStatus ?? "-"}>${x.toStatus}`).join(","), "->AVAILABLE,AVAILABLE>BOOKED,BOOKED>AVAILABLE", "history chain");
    ok(h[2].reason?.includes("cancelled"), "reason kept"); ok(h[2].changedById === superAdmin.id, "who");
  });
  await t("Status history and audit log are append-only in the database", async () => {
    await rejects(prisma.unitStatusHistory.updateMany({ data: { reason: "tampered" } }), /append-only/, "history");
    await rejects(prisma.auditLog.deleteMany({}), /append-only/, "audit");
  });
  await t("A project with booked/held units cannot be archived", () => rejects(projects.setProjectArchived(plots.id, true), /on hold or booked/, "archive"));

  console.log("\nCommission configuration");
  const rule = (over: Record<string, unknown> = {}) => comm.ruleSchema.parse({ projectId: plots.id, applicablePropertyType: "", commissionType: "PERCENTAGE", rate: "2", trigger: "BOOKING", effectiveFrom: "2026-01-01", ...over });
  let r1!: { id: string; code: string };
  await t("Rule created; percent rule cannot carry a fixed amount", async () => {
    r1 = await comm.createRule(rule());
    ok(/^CR-\d{4}$/.test(r1.code), "code");
    const row = await prisma.commissionRule.findUniqueOrThrow({ where: { id: r1.id } });
    ok(row.fixedAmount === null && Number(row.rate) === 2, "clean terms");
    ok(!comm.ruleSchema.safeParse({ ...rule(), rate: "150" }).success, "rate > 100");
    ok(!comm.ruleSchema.safeParse({ ...rule(), commissionType: "FIXED", fixedAmount: "" }).success, "fixed needs amount");
  });
  await t("Overlapping rule for same project & unit type rejected by database", () => rejects(comm.createRule(rule({ effectiveFrom: "2026-06-01", rate: "3" })), /commission_no_overlap/, "overlap"));
  await t("Terms are immutable at database level", async () => {
    await rejects(prisma.commissionRule.update({ where: { id: r1.id }, data: { rate: 5 } }), /immutable/, "update");
    await rejects(prisma.commissionRule.delete({ where: { id: r1.id } }), /cannot be deleted/, "delete");
  });
  let r2!: { id: string };
  await t("Revision closes v1 the day before and creates v2", async () => {
    r2 = await comm.reviseRule(r1.id, comm.revisionSchema.parse({ commissionType: "PERCENTAGE", rate: "3", trigger: "AGREEMENT", effectiveFrom: "2026-07-01", revisionReason: "Addendum signed 20 Jun 2026" }));
    const old = await prisma.commissionRule.findUniqueOrThrow({ where: { id: r1.id } });
    eq(old.status, "SUPERSEDED", "old status"); eq(old.effectiveTo?.toISOString().slice(0, 10), "2026-06-30", "old end");
    eq(Number(old.rate), 2, "old rate untouched");
    const nw = await prisma.commissionRule.findUniqueOrThrow({ where: { id: r2.id } });
    eq(nw.version, 2, "version"); eq(nw.supersedesId, r1.id, "link");
  });
  await t("Revision must start after the current rule's start", () => rejects(comm.reviseRule(r2.id, comm.revisionSchema.parse({ commissionType: "PERCENTAGE", rate: "4", trigger: "BOOKING", effectiveFrom: "2026-03-01", revisionReason: "Backdated attempt" })), /must start after/, "backdate"));
  await t("Booking date resolves to the rule in force; type-specific rule wins", async () => {
    eq(Number((await comm.resolveRule(plots.id, "PLOT", d("2026-03-15")))?.rate), 2, "March → v1");
    eq(Number((await comm.resolveRule(plots.id, "PLOT", d("2026-08-01")))?.rate), 3, "August → v2");
    eq(await comm.resolveRule(plots.id, "PLOT", d("2025-12-31")), null, "before any rule");
    await comm.createRule(rule({ applicablePropertyType: "PLOT", commissionType: "FIXED", rate: "", fixedAmount: "150000", effectiveFrom: "2026-09-01" }));
    eq(Number((await comm.resolveRule(plots.id, "PLOT", d("2026-10-01")))?.fixedAmount), 150000, "specific wins");
    eq(Number((await comm.resolveRule(plots.id, "VILLA", d("2026-10-01")))?.rate), 3, "others fall back to all-units");
  });
  await t("Expected commission maths", async () => {
    const r = (await comm.resolveRule(plots.id, "PLOT", d("2026-08-01")))!;
    eq(comm.expectedCommission(r, 4_800_000), 144_000, "3% of 48L");
  });
  await t("Projects without a rule in force are reported", async () => {
    const missing = await comm.projectsWithoutActiveRule();
    ok(missing.some((p) => p.id === apts.id) && !missing.some((p) => p.id === plots.id), "missing list");
  });

  console.log("\nDashboard & reporting");
  await t("Dashboard KPIs equal direct counts of the records", async () => {
    const k = await dash.getDashboard({ range: "all" });
    eq(k.portfolio.devTotal, await prisma.developer.count({ where: { isArchived: false } }), "devs");
    eq(k.portfolio.projTotal, 2, "projects"); eq(k.portfolio.projActive, 2, "active projects");
    eq(k.units.TOTAL, 10, "units"); eq(k.units.AVAILABLE, 7, "available"); eq(k.units.BOOKED, 1, "booked"); eq(k.units.SOLD, 1, "sold"); eq(k.units.ON_HOLD, 1, "hold");
    eq(k.units.AVAILABLE + k.units.BOOKED + k.units.SOLD + k.units.ON_HOLD + k.units.WITHDRAWN, k.units.TOTAL, "statuses partition total");
    eq(k.period.moves.BOOKED, 2, "booked moves in period"); eq(k.portfolio.noRule, 1, "projects without rule");
  });
  await t("Dashboard filters narrow every KPI", async () => {
    const k = await dash.getDashboard({ range: "all", project: apts.id });
    eq(k.units.TOTAL, 0, "apartment project has no units"); eq(k.portfolio.projTotal, 1, "one project");
    const c = await dash.getDashboard({ range: "all", city: "Mumbai" });
    eq(c.portfolio.projTotal, 0, "city filter");
  });
  await t("Date presets use IST day boundaries", () => {
    const now = new Date("2026-12-17T20:00:00Z"); // 18 Dec 01:30 IST
    const r = resolveRange("today", undefined, undefined, now);
    eq(r.from?.toISOString(), "2026-12-17T18:30:00.000Z", "IST midnight");
    const m = resolveRange("lastMonth", undefined, undefined, now);
    eq(m.from?.toISOString(), "2026-10-31T18:30:00.000Z", "last month start (1 Nov IST)");
  });
  await t("Every create/update above left an audit trail", async () => {
    for (const e of ["User", "Developer", "Project", "Unit", "CommissionRule"]) ok(await prisma.auditLog.count({ where: { entity: e } }) > 0, `audit for ${e}`);
  });

  console.log(`\n${pass} passed, ${failures.length} failed`);
  await prisma.$disconnect();
  if (failures.length) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
