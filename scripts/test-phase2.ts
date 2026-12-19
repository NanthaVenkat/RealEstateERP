/**
 * Phase 2 acceptance tests: project matching & nearby discovery, sharing and responses, follow-up worklist,
 * site visits, manual WhatsApp templates and the communication log.
 * Runs the real service layer against the scratch database bbit_erp_test (recreated on every run).
 *   npm run test:phase2      (local PostgreSQL must be running: npm run db:start)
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
  const leads = await import("@/lib/services/leads");
  const fus = await import("@/lib/services/followups");
  const sv = await import("@/lib/services/site-visits");
  const match = await import("@/lib/services/matching");
  const comm = await import("@/lib/services/communications");
  const docs = await import("@/lib/services/documents");
  const { can } = await import("@/lib/rbac");
  const vocab = await import("@/lib/lead-vocab");
  const imp = await import("@/lib/services/lead-import");
  const dash = await import("@/lib/services/dashboard");

  const signInAs = async (userId: string) => { testCookies.clear(); await auth.createSession(userId); };
  const local = (msFromNow: number) => leads.toIstLocal(new Date(Date.now() + msFromNow));
  const H = 3600_000, D = 24 * H;
  const pw = await auth.hashPassword("TestPass1234");

  const superAdmin = await prisma.user.create({ data: { name: "Test Super", email: "super@test.local", role: "SUPER_ADMIN", passwordHash: pw } });
  const priya = await prisma.user.create({ data: { name: "Priya Caller", email: "priya@test.local", role: "ADMIN", passwordHash: pw } });
  const ravi = await prisma.user.create({ data: { name: "Ravi Coordinator", email: "ravi@test.local", role: "ADMIN", passwordHash: pw } });
  const dev = await prisma.developer.create({ data: { code: "DEV-0001", companyName: "Sunrise Builders", contactPerson: "A", mobile: "+919800000001", city: "Bengaluru", status: "ACTIVE" } });
  const recent = new Date(Date.now() - 5 * D), old = new Date(Date.now() - 90 * D);
  let n = 0;
  const mkProject = (name: string, o: Record<string, unknown>) => prisma.project.create({
    data: {
      code: `PRJ-${String(++n).padStart(4, "0")}`, projectCode: `P${n}`, developerId: dev.id, name, projectType: "APARTMENTS", address: "Addr", locality: "Whitefield", city: "Bengaluru",
      pinCode: "560066", mapsUrl: "https://maps.google.com/?q=12.97,77.75", status: "ACTIVE", visibility: "LIVE_FOR_CRM", verificationStatus: "VERIFIED", lastVerifiedAt: recent,
      latitude: 12.9698, longitude: 77.75, ...o,
    },
  });
  const heights = await mkProject("Sunrise Heights", {});
  const towers = await mkProject("Sunrise Towers", { locality: "Brookefield", latitude: 12.965, longitude: 77.718, lastVerifiedAt: old });
  const meadows = await mkProject("Sunrise Meadows", { projectType: "PLOTS", locality: "Sarjapur", latitude: 12.8601, longitude: 77.7864 });
  const villas = await mkProject("Sunrise Villas", { projectType: "VILLAS", locality: "Devanahalli", latitude: 13.2468, longitude: 77.712 });
  const internal = await mkProject("Sunrise Internal", { visibility: "INTERNAL", latitude: 12.97, longitude: 77.751 });
  const soldOut = await mkProject("Sunrise Sold Out", { latitude: 12.971, longitude: 77.749 });
  const noRegister = await mkProject("Sunrise Launch", { startingPrice: 9000000, latitude: 12.968, longitude: 77.752 });
  let u = 0;
  const unit = (projectId: string, o: Record<string, unknown>) => prisma.unit.create({ data: { projectId, unitNumber: `U${++u}`, propertyType: "APARTMENT", ...o } });
  const h1 = await unit(heights.id, { bhk: 3, carpetArea: 1500, price: 9500000 });
  await unit(heights.id, { bhk: 3, carpetArea: 1520, price: 9800000 });
  await unit(heights.id, { bhk: 2, carpetArea: 1100, price: 7000000 });
  await unit(heights.id, { bhk: 3, carpetArea: 1500, price: 9000000, status: "BOOKED" });
  const t1 = await unit(towers.id, { bhk: 3, carpetArea: 1450, price: 10500000 });
  await unit(meadows.id, { propertyType: "PLOT", plotArea: 1200, price: 4800000 });
  await unit(meadows.id, { propertyType: "PLOT", plotArea: 2400, price: 9000000 });
  await unit(soldOut.id, { bhk: 3, carpetArea: 1500, price: 9000000, status: "SOLD" });

  await signInAs(priya.id);
  const base = {
    name: "Anita Rao", mobile: "9876543210", altMobile: "", email: "", city: "Bengaluru", assigneeId: priya.id, remarks: "",
    receivedAt: local(-2 * D), source: "FACEBOOK", campaignId: "", developerId: "", projectId: heights.id, priority: "WARM",
    propertyType: "APARTMENT", budgetMin: "8000000", budgetMax: "10000000", preferredArea: "Whitefield", preferredCity: "Bengaluru", bhk: "3", plotSize: "", facing: "", purpose: "", timeline: "", preferences: "",
  };
  const l1 = (await leads.captureLead(leads.leadCaptureSchema.parse(base))).lead;
  const l2 = (await leads.captureLead(leads.leadCaptureSchema.parse({ ...base, name: "Bala K", mobile: "9876500001" }))).lead;
  const l3 = (await leads.captureLead(leads.leadCaptureSchema.parse({ ...base, name: "Chitra M", mobile: "9876500002", assigneeId: "" }))).lead;
  const act = (o: Record<string, string>) => leads.activitySchema.parse({ occurredAt: "", callOutcome: "", body: "", projectId: "", customerResponse: "", templateName: "", newStatus: "", reason: "", ...o });
  const plan = (o: Record<string, string>) => fus.followUpPlanSchema.parse({ dueAt: local(2 * H), action: "Call back", channel: "CALL", assigneeId: "", ...o });
  const closeIn = (o: Record<string, string>) => fus.completeSchema.parse({ outcome: "", nextDueAt: "", nextAction: "", nextChannel: "", nextAssigneeId: "", ...o });

  console.log("\nPermissions");
  await t("Signed-out callers cannot read the worklist, visits, matching or templates", async () => {
    testCookies.clear();
    await rejects(fus.listFollowUps({ skip: 0, take: 10 }), /session|sign in/i, "follow-ups");
    await rejects(sv.listVisits({ skip: 0, take: 10 }), /session|sign in/i, "visits");
    await rejects(match.matchProjects(match.requirementSchema.parse({})), /session|sign in/i, "matching");
    await rejects(comm.listTemplates(), /session|sign in/i, "templates");
    await signInAs(priya.id);
  });
  await t("Admin and Super Admin hold the Phase 2 permissions; nobody else is defined", () => {
    for (const role of ["ADMIN", "SUPER_ADMIN"] as const)
      for (const m of ["followups", "siteVisits", "matching"] as const) for (const a of ["view", "create", "edit"] as const) ok(can(role, m, a), `${role} ${m} ${a}`);
  });

  console.log("\nProject matching & nearby discovery");
  await t("Distance and size helpers", () => {
    const km = match.haversineKm({ lat: 12.9698, lng: 77.75 }, { lat: 12.8601, lng: 77.7864 });
    ok(km > 12 && km < 13.5, `Whitefield–Sarjapur ≈ 12.8 km, got ${km}`);
    eq(match.parseSizeSqft("30x40"), 1200, "30x40"); eq(match.parseSizeSqft("1,500 sqft"), 1500, "sqft");
    eq(match.parseSizeSqft("200 sq yd"), 1800, "sq yd"); eq(match.parseSizeSqft("5 cents"), 2178, "cents"); eq(match.parseSizeSqft("abc"), null, "junk");
  });
  let l1Match!: Awaited<ReturnType<typeof match.matchProjects>>;
  await t("Lead requirement: exact, close and nearby projects are distinguished; misses are excluded with reasons", async () => {
    const { req } = await match.requirementFromLead(l1.id);
    l1Match = await match.matchProjects(req);
    const cat = new Map(l1Match.matches.map((m) => [m.project.id, m.category]));
    eq(cat.get(heights.id), "EXACT", "Heights exact (3 BHK in budget, in Whitefield, available)");
    eq(cat.get(towers.id), "NEARBY", "Towers is a nearby alternative (Brookefield, ~3.5 km, 5% over budget)");
    eq(cat.get(noRegister.id), "CLOSE", "no unit register → availability unconfirmed → close");
    ok(!cat.has(meadows.id) && !cat.has(villas.id) && !cat.has(soldOut.id), "plots, villas and sold-out excluded");
    ok(!cat.has(internal.id) && !l1Match.excluded.some((e) => e.project.id === internal.id), "internal project is not a candidate");
    const so = l1Match.excluded.find((e) => e.project.id === soldOut.id)!;
    ok(so.reasons.some((r) => /No units available/.test(r)), "sold-out reason");
    const h = l1Match.matches.find((m) => m.project.id === heights.id)!;
    eq(h.matchingUnits, 2, "two available 3 BHK units"); eq(h.priceFrom, 9500000, "cheapest matching unit"); eq(h.stale, false, "fresh");
    const tw = l1Match.matches.find((m) => m.project.id === towers.id)!;
    eq(tw.stale, true, "Towers verification is stale"); ok(tw.distanceKm! > 3 && tw.distanceKm! < 4, `distance ${tw.distanceKm}`);
    eq(l1Match.matches[0].project.id, heights.id, "exact matches first");
  });
  await t("Radius limits nearby alternatives; including not-live projects is explicit", async () => {
    const { req } = await match.requirementFromLead(l1.id);
    const tight = await match.matchProjects({ ...req, radiusKm: 2 });
    ok(!tight.matches.some((m) => m.project.id === towers.id), "Towers outside 2 km");
    const wide = await match.matchProjects({ ...req, includeNotLive: true });
    ok(wide.matches.some((m) => m.project.id === internal.id), "internal shown when asked");
  });
  await t("Plot requirement with size and a map pin finds the plotted project", async () => {
    const r = await match.matchProjects(match.requirementSchema.parse({ propertyType: "PLOT", budgetMax: "5000000", size: "30x40", pin: "12.86, 77.79", radiusKm: "10" }));
    const m = r.matches.find((x) => x.project.id === meadows.id);
    eq(m?.category, "EXACT", "Meadows exact"); eq(m?.matchingUnits, 1, "only the 1200 sqft plot fits");
    await rejects(match.matchProjects(match.requirementSchema.parse({ pin: "somewhere nice" })), /coordinates|Google Maps/, "bad pin");
  });

  console.log("\nSharing projects & customer responses");
  const snap = () => new Map(l1Match.matches.map((m) => [m.project.id, { category: m.category!, distanceKm: m.distanceKm, matchingUnits: m.matchingUnits, priceFrom: m.priceFrom }]));
  await t("Stale inventory needs explicit confirmation before sharing", async () => {
    await leads.addActivity(l1.id, act({ type: "CALL_OUTBOUND", callOutcome: "CONNECTED", newStatus: "CONNECTED" }));
    await rejects(match.shareProjects(l1.id, match.shareSchema.parse({ projectIds: [heights.id, towers.id], channel: "WHATSAPP" }), snap()), /last verified/, "stale");
    eq(await prisma.projectSuggestion.count(), 0, "nothing recorded");
  });
  await t("Share two projects: snapshot kept, timeline written, lead moves to Options Shared", async () => {
    eq(await match.shareProjects(l1.id, match.shareSchema.parse({ projectIds: [heights.id, towers.id], channel: "WHATSAPP", confirmStale: "on", note: "Sent brochures" }), snap()), 2, "shared");
    const s = await prisma.projectSuggestion.findMany({ where: { leadId: l1.id }, orderBy: { matchType: "asc" } });
    eq(s.length, 2, "two suggestions"); eq(s[0].matchType, "EXACT", "exact"); eq(s[1].matchType, "NEARBY", "nearby"); eq(s[1].staleConfirmed, true, "stale confirmed");
    eq(await prisma.leadActivity.count({ where: { leadId: l1.id, type: "PROJECT_SHARED" } }), 2, "two timeline entries");
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } })).status, "OPTIONS_SHARED", "status");
  });
  await t("Re-sharing updates the same suggestion; not-live projects cannot be shared", async () => {
    await match.shareProjects(l1.id, match.shareSchema.parse({ projectIds: [heights.id], channel: "CALL" }), snap());
    const s = await prisma.projectSuggestion.findUniqueOrThrow({ where: { leadId_projectId: { leadId: l1.id, projectId: heights.id } } });
    eq(s.shareCount, 2, "share count"); eq(s.channel, "CALL", "latest channel");
    await rejects(match.shareProjects(l1.id, match.shareSchema.parse({ projectIds: [internal.id], channel: "CALL" }), snap()), /live for CRM/, "internal");
  });
  await t("Rejecting one project records the reason and never closes the lead", async () => {
    const s = await prisma.projectSuggestion.findUniqueOrThrow({ where: { leadId_projectId: { leadId: l1.id, projectId: towers.id } } });
    await rejects(match.recordSuggestionResponse(s.id, match.responseSchema.parse({ response: "NOT_INTERESTED" })), /why/, "reason needed");
    await match.recordSuggestionResponse(s.id, match.responseSchema.parse({ response: "NOT_INTERESTED", note: "Too far from school" }));
    const after = await prisma.projectSuggestion.findUniqueOrThrow({ where: { id: s.id } });
    eq(after.response, "NOT_INTERESTED", "response"); ok(after.respondedAt, "responded at");
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } })).status, "OPTIONS_SHARED", "lead still open");
    ok(await prisma.leadActivity.findFirst({ where: { leadId: l1.id, type: "PROJECT_RESPONSE", customerResponse: "Too far from school" } }), "response on timeline");
  });

  console.log("\nFollow-ups");
  let fu1!: { id: string; code: string };
  await t("Schedule a follow-up: code, owner defaults to the lead owner, timeline entry", async () => {
    fu1 = await fus.scheduleFollowUp(l1.id, plan({ action: "Share revised price sheet" }));
    const f = await prisma.followUp.findUniqueOrThrow({ where: { id: fu1.id } });
    eq(f.code, "FU-00001", "code"); eq(f.assigneeId, priya.id, "owner"); eq(f.status, "PENDING", "pending");
    ok(await prisma.leadActivity.findFirst({ where: { followUpId: f.id, type: "FOLLOW_UP_SCHEDULED" } }), "timeline");
  });
  await t("One pending follow-up per lead (service and database); past times refused", async () => {
    await rejects(fus.scheduleFollowUp(l1.id, plan({})), /already has a pending follow-up/, "service");
    await rejects(prisma.followUp.create({ data: { code: "FU-X", leadId: l1.id, dueAt: new Date(), action: "x" } }), /Unique constraint/, "db index");
    await rejects(fus.scheduleFollowUp(l2.id, plan({ dueAt: local(-3 * H) })), /past/, "past");
  });
  await t("Database rules: pending/closed consistency, no delete", async () => {
    await rejects(prisma.followUp.update({ where: { id: fu1.id }, data: { closedAt: new Date() } }), /followup_closed_ck/, "closed stamp needs status");
    await rejects(prisma.followUp.delete({ where: { id: fu1.id } }), /cannot be deleted/, "no delete");
  });
  await t("Worklist: due today, overdue, upcoming and unassigned are derived on IST days", async () => {
    // Overdue and today items for the worklist (inserted directly: the service refuses past dates).
    await prisma.followUp.create({ data: { code: "FU-90001", leadId: l2.id, dueAt: new Date(Date.now() - 3 * D), action: "Old call", assigneeId: ravi.id } });
    await fus.scheduleFollowUp(l3.id, plan({ dueAt: local(5 * D), action: "Check loan approval" }));
    const r = await fus.listFollowUps({ view: "overdue", skip: 0, take: 50 });
    eq(r.counts.overdue, 1, "overdue"); eq(r.rows[0].lead.id, l2.id, "overdue row");
    eq(r.counts.unassigned, 1, "unassigned (lead 3 has no owner)"); eq(r.counts.upcoming >= 1, true, "upcoming");
    const mine = await fus.listFollowUps({ view: "all", assignee: "me", skip: 0, take: 50 });
    ok(mine.rows.every((x) => x.assignee?.id === priya.id), "my filter");
    const q = await fus.listFollowUps({ view: "all", q: "Bala", skip: 0, take: 50 });
    eq(q.total, 1, "search by customer");
  });
  await t("Postpone keeps the original time in history and counts postponements", async () => {
    const before = await prisma.followUp.findUniqueOrThrow({ where: { id: fu1.id } });
    ok(!fus.postponeSchema.safeParse({ dueAt: local(D) }).success, "reason required");
    await fus.postponeFollowUp(fu1.id, fus.postponeSchema.parse({ dueAt: local(D), reason: "Customer travelling" }));
    const f = await prisma.followUp.findUniqueOrThrow({ where: { id: fu1.id } });
    eq(f.postponeCount, 1, "count"); ok(f.dueAt > before.dueAt, "moved");
    const a = await prisma.leadActivity.findFirstOrThrow({ where: { followUpId: fu1.id, type: "FOLLOW_UP_POSTPONED" } });
    ok(a.body!.includes("Customer travelling") && a.body!.includes("moved from"), "history keeps old and new time");
  });
  await t("Complete with the next follow-up in one step", async () => {
    ok(!fus.completeSchema.safeParse({ outcome: "Spoke", nextDueAt: local(2 * D), nextAction: "" }).success, "schema guards next action");
    await fus.closeFollowUp(fu1.id, "COMPLETED", closeIn({ outcome: "Price sheet sent", nextDueAt: local(2 * D), nextAction: "Confirm visit date" }));
    const f = await prisma.followUp.findUniqueOrThrow({ where: { id: fu1.id } });
    eq(f.status, "COMPLETED", "closed"); eq(f.closedById, priya.id, "closed by"); eq(f.outcome, "Price sheet sent", "outcome");
    const next = await prisma.followUp.findFirstOrThrow({ where: { leadId: l1.id, status: "PENDING" } });
    eq(next.action, "Confirm visit date", "next scheduled"); eq(next.assigneeId, priya.id, "same owner");
    await rejects(fus.closeFollowUp(fu1.id, "COMPLETED", closeIn({ outcome: "again" })), /already completed/, "no double close");
  });
  await t("Logging a call can complete the pending follow-up and set the next one", async () => {
    await rejects(leads.addActivity(l1.id, act({ type: "CALL_OUTBOUND", callOutcome: "BUSY", nextDueAt: local(3 * D), nextAction: "Retry" })), /still pending/, "must tick completion");
    await leads.addActivity(l1.id, act({ type: "CALL_OUTBOUND", callOutcome: "CONNECTED", body: "Confirmed Saturday", completeFollowUp: "on", nextDueAt: local(3 * D), nextAction: "Send visit reminder", nextChannel: "WHATSAPP" }));
    const closed = await prisma.followUp.findMany({ where: { leadId: l1.id, status: "COMPLETED" } });
    eq(closed.length, 2, "previous completed by the call"); ok(closed.some((c) => c.outcome?.includes("Confirmed Saturday")), "outcome from call");
    eq((await prisma.followUp.findFirstOrThrow({ where: { leadId: l1.id, status: "PENDING" } })).channel, "WHATSAPP", "next one");
  });
  await t("Mark missed, reassign and cancel", async () => {
    const overdue = await prisma.followUp.findFirstOrThrow({ where: { code: "FU-90001" } });
    await fus.closeFollowUp(overdue.id, "MISSED", fus.missSchema.parse({ outcome: "No answer all day", nextDueAt: "", nextAction: "", nextChannel: "", nextAssigneeId: "" }));
    eq((await prisma.followUp.findUniqueOrThrow({ where: { id: overdue.id } })).status, "MISSED", "missed");
    const l3fu = await prisma.followUp.findFirstOrThrow({ where: { leadId: l3.id, status: "PENDING" } });
    eq(await fus.reassignFollowUps([l3fu.id], ravi.id), 1, "reassigned");
    eq((await prisma.followUp.findUniqueOrThrow({ where: { id: l3fu.id } })).assigneeId, ravi.id, "owner");
    await rejects(fus.reassignFollowUps([overdue.id], ravi.id), /Only pending/, "closed cannot be reassigned");
    await fus.cancelFollowUp(l3fu.id, "Customer asked to pause");
    eq((await prisma.followUp.findUniqueOrThrow({ where: { id: l3fu.id } })).status, "CANCELLED", "cancelled");
  });
  await t("Employee-wise follow-up report and in-app reminders", async () => {
    const r = await fus.followUpReport("all");
    const p = r.rows.find((x) => x.assigneeId === priya.id)!;
    eq(p.completed, 2, "priya completed"); eq(p.openNow, 1, "priya open"); eq(p.postponed, 1, "postponed");
    const rv = r.rows.find((x) => x.assigneeId === ravi.id)!;
    eq(rv.missed, 1, "ravi missed"); eq(rv.cancelled, 1, "ravi cancelled");
    const rem = await fus.myReminders();
    eq(rem?.overdue, 0, "no overdue for priya");
  });

  console.log("\nSite visits");
  let v1!: { id: string; code: string };
  const sched = (o: Record<string, string>) => sv.visitScheduleSchema.parse({ projectId: heights.id, unitId: "", scheduledAt: local(D), coordinatorId: ravi.id, notes: "", ...o });
  await t("Unit must belong to the visited project; inactive projects refused", async () => {
    await rejects(sv.scheduleVisit(l1.id, sched({ unitId: t1.id })), /does not belong/, "unit");
    await rejects(sv.scheduleVisit(l1.id, sched({ projectId: "nope" })), /active project/, "missing project");
  });
  await t("Schedule a visit: code, lead moves to Site Visit Scheduled, funnel stamp, timeline", async () => {
    v1 = await sv.scheduleVisit(l1.id, sched({ unitId: h1.id, notes: "Pickup from metro" }));
    eq(v1.code, "SV-00001", "code");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } });
    eq(lead.status, "SITE_VISIT_SCHEDULED", "status"); ok(lead.visitScheduledAt, "stamp");
    ok(await prisma.leadActivity.findFirst({ where: { siteVisitId: v1.id, type: "SITE_VISIT_SCHEDULED" } }), "timeline");
    await rejects(sv.scheduleVisit(l1.id, sched({})), /already scheduled/, "one open visit per project");
  });
  let v2!: { id: string; code: string };
  await t("Reschedule keeps the original (Rescheduled) and links a new visit", async () => {
    v2 = await sv.rescheduleVisit(v1.id, sv.visitRescheduleSchema.parse({ scheduledAt: local(2 * D), coordinatorId: "", reason: "Customer busy" }));
    const old1 = await prisma.siteVisit.findUniqueOrThrow({ where: { id: v1.id } });
    eq(old1.status, "RESCHEDULED", "old status"); eq(old1.closeReason, "Customer busy", "reason");
    const nv = await prisma.siteVisit.findUniqueOrThrow({ where: { id: v2.id } });
    eq(nv.rescheduledFromId, v1.id, "linked"); eq(nv.coordinatorId, ravi.id, "coordinator carried"); eq(nv.unitId, h1.id, "unit carried");
  });
  await t("No-show cannot be recorded before the visit time", () =>
    rejects(sv.closeVisit(v2.id, "NO_SHOW", sv.visitCloseSchema.parse({ reason: "x", nextDueAt: "", nextAction: "", nextChannel: "", nextAssigneeId: "" })), /after its scheduled time/, "early no-show"));
  await t("Completing a visit requires feedback, interest and the next step", () => {
    ok(!sv.visitCompleteSchema.safeParse({ visitedAt: local(-H), interestLevel: "HIGH", feedback: "Liked it" }).success, "next step required");
    ok(!sv.visitCompleteSchema.safeParse({ visitedAt: local(-H), feedback: "x", nextDueAt: local(D), nextAction: "Call" }).success, "interest required");
  });
  await t("Complete a visit: outcome saved, lead → Site Visit Completed, pending follow-up answered, post-visit follow-up created", async () => {
    await sv.completeVisit(v2.id, sv.visitCompleteSchema.parse({
      visitedAt: local(-H), interestLevel: "HIGH", feedback: "Loved the clubhouse", objections: "Price slightly high", preferredUnit: "U1", evidenceNote: "Photo at gate",
      nextDueAt: local(D), nextAction: "Negotiate final price", nextChannel: "CALL", nextAssigneeId: "",
    }));
    const v = await prisma.siteVisit.findUniqueOrThrow({ where: { id: v2.id } });
    eq(v.status, "COMPLETED", "status"); eq(v.interestLevel, "HIGH", "interest"); ok(v.visitedAt, "visited at");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } });
    eq(lead.status, "SITE_VISIT_COMPLETED", "lead status"); ok(lead.visitedAt, "funnel stamp");
    const post = await prisma.followUp.findFirstOrThrow({ where: { leadId: l1.id, status: "PENDING" } });
    eq(post.siteVisitId, v2.id, "post-visit follow-up linked"); eq(post.action, "Negotiate final price", "next step");
    ok(await prisma.followUp.findFirst({ where: { leadId: l1.id, status: "COMPLETED", outcome: { contains: "SV-00002" } } }), "earlier follow-up answered by the visit");
    await rejects(sv.completeVisit(v2.id, sv.visitCompleteSchema.parse({ visitedAt: local(-H), interestLevel: "LOW", feedback: "x", nextDueAt: local(D), nextAction: "y" })), /already completed/, "no double completion");
  });
  await t("Database rules: completed visits need a visit time; visits cannot be deleted", async () => {
    await rejects(prisma.siteVisit.update({ where: { id: v2.id }, data: { visitedAt: null } }), /sitevisit_completed_ck/, "visitedAt");
    await rejects(prisma.siteVisit.delete({ where: { id: v1.id } }), /cannot be deleted/, "no delete");
  });
  await t("Cancelling the only scheduled visit moves the lead back to Follow-up", async () => {
    await leads.addActivity(l2.id, act({ type: "CALL_OUTBOUND", callOutcome: "CONNECTED", newStatus: "QUALIFIED" }));
    const v = await sv.scheduleVisit(l2.id, sched({ projectId: towers.id }));
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: l2.id } })).status, "SITE_VISIT_SCHEDULED", "scheduled");
    await sv.closeVisit(v.id, "CANCELLED", sv.visitCloseSchema.parse({ reason: "Car broke down", nextDueAt: local(D), nextAction: "Rebook visit", nextChannel: "", nextAssigneeId: "" }));
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: l2.id } })).status, "FOLLOW_UP", "released");
    eq((await prisma.followUp.findFirstOrThrow({ where: { leadId: l2.id, status: "PENDING" } })).action, "Rebook visit", "next follow-up");
  });
  await t("Visit evidence can be attached to the visit", async () => {
    const f = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], "gate.jpg", { type: "image/jpeg" });
    const d = await docs.uploadDocument({ siteVisitId: v2.id }, "VISIT_EVIDENCE", f);
    eq(d.siteVisitId, v2.id, "linked"); ok(await docs.getDocumentForDownload(d.id), "downloadable with visit permission");
  });
  await t("Closing a lead cancels its open follow-up and scheduled visits (history kept)", async () => {
    const v = await sv.scheduleVisit(l2.id, sched({ projectId: heights.id }));
    await leads.changeLeadStatus(l2.id, "DROPPED", "Bought elsewhere");
    eq((await prisma.siteVisit.findUniqueOrThrow({ where: { id: v.id } })).status, "CANCELLED", "visit cancelled");
    eq(await prisma.followUp.count({ where: { leadId: l2.id, status: "PENDING" } }), 0, "no pending follow-up");
    ok(await prisma.leadActivity.findFirst({ where: { leadId: l2.id, type: "FOLLOW_UP_CANCELLED", source: "SYSTEM" } }), "cancellation on timeline");
    await rejects(fus.scheduleFollowUp(l2.id, plan({})), /Reopen the lead/, "closed lead");
  });
  await t("Visit report: scheduled vs completed, project-wise, conversion and pending post-visit follow-ups", async () => {
    // A confirmed booking (Phase 3) marks the enquiry Booked and closes its open follow-ups.
    const commission = await import("@/lib/services/commission");
    const bk = await import("@/lib/services/bookings");
    const { istToday } = await import("@/lib/format");
    const ymd = (o: number) => new Date(istToday().getTime() + o * D).toISOString().slice(0, 10);
    await commission.createRule(commission.ruleSchema.parse({ projectId: heights.id, commissionType: "PERCENTAGE", rate: "2", fixedAmount: "", applicableCategory: "", trigger: "BOOKING", triggerNotes: "", paymentTerms: "", paymentDueDays: "", effectiveFrom: ymd(-30), effectiveTo: "", notes: "", applicablePropertyType: "" }));
    const b = await bk.createBooking(bk.bookingSchema.parse({ leadId: l1.id, unitId: h1.id, bookingDate: ymd(0), saleValue: "9500000", bookingAmount: "", paymentDate: "", developerRef: "SB-1", agreementDate: "", notes: "" }));
    await bk.confirmBooking(b.id);
    const r = await sv.visitReport("all");
    eq(r.total.scheduled, 3, "rescheduled original not double-counted"); eq(r.rescheduled, 1, "rescheduled");
    eq(r.total.completed, 1, "completed"); eq(r.total.cancelled, 2, "cancelled");
    eq(r.projects.find((p) => p.id === heights.id)?.scheduled, 2, "heights visits");
    eq(r.conversion.visitedLeads, 1, "visited leads"); eq(r.conversion.bookedLeads, 1, "booked after visit");
    eq(r.pendingPost, 0, "booking cancelled the post-visit follow-up");
    eq(r.interest.find((i) => i.key === "HIGH")?.count, 1, "interest breakdown");
  });

  console.log("\nWhatsApp templates & communication log");
  const tpl = (o: Record<string, string>) => comm.templateSchema.parse({ name: "Intro", category: "GREETING", language: "English", body: "Hi {{customer_name}}, this is {{agent_name}} about {{project_name}}.", isActive: "on", ...o });
  let tmpl!: { id: string };
  await t("Template library validates placeholders", async () => {
    ok(!comm.templateSchema.safeParse({ name: "X", category: "GREETING", language: "English", body: "Hi {{custmer}}" }).success, "typo caught");
    tmpl = await comm.createTemplate(tpl({}));
    await rejects(comm.createTemplate(tpl({})), /Unique constraint|already exists/, "unique name");
  });
  await t("Placeholders fill from the lead", async () => {
    const vars = await comm.templateVars(l3.id, "Priya Caller");
    eq(vocab.renderTemplate("Hi {{customer_name}} — {{project_name}}", vars), "Hi Chitra — Sunrise Heights", "rendered");
  });
  await t("Record a manual WhatsApp: template, outcome and text on the timeline; append-only", async () => {
    const send = (o: Record<string, string>) => comm.sendSchema.parse({ templateId: tmpl.id, projectId: "", message: "Hi Chitra", outcome: "SENT", note: "", nextDueAt: "", nextAction: "", nextChannel: "", nextAssigneeId: "", ...o });
    ok(!comm.sendSchema.safeParse({ templateId: tmpl.id, message: "Hi {{customer_name}}", outcome: "SENT" }).success, "unfilled placeholder refused");
    const a = await comm.recordWhatsApp(l3.id, send({ outcome: "DELIVERED" }));
    eq(a.templateName, "Intro", "template name"); eq(a.messageOutcome, "DELIVERED", "outcome"); eq(a.templateId, tmpl.id, "template link");
    await rejects(prisma.leadActivity.update({ where: { id: a.id }, data: { messageOutcome: "READ" } }), /append-only|cannot be/i, "append-only");
    await comm.updateTemplate(tmpl.id, tpl({ isActive: "" }));
    await rejects(comm.recordWhatsApp(l3.id, send({})), /inactive/, "inactive template");
    await rejects(prisma.whatsAppTemplate.delete({ where: { id: tmpl.id } }), /cannot be deleted/, "templates kept");
  });
  await t("Communication log lists calls and messages with filters", async () => {
    const all = await comm.listCommunications({ preset: "all", skip: 0, take: 100 });
    ok(all.byType.WHATSAPP_SENT === 1 && all.byType.CALL_OUTBOUND >= 3, "counts by type");
    const wa = await comm.listCommunications({ preset: "all", type: "WHATSAPP_SENT", skip: 0, take: 100 });
    eq(wa.total, 1, "type filter"); eq(wa.rows[0].lead.customer.name, "Chitra M", "row");
    const byTpl = await comm.listCommunications({ preset: "all", template: tmpl.id, skip: 0, take: 100 });
    eq(byTpl.total, 1, "template filter");
  });
  console.log("\nDashboard");
  await t("Follow-up and visit KPIs match the records; team performance counts follow-ups and visits", async () => {
    const d = await dash.getDashboard({ range: "all" });
    const { istDayStart } = await import("@/lib/format");
    const today = istDayStart();
    eq(d.crm.followUps.overdue, await prisma.followUp.count({ where: { status: "PENDING", dueAt: { lt: today } } }), "overdue");
    eq(d.crm.followUps.completed, await prisma.followUp.count({ where: { status: "COMPLETED" } }), "completed");
    eq(d.crm.visits.scheduled, 3, "scheduled excl. rescheduled"); eq(d.crm.visits.completed, 1, "completed");
    eq(d.crm.visits.bookedAfterVisit, 1, "booked after visit"); eq(d.crm.visits.conversion, 1, "100% conversion");
    const p = d.leads.team.find((u) => u.id === priya.id)!;
    eq(p.followUps, await prisma.followUp.count({ where: { status: "COMPLETED", assigneeId: priya.id } }), "priya follow-ups");
    eq(d.leads.team.find((u) => u.id === ravi.id)!.visits, 1, "ravi coordinated one completed visit");
    const filtered = await dash.getDashboard({ range: "all", owner: ravi.id });
    eq(filtered.crm.visits.completed, 1, "coordinator filter");
  });

  console.log("\nLegacy import");
  await t("A readable next follow-up date on an open legacy lead becomes a pending follow-up; closed leads and unreadable dates do not", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("All Leads");
    [["Customer Name", "Contact", "Lead Received Date", "Next Follow Up", "Lead Status", "Assigned To"],
     ["Old Lead One", "9811111111", "01/03/2025", "12/03/2025", "Follow up", "Priya Caller"],
     ["Old Lead Two", "9822222222", "01/03/2025", "next week", "Follow up", ""],
     ["Old Lead Three", "9833333333", "01/03/2025", "15/03/2025", "Not interested", ""]].forEach((row) => ws.addRow(row));
    const file = new File([(await wb.xlsx.writeBuffer()) as ArrayBuffer], "legacy.xlsx");
    const b = await imp.previewLeadImport(file);
    const res = await imp.commitLeadImport(b.id);
    eq((res as { followUps: number }).followUps, 1, "one follow-up created");
    const fu = await prisma.followUp.findFirstOrThrow({ where: { lead: { customer: { name: "Old Lead One" } } } });
    eq(fu.status, "PENDING", "pending"); eq(fu.assigneeId, priya.id, "owner from workbook"); ok(fu.dueAt < new Date(), "past date shows as overdue");
    eq(await prisma.followUp.count({ where: { lead: { customer: { name: { in: ["Old Lead Two", "Old Lead Three"] } } } } }), 0, "unreadable/closed skipped");
  });
  await t("Every Phase 2 change is in the audit log", async () => {
    for (const e of ["FollowUp", "SiteVisit", "WhatsAppTemplate"]) ok(await prisma.auditLog.count({ where: { entity: e } }), `${e} audited`);
    ok(await prisma.auditLog.findFirst({ where: { action: "SHARE", entity: "Lead" } }), "share audited");
    ok(await prisma.auditLog.findFirst({ where: { action: "POSTPONE" } }), "postpone audited");
  });
  void superAdmin;

  console.log(`\n${pass} passed, ${failures.length} failed`);
  await prisma.$disconnect();
  if (failures.length) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
