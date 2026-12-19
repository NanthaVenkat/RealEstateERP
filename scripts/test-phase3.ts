/**
 * Phase 3 acceptance tests: bookings & conversion, commission (expected → invoiced → received → outstanding),
 * operating expenses with approval and budgets, the monthly financial report, and the database rules behind them.
 * Runs the real service layer against the scratch database bbit_erp_test (recreated on every run).
 *   npm run test:phase3      (local PostgreSQL must be running: npm run db:start)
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
  const leads = await import("@/lib/services/leads");
  const commission = await import("@/lib/services/commission");
  const bk = await import("@/lib/services/bookings");
  const rcv = await import("@/lib/services/receivables");
  const ex = await import("@/lib/services/expenses");
  const fin = await import("@/lib/services/finance");
  const inv = await import("@/lib/services/inventory");
  const dash = await import("@/lib/services/dashboard");
  const { istToday } = await import("@/lib/format");
  const { can } = await import("@/lib/rbac");

  const signInAs = async (userId: string) => { testCookies.clear(); await auth.createSession(userId); };
  const D = 86400_000;
  const today = istToday();
  const day = (offset: number) => new Date(today.getTime() + offset * D);
  const ymd = (offset: number) => day(offset).toISOString().slice(0, 10);
  const pw = await auth.hashPassword("TestPass1234");

  const superAdmin = await prisma.user.create({ data: { name: "Test Super", email: "super@test.local", role: "SUPER_ADMIN", passwordHash: pw } });
  const priya = await prisma.user.create({ data: { name: "Priya Sales", email: "priya@test.local", role: "ADMIN", passwordHash: pw } });
  const fiona = await prisma.user.create({ data: { name: "Fiona Finance", email: "fiona@test.local", role: "ADMIN", passwordHash: pw } });
  const dev = await prisma.developer.create({ data: { code: "DEV-0001", companyName: "Sunrise Builders", contactPerson: "A", mobile: "+919800000001", city: "Bengaluru", status: "ACTIVE" } });
  const dev2 = await prisma.developer.create({ data: { code: "DEV-0002", companyName: "Lakeview Estates", contactPerson: "B", mobile: "+919800000002", city: "Bengaluru", status: "ACTIVE" } });
  let n = 0;
  const mkProject = (name: string, o: Record<string, unknown>) => prisma.project.create({
    data: {
      code: `PRJ-${String(++n).padStart(4, "0")}`, projectCode: `P${n}`, developerId: dev.id, name, projectType: "APARTMENTS", address: "Addr", locality: "Whitefield", city: "Bengaluru",
      pinCode: "560066", mapsUrl: "https://maps.google.com/?q=12.97,77.75", status: "ACTIVE", visibility: "LIVE_FOR_CRM", ...o,
    },
  });
  const heights = await mkProject("Sunrise Heights", {});
  const meadows = await mkProject("Sunrise Meadows", { projectType: "PLOTS", locality: "Sarjapur" });
  const lake = await mkProject("Lakeview Villas", { projectType: "VILLAS", developerId: dev2.id });
  let u = 0;
  const unit = (projectId: string, o: Record<string, unknown> = {}) => prisma.unit.create({ data: { projectId, unitNumber: `U${++u}`, propertyType: "APARTMENT", bhk: 3, price: 9500000, ...o } });
  const h1 = await unit(heights.id), h2 = await unit(heights.id), h3 = await unit(heights.id), h4 = await unit(heights.id), hSold = await unit(heights.id, { status: "SOLD" });
  const m1 = await unit(meadows.id, { propertyType: "PLOT", bhk: null, plotArea: 1200, price: 4800000 });
  const v1 = await unit(lake.id, { propertyType: "VILLA" });

  await signInAs(superAdmin.id);
  const rule = (o: Record<string, string>) => commission.ruleSchema.parse({ commissionType: "PERCENTAGE", rate: "2", fixedAmount: "", applicableCategory: "", trigger: "BOOKING", triggerNotes: "", paymentTerms: "", paymentDueDays: "", effectiveFrom: ymd(-200), effectiveTo: "", notes: "", applicablePropertyType: "", ...o });
  const hRule = await commission.createRule(rule({ projectId: heights.id }));
  const hRule2 = await commission.reviseRule(hRule.id, commission.revisionSchema.parse({ commissionType: "PERCENTAGE", rate: "2.5", fixedAmount: "", applicableCategory: "", trigger: "BOOKING", triggerNotes: "", paymentTerms: "", paymentDueDays: "45", effectiveFrom: ymd(-30), effectiveTo: "", notes: "", revisionReason: "Revised agreement Q4" }));
  await commission.createRule(rule({ projectId: meadows.id, commissionType: "FIXED", rate: "", fixedAmount: "50000", trigger: "REGISTRATION", applicablePropertyType: "PLOT", paymentDueDays: "15" }));

  await signInAs(priya.id);
  const base = {
    name: "Anita Rao", mobile: "9876543210", altMobile: "", email: "", city: "Bengaluru", assigneeId: priya.id, remarks: "",
    receivedAt: leads.toIstLocal(new Date(Date.now() - 120 * D)), source: "FACEBOOK", campaignId: "", developerId: "", projectId: heights.id, priority: "WARM",
    propertyType: "APARTMENT", budgetMin: "", budgetMax: "", preferredArea: "", preferredCity: "", bhk: "", plotSize: "", facing: "", purpose: "", timeline: "", preferences: "",
  };
  const mk = async (name: string, mobile: string, o: Record<string, string> = {}) => (await leads.captureLead(leads.leadCaptureSchema.parse({ ...base, name, mobile, ...o }))).lead;
  const la = await mk("Anita Rao", "9876543210");
  const lb = await mk("Bala K", "9876500001");
  const lc = await mk("Chitra M", "9876500002", { projectId: meadows.id });
  const ld = await mk("Dev P", "9876500003");
  const lDropped = await mk("Esha D", "9876500004");
  await leads.changeLeadStatus(lDropped.id, "DROPPED", "Bought elsewhere");
  const booking = (o: Record<string, string>) => bk.bookingSchema.parse({ bookingAmount: "", paymentDate: "", developerRef: "", agreementDate: "", notes: "", ...o });

  console.log("\nPermissions");
  await t("Signed-out callers cannot read bookings, invoices, expenses or the financial report", async () => {
    testCookies.clear();
    await rejects(bk.listBookings({ skip: 0, take: 10 }), /session|sign in/i, "bookings");
    await rejects(rcv.listInvoices({ skip: 0, take: 10 }), /session|sign in/i, "invoices");
    await rejects(ex.listExpenses({ skip: 0, take: 10 }), /session|sign in/i, "expenses");
    await rejects(fin.monthlyFinancials(undefined, undefined), /session|sign in/i, "finance");
    await signInAs(priya.id);
  });
  await t("Admin and Super Admin hold booking, commission and finance permissions", () => {
    for (const role of ["ADMIN", "SUPER_ADMIN"] as const)
      for (const m of ["bookings", "commission", "finance", "reports"] as const) for (const a of ["view", "create", "edit", "approve", "export"] as const) ok(can(role, m, a), `${role} ${m} ${a}`);
  });

  console.log("\nBookings");
  await t("A lead cannot be marked Booked by hand; it needs a confirmed booking", async () => {
    await rejects(leads.changeLeadStatus(la.id, "BOOKED", null), /Bookings & Sales/, "manual booked");
  });
  let bA!: { id: string; code: string };
  await t("Initiating a booking holds the unit, moves the enquiry to negotiation and resolves the commission rule by booking date", async () => {
    bA = await bk.createBooking(booking({ leadId: la.id, unitId: h1.id, bookingDate: ymd(-60), saleValue: "9,500,000", bookingAmount: "500000", paymentDate: ymd(-60) }));
    const b = await prisma.booking.findUniqueOrThrow({ where: { id: bA.id } });
    eq(b.status, "INITIATED", "status"); eq(b.commissionRuleId, hRule.id, "v1 rule (booking before revision)"); eq(Number(b.expectedCommission), 190000, "2% of 95 L");
    eq((await prisma.unit.findUniqueOrThrow({ where: { id: h1.id } })).status, "ON_HOLD", "unit held");
    ok(await prisma.unitStatusHistory.findFirst({ where: { unitId: h1.id, toStatus: "ON_HOLD", reason: { contains: b.code } } }), "unit history");
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: la.id } })).status, "NEGOTIATION", "lead negotiation");
    ok(await prisma.leadActivity.findFirst({ where: { leadId: la.id, type: "BOOKING_CREATED", bookingId: b.id } }), "timeline");
  });
  await t("Booking validation: amount ≤ sale value, no future dates, one live booking per unit, only available units, no closed enquiries", async () => {
    await rejects(() => booking({ leadId: lb.id, unitId: h2.id, bookingDate: ymd(-1), saleValue: "100", bookingAmount: "200" }), /cannot exceed the sale value/, "amount > sale");
    await rejects(bk.createBooking(booking({ leadId: lb.id, unitId: h2.id, bookingDate: ymd(2), saleValue: "9000000" })), /future/, "future date");
    await rejects(bk.createBooking(booking({ leadId: lb.id, unitId: h1.id, bookingDate: ymd(-1), saleValue: "9000000" })), /already held by booking/, "unit taken");
    await rejects(bk.createBooking(booking({ leadId: lb.id, unitId: hSold.id, bookingDate: ymd(-1), saleValue: "9000000" })), /Only available or on-hold/, "sold unit");
    await rejects(bk.createBooking(booking({ leadId: lDropped.id, unitId: h2.id, bookingDate: ymd(-1), saleValue: "9000000" })), /Reopen the enquiry/, "dropped lead");
  });
  await t("A unit held by a booking cannot be changed from the inventory screen", async () => {
    await signInAs(superAdmin.id);
    await rejects(inv.changeUnitStatus([h1.id], "AVAILABLE", "manual release"), /held by booking/, "manual release");
    await signInAs(priya.id);
  });
  await t("Confirmation needs developer evidence and a commission rule; it books the unit and marks the enquiry Booked", async () => {
    await rejects(bk.confirmBooking(bA.id), /developer's confirmation/, "no evidence");
    await bk.updateBooking(bA.id, { bookingDate: ymd(-60), saleValue: "9500000", bookingAmount: "500000", paymentDate: ymd(-60), developerRef: "SB/BF/1021", agreementDate: "", notes: "" });
    await bk.confirmBooking(bA.id);
    const b = await prisma.booking.findUniqueOrThrow({ where: { id: bA.id } });
    eq(b.status, "CONFIRMED", "confirmed"); ok(b.confirmedAt, "confirmedAt"); eq(b.triggerDate?.getTime(), day(-60).getTime(), "booking trigger = booking date");
    eq((await prisma.unit.findUniqueOrThrow({ where: { id: h1.id } })).status, "BOOKED", "unit booked");
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: la.id } });
    eq(lead.status, "BOOKED", "lead booked"); ok(lead.bookedAt, "bookedAt stamp");
  });
  let bB!: { id: string };
  await t("A later booking uses the revised rule version; a project without a rule cannot be confirmed", async () => {
    bB = await bk.createBooking(booking({ leadId: lb.id, unitId: h2.id, bookingDate: ymd(-10), saleValue: "8000000", developerRef: "SB/BF/1030" }));
    await bk.confirmBooking(bB.id);
    const b = await prisma.booking.findUniqueOrThrow({ where: { id: bB.id } });
    eq(b.commissionRuleId, hRule2.id, "v2 rule"); eq(Number(b.expectedCommission), 200000, "2.5% of 80 L");
    const bv = await bk.createBooking(booking({ leadId: ld.id, unitId: v1.id, bookingDate: ymd(-5), saleValue: "20000000", developerRef: "LV-1" }));
    await rejects(bk.confirmBooking(bv.id), /No commission rule covers/, "no rule");
    await bk.cancelBooking(bv.id, { reason: "Wrong project, re-entering" });
    eq((await prisma.unit.findUniqueOrThrow({ where: { id: v1.id } })).status, "AVAILABLE", "released");
  });
  await t("After confirmation the sale value is fixed; the enquiry status follows the booking", async () => {
    await bk.updateBooking(bA.id, { saleValue: "1", bookingAmount: "600000", paymentDate: ymd(-50), developerRef: "SB/BF/1021", agreementDate: "", notes: "Second instalment" });
    const b = await prisma.booking.findUniqueOrThrow({ where: { id: bA.id } });
    eq(Number(b.saleValue), 9500000, "sale value unchanged"); eq(Number(b.bookingAmount), 600000, "payment details editable");
    await rejects(leads.changeLeadStatus(la.id, "FOLLOW_UP", "Customer asking questions"), /Cancel the booking first/, "leave booked");
    const bD = await bk.createBooking(booking({ leadId: ld.id, unitId: h3.id, bookingDate: ymd(-3), saleValue: "9000000" }));
    await rejects(leads.changeLeadStatus(ld.id, "DROPPED", "No longer interested"), /Cancel the booking first/, "close with live booking");
    await bk.cancelBooking(bD.id, { reason: "Customer withdrew before confirmation" });
  });
  let bC!: { id: string };
  await t("Registration-triggered commission is earned only when the sale registers; registering marks the unit sold", async () => {
    bC = await bk.createBooking(booking({ leadId: lc.id, unitId: m1.id, bookingDate: ymd(-40), saleValue: "4800000", developerRef: "MDW-77" }));
    await bk.confirmBooking(bC.id);
    let b = await prisma.booking.findUniqueOrThrow({ where: { id: bC.id } });
    eq(Number(b.expectedCommission), 50000, "fixed commission"); eq(b.triggerDate, null, "not yet earned");
    const list = await rcv.invoiceableBookings(meadows.id);
    eq(list[0].earned, false, "not invoiceable yet");
    await rejects(rcv.createInvoice(rcv.invoiceSchema.parse({ projectId: meadows.id, invoiceNumber: "BBIT/M/1", invoiceDate: ymd(0), dueDate: "", taxAmount: "", notes: "", lineBooking: [bC.id], lineAmount: ["50000"] })), /not yet due/, "invoice before trigger");
    await rejects(bk.registerBooking(bC.id, { registrationDate: day(-41) }), /before the booking date/, "registration before booking");
    await bk.registerBooking(bC.id, { registrationDate: day(-20) });
    b = await prisma.booking.findUniqueOrThrow({ where: { id: bC.id } });
    eq(b.status, "REGISTERED", "registered"); eq(b.triggerDate?.getTime(), day(-20).getTime(), "trigger = registration");
    eq((await prisma.unit.findUniqueOrThrow({ where: { id: m1.id } })).status, "SOLD", "unit sold");
    await rejects(bk.cancelBooking(bC.id, { reason: "Testing registered cancel" }), /registered/, "registered cannot cancel");
  });

  console.log("\nCommission invoices & receipts");
  const invoice = (o: Record<string, unknown>) => rcv.invoiceSchema.parse({ projectId: heights.id, invoiceNumber: "BBIT/24-25/001", invoiceDate: ymd(-55), dueDate: "", taxAmount: "", notes: "", lineBooking: [], lineAmount: [], ...o });
  let inv1!: { id: string };
  await t("An invoice bills earned commission for one project; totals add tax; due date follows the rule's terms", async () => {
    await signInAs(fiona.id);
    await rejects(rcv.createInvoice(invoice({ lineBooking: [bA.id, bC.id], lineAmount: ["100000", "50000"] })), /another project/, "cross-project");
    await rejects(rcv.createInvoice(invoice({ lineBooking: [bA.id], lineAmount: ["190001"] })), /more than the uninvoiced/, "over expected");
    inv1 = await rcv.createInvoice(invoice({ lineBooking: [bA.id], lineAmount: ["100000"], taxAmount: "18000" }));
    const i = await prisma.commissionInvoice.findUniqueOrThrow({ where: { id: inv1.id } });
    eq(Number(i.amount), 100000, "amount"); eq(Number(i.totalAmount), 118000, "total incl. tax"); eq(i.status, "ISSUED", "issued");
    eq(i.dueDate.getTime(), day(-25).getTime(), "due = invoice date + 30 days (v1 rule has no terms)");
    await rejects(rcv.createInvoice(invoice({ invoiceNumber: "bbit/24-25/001", lineBooking: [bA.id], lineAmount: ["1000"] })), /already used/, "duplicate number (case-insensitive)");
    await rejects(rcv.createInvoice(invoice({ invoiceNumber: "BBIT/24-25/002", lineBooking: [bA.id], lineAmount: ["90001"] })), /more than the uninvoiced commission of ₹90,000/, "only the remainder");
  });
  await t("A booking whose commission is on a live invoice cannot be cancelled", async () => {
    await rejects(bk.cancelBooking(bA.id, { reason: "Customer withdrew" }), /Cancel that invoice first/, "invoiced booking");
  });
  await t("Receipts: reference required, never above the outstanding, status moves to part paid and paid", async () => {
    const rec = (o: Record<string, string>) => rcv.receiptSchema.parse({ receivedDate: ymd(-20), amount: "", mode: "BANK_TRANSFER", reference: "UTR123", notes: "", ...o });
    await rejects(() => rcv.receiptSchema.parse({ receivedDate: ymd(-20), amount: "1000", mode: "BANK_TRANSFER", reference: "", notes: "" }), /UTR/, "reference");
    await rejects(rcv.recordReceipt(inv1.id, rec({ amount: "118001" })), /outstanding/, "over outstanding");
    await rejects(rcv.recordReceipt(inv1.id, rec({ amount: "1000", receivedDate: ymd(-56) })), /before the invoice date/, "before invoice");
    await rcv.recordReceipt(inv1.id, rec({ amount: "50000" }));
    eq((await prisma.commissionInvoice.findUniqueOrThrow({ where: { id: inv1.id } })).status, "PARTIALLY_PAID", "part paid");
    await rcv.recordReceipt(inv1.id, rec({ amount: "68000", reference: "UTR124", receivedDate: ymd(-15) }));
    const i = await prisma.commissionInvoice.findUniqueOrThrow({ where: { id: inv1.id } });
    eq(i.status, "PAID", "paid"); eq(Number(i.amountReceived), 118000, "received");
    await rejects(rcv.cancelInvoice(inv1.id, { reason: "Raised in error" }), /Reverse the receipts/, "cancel with receipts");
  });
  await t("A receipt is reversed (never edited or deleted) and the invoice status follows", async () => {
    const r = await prisma.commissionReceipt.findFirstOrThrow({ where: { invoiceId: inv1.id, reference: "UTR124" } });
    await rcv.reverseReceipt(r.id, { reason: "Bounced / duplicate entry" });
    const i = await prisma.commissionInvoice.findUniqueOrThrow({ where: { id: inv1.id } });
    eq(i.status, "PARTIALLY_PAID", "back to part paid"); eq(Number(i.amountReceived), 50000, "received reduced");
    await rejects(rcv.reverseReceipt(r.id, { reason: "Again please" }), /already been reversed/, "double reversal");
    await rejects(prisma.$executeRawUnsafe(`UPDATE "CommissionReceipt" SET "amount" = 1 WHERE "id" = '${r.id}'`), /cannot be changed|cannot be edited/, "DB blocks edit");
    await rejects(prisma.commissionReceipt.delete({ where: { id: r.id } }), /cannot be deleted/, "DB blocks delete");
    await rejects(prisma.$executeRawUnsafe(`UPDATE "CommissionInvoice" SET "amount" = 1, "totalAmount" = 1 WHERE "id" = '${inv1.id}'`), /cannot be changed/, "DB fixes invoice amounts");
    await rejects(prisma.booking.delete({ where: { id: bA.id } }), /cannot be deleted/, "DB blocks booking delete");
  });
  let inv2!: { id: string };
  await t("Cancelling an unpaid invoice releases its commission for a new invoice", async () => {
    inv2 = await rcv.createInvoice(invoice({ invoiceNumber: "BBIT/24-25/002", invoiceDate: ymd(-5), lineBooking: [bA.id, bB.id], lineAmount: ["90000", "200000"] }));
    eq((await rcv.invoiceableBookings(heights.id)).every((b) => b.remaining === 0), true, "fully invoiced");
    await rcv.cancelInvoice(inv2.id, { reason: "Wrong GST treatment" });
    const after = await rcv.invoiceableBookings(heights.id);
    eq(after.find((b) => b.id === bB.id)!.remaining, 200000, "released");
    inv2 = await rcv.createInvoice(invoice({ invoiceNumber: "BBIT/24-25/003", invoiceDate: ymd(-5), lineBooking: [bB.id], lineAmount: ["200000"] }));
  });
  await t("Commission summary keeps expected, earned, invoiced, received and outstanding separate, with ageing by due date", async () => {
    const s = await rcv.commissionSummary({});
    const h = s.rows.find((r) => r.projectId === heights.id)!;
    eq(h.expected, 390000, "expected"); eq(h.earned, 390000, "earned"); eq(h.invoiced, 300000, "invoiced excl. tax");
    eq(h.invoiceTotal, 318000, "invoice totals"); eq(h.received, 50000, "received"); eq(h.outstanding, 268000, "outstanding");
    eq(h.toInvoice, 90000, "earned not yet invoiced"); eq(h.ageing.notDue, 200000, "inv2 not due"); eq(h.ageing.d0_30, 68000, "inv1 25 days overdue");
    const m = s.rows.find((r) => r.projectId === meadows.id)!;
    eq(m.expected, 50000, "meadows expected"); eq(m.toInvoice, 50000, "meadows earned on registration");
    eq(s.developers[0].name, "Sunrise Builders", "developer-wise pending");
  });

  console.log("\nCancellations");
  await t("Cancelled bookings stay in history, release the unit, reopen the enquiry and drop out of sales", async () => {
    await signInAs(priya.id);
    const before = await fin.salesKpis({});
    const bE = await bk.createBooking(booking({ leadId: ld.id, unitId: h4.id, bookingDate: ymd(-2), saleValue: "9100000", developerRef: "SB-9" }));
    await bk.confirmBooking(bE.id);
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: ld.id } })).status, "BOOKED", "booked");
    eq((await fin.salesKpis({})).confirmed, before.confirmed + 1, "counted while confirmed");
    await bk.cancelBooking(bE.id, { reason: "Loan rejected" });
    const after = await fin.salesKpis({});
    eq(after.confirmed, before.confirmed, "excluded once cancelled"); eq(after.cancelled, before.cancelled + 1, "cancelled counted separately");
    eq((await prisma.lead.findUniqueOrThrow({ where: { id: ld.id } })).status, "NEGOTIATION", "enquiry back to negotiation");
    eq((await prisma.unit.findUniqueOrThrow({ where: { id: h4.id } })).status, "AVAILABLE", "unit available");
    ok(await prisma.booking.findUnique({ where: { id: bE.id } }), "record kept");
    ok(await prisma.leadActivity.findFirst({ where: { bookingId: bE.id, type: "BOOKING_CANCELLED" } }), "timeline");
  });

  console.log("\nExpenses & budgets");
  const cats = await prisma.expenseCategory.findMany({ orderBy: { name: "asc" } });
  const travel = cats.find((c) => c.name.startsWith("Travel"))!;
  const rent = cats.find((c) => c.name.startsWith("Office rent"))!;
  const expense = (o: Record<string, string>) => ex.expenseSchema.parse({ expenseDate: ymd(-3), categoryId: travel.id, amount: "4,500", payee: "City Cabs", description: "Site visit cabs", paymentMode: "UPI", reference: "", projectId: "", campaignId: "", ...o });
  let e1!: { id: string };
  await t("Standard expense categories exist; names are unique; inactive categories cannot be used", async () => {
    ok(cats.length >= 8, "categories seeded");
    await signInAs(fiona.id);
    await rejects(ex.saveCategory(null, { name: "travel & SITE visits", description: null, isActive: true }), /already exists/, "duplicate name");
    const old = await ex.saveCategory(null, { name: "Old category", description: null, isActive: false });
    await rejects(ex.createExpense(expense({ categoryId: old.id })), /inactive/, "inactive");
  });
  await t("Expenses are submitted, then approved or rejected by someone else; only approved ones count", async () => {
    await signInAs(priya.id);
    await rejects(ex.createExpense(expense({ expenseDate: ymd(1) })), /future/, "future date");
    e1 = await ex.createExpense(expense({ projectId: heights.id }));
    await rejects(ex.decideExpense(e1.id, { decision: "APPROVED", note: null }), /someone else must approve/, "self approval");
    await signInAs(fiona.id);
    await ex.updateExpense(e1.id, expense({ amount: "4800", projectId: heights.id }));
    await rejects(ex.decideExpense(e1.id, { decision: "REJECTED", note: null }), /reason/, "reject needs reason");
    await ex.decideExpense(e1.id, { decision: "APPROVED", note: null });
    await rejects(ex.updateExpense(e1.id, expense({ amount: "1" })), /awaiting approval/, "locked after approval");
    const e2 = await ex.createExpense(expense({ categoryId: rent.id, amount: "60000", payee: "Landlord", description: "Office rent" }));
    await signInAs(priya.id);
    await ex.decideExpense(e2.id, { decision: "APPROVED", note: null });
    const e3 = await ex.createExpense(expense({ amount: "999", description: "Duplicate cab bill" }));
    await signInAs(fiona.id);
    await ex.decideExpense(e3.id, { decision: "REJECTED", note: "Duplicate of EX-00001" });
    await ex.createExpense(expense({ amount: "1200", description: "Parking" })); // stays awaiting approval
    const l = await ex.listExpenses({ skip: 0, take: 50, range: "all" });
    eq(l.approvedTotal, 64800, "approved only"); eq(l.counts.SUBMITTED, 1, "awaiting"); eq(l.counts.REJECTED, 1, "rejected");
    await rejects(prisma.expense.delete({ where: { id: e1.id } }), /cannot be deleted/, "DB blocks delete");
  });
  await t("Monthly budgets vs actual per category", async () => {
    const ym = ymd(-3).slice(0, 7);
    await ex.saveBudgets({ month: ym, categoryId: [travel.id, rent.id], amount: ["5000", "60,000"] });
    const bva = await fin.budgetVsActual(ym);
    const tr = bva.rows.find((r) => r.id === travel.id)!;
    eq(tr.budget, 5000, "budget"); eq(tr.actual, 4800, "actual approved"); eq(tr.pending, 1200, "pending shown separately"); eq(tr.variance, 200, "variance");
    eq(bva.rows.find((r) => r.id === rent.id)!.variance, 0, "rent on budget");
    await rejects(prisma.$executeRawUnsafe(`UPDATE "ExpenseBudget" SET "month" = '2026-01-15' WHERE "categoryId" = '${travel.id}'`), /budget_ck/, "month must be first day");
  });

  console.log("\nFinancial report");
  await t("Monthly report: net income = commission received − ad spend − approved expenses; outstanding at month end", async () => {
    const camp = await prisma.campaign.create({ data: { code: "CMP-0001", name: "Heights launch", platform: "FACEBOOK", status: "LIVE", startDate: day(-90), approvedBudget: 100000 } });
    await prisma.campaignProject.create({ data: { campaignId: camp.id, projectId: heights.id } });
    await prisma.campaignSpend.createMany({ data: [{ campaignId: camp.id, spendDate: day(-20), amount: 7000 }, { campaignId: camp.id, spendDate: day(-3), amount: 3000 }] });
    const r = await fin.monthlyFinancials(ymd(-80).slice(0, 7), ymd(0).slice(0, 7));
    const sum = (k: "received" | "adSpend" | "opex" | "net" | "expected" | "invoiced") => r.rows.reduce((a, x) => a + x[k], 0);
    eq(sum("received"), 50000, "received (reversal excluded)"); eq(sum("adSpend"), 10000, "ad spend"); eq(sum("opex"), 64800, "approved opex"); eq(sum("net"), 50000 - 10000 - 64800, "net");
    eq(sum("expected"), 440000, "expected from confirmed bookings"); eq(sum("invoiced"), 300000, "invoiced excl. cancelled");
    eq(r.rows[r.rows.length - 1].outstandingEnd, 268000, "outstanding now");
    const adv = await fin.advertisingBudgets({});
    eq(adv.rows[0].balance, 90000, "ad budget balance");
  });
  await t("Dashboard sales and finance KPIs match the records", async () => {
    const d = await dash.getDashboard({ range: "all" });
    eq(d.sales.confirmed, 3, "confirmed + registered bookings"); eq(d.sales.saleValue, 9500000 + 8000000 + 4800000, "sales value");
    eq(d.finance.expected, 440000, "expected"); eq(d.finance.received, 50000, "received"); eq(d.finance.outstanding, 268000, "outstanding");
    eq(d.finance.opex, 64800, "opex"); eq(d.finance.adSpend, 10000, "ad spend"); eq(d.finance.net, 50000 - 10000 - 64800, "net");
    const byDev = await dash.getDashboard({ range: "all", developer: dev2.id });
    eq(byDev.sales.confirmed, 0, "developer filter");
  });
  console.log("\nReports & exports");
  const reports = await import("@/lib/reports/registry");
  await t("All 17 reports run on live data with default filters, sort by any column and total correctly", async () => {
    eq(reports.REPORTS.length, 17, "report count (14 + 3 Phase 4 analytics)");
    for (const def of reports.REPORTS) {
      const r = await reports.runReport(def, { range: "all" });
      for (const c of def.columns) await reports.runReport(def, { range: "all" }, c.key, "asc");
      if (r.totals) for (const c of def.columns.filter((c) => (c.kind === "money" || c.kind === "int") && c.total !== false))
        eq(Math.round(Number(r.totals[c.key] ?? 0)), Math.round(r.rows.reduce((a, x) => a + Number(x[c.key] ?? 0), 0)), `${def.key} total ${c.key}`);
    }
  });
  await t("Booking & sales and receivables reports agree with the registers; cancelled bookings are excluded from sales", async () => {
    const sales = await reports.runReport(reports.getReport("booking-sales")!, { range: "all" });
    eq(sales.rows.length, 3, "confirmed + registered only"); eq(sales.totals!.saleValue, 9500000 + 8000000 + 4800000, "sales value");
    const all = await reports.runReport(reports.getReport("booking-sales")!, { range: "all", status: "CANCELLED" });
    ok(all.rows.length >= 3 && all.rows.every((r) => r.status === "Cancelled"), "cancelled listed separately");
    const rec = await reports.runReport(reports.getReport("commission-receivables")!, {});
    eq(rec.totals!.outstanding, 268000, "outstanding"); eq(rec.totals!.received, 50000, "received");
    const exp = await reports.runReport(reports.getReport("expenses")!, { range: "all" });
    eq(exp.totals!.approved, 64800, "approved expenses");
    const sorted = await reports.runReport(reports.getReport("booking-sales")!, { range: "all" }, "saleValue", "asc");
    eq(sorted.rows[0].saleValue, 4800000, "sort ascending");
  });
  await t("Excel and PDF downloads are generated, permission-checked and audited", async () => {
    const route = await import("@/app/api/reports/[key]/route");
    const get = (q: string) => route.GET(new Request(`http://localhost/api/reports/booking-sales?${q}`), { params: Promise.resolve({ key: "booking-sales" }) });
    const x = await get("range=all&format=xlsx");
    eq(x.status, 200, "xlsx status"); ok(x.headers.get("content-type")?.includes("spreadsheetml"), "xlsx type");
    const wb = new (await import("exceljs")).default.Workbook();
    await wb.xlsx.load(await x.arrayBuffer());
    const ws = wb.worksheets[0];
    eq(String(ws.getCell("A1").value), "Booking & sales", "title"); eq(ws.getCell("A4").value, "Booking", "header row");
    const p = await get("range=all&format=pdf");
    eq(p.status, 200, "pdf status"); eq(p.headers.get("content-type"), "application/pdf", "pdf type");
    const pdf = Buffer.from(await p.arrayBuffer());
    eq(pdf.subarray(0, 5).toString(), "%PDF-", "pdf bytes");
    eq(pdf.toString("latin1").match(/\/Type \/Page\n/g)?.length, 1, "a short report fits on one page (no blank page from the footer)");
    eq(await prisma.auditLog.count({ where: { action: "EXPORT", entityId: "booking-sales" } }), 2, "exports audited");
    testCookies.clear();
    const denied = await get("format=pdf");
    eq(denied.status, 403, "signed-out export refused"); ok(/sign in/i.test((await denied.json()).error), "asks to sign in");
    await signInAs(fiona.id);
    const list = await import("@/app/api/export/[report]/route");
    const l = await list.GET(new Request("http://localhost/api/export/bookings?view=all"), { params: Promise.resolve({ report: "bookings" }) });
    eq(l.status, 200, "bookings list export");
  });
  await t("Every booking, invoice, receipt and expense change is in the audit log", async () => {
    for (const e of ["Booking", "CommissionInvoice", "CommissionReceipt", "Expense", "ExpenseBudget", "ExpenseCategory"]) ok(await prisma.auditLog.count({ where: { entity: e } }), `${e} audited`);
    for (const a of ["CONFIRM", "REGISTER", "REVERSE", "APPROVE", "REJECT"]) ok(await prisma.auditLog.findFirst({ where: { action: a } }), `${a} audited`);
  });
  void inv2;

  console.log(`\n${pass} passed, ${failures.length} failed`);
  await prisma.$disconnect();
  if (failures.length) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
