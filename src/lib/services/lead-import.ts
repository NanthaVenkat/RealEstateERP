import "server-only";
import type { LeadPriority, LeadSource, LeadStatus, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit } from "../audit";
import { nextCode, nextCodes } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { normaliseMobile } from "../phone";
import { saveUpload } from "../storage";
import { headerKey, parseWall, readSheet, wallToIstInstant, type SheetData } from "../sheet";
import { CLOSED_STATUSES, STATUS_LABEL } from "./leads";

/**
 * Legacy lead import (e.g. the Consolidated Leads workbook). Two steps:
 *   1. upload → parse every row, map columns, validate, store a PREVIEW batch with the original file kept;
 *   2. commit → create customers, leads and history in one transaction.
 * Nothing is inferred: unknown statuses import as New with a warning, unmatched developers/projects stay as legacy
 * text, visit/booking flags are kept as history notes, and uncertain duplicates are flagged for review instead of
 * merged. A readable next follow-up date on an open lead becomes a pending follow-up (overdue if already past).
 */

const COLS: Record<string, string[]> = {
  name: ["customername", "name", "customer", "clientname", "leadname", "fullname"],
  mobile: ["contact", "contactno", "contactnumber", "mobile", "mobileno", "mobilenumber", "phone", "phoneno", "phonenumber", "contactdetails"],
  altMobile: ["alternatecontact", "alternatemobile", "altmobile", "alternatenumber", "contact2", "mobile2"],
  email: ["email", "emailid", "emailaddress", "mail"],
  city: ["city", "customercity", "location"],
  developer: ["developer", "developername", "company", "companyname", "developercompany", "builder", "buildername"],
  project: ["project", "projectname", "enquiredproject"],
  received: ["leadreceiveddate", "leadreceivedon", "receiveddate", "receivedon", "leaddate", "enquirydate", "createdon", "createddate", "date"],
  lastCall: ["lastcallingdate", "lastcalldate", "lastcalledon", "lastcalled", "lastcontacted"],
  remarks: ["remarks", "remark", "comments", "comment", "notes", "callremarks"],
  nextFollowUp: ["nextfollowup", "nextfollowupdate", "followupdate", "nextfollowupon"],
  status: ["leadstatus", "status", "currentstatus"],
  potential: ["potential", "leadpotential", "potentialcategory", "priority"],
  source: ["source", "leadsource", "sourceoflead"],
  siteVisited: ["sitevisited", "sitevisit", "visited"],
  booked: ["booked", "bookingdone"],
  assignee: ["assignedto", "owner", "leadowner", "calledby", "executive", "salesperson"],
};

const STATUS_MAP: Record<string, LeadStatus> = {
  new: "NEW", fresh: "NEW", freshlead: "NEW",
  callingpending: "CALLING_PENDING", pending: "CALLING_PENDING", tocall: "CALLING_PENDING", notcalled: "CALLING_PENDING", yettocall: "CALLING_PENDING",
  connected: "CONNECTED", contacted: "CONNECTED",
  qualified: "QUALIFIED", interested: "QUALIFIED",
  optionsshared: "OPTIONS_SHARED", detailsshared: "OPTIONS_SHARED", projectshared: "OPTIONS_SHARED",
  followup: "FOLLOW_UP", callback: "FOLLOW_UP", callbacklater: "FOLLOW_UP",
  sitevisitscheduled: "SITE_VISIT_SCHEDULED", svscheduled: "SITE_VISIT_SCHEDULED", visitscheduled: "SITE_VISIT_SCHEDULED",
  sitevisitcompleted: "SITE_VISIT_COMPLETED", sitevisitdone: "SITE_VISIT_COMPLETED", sitevisited: "SITE_VISIT_COMPLETED", visitdone: "SITE_VISIT_COMPLETED", svdone: "SITE_VISIT_COMPLETED",
  negotiation: "NEGOTIATION", undernegotiation: "NEGOTIATION",
  booked: "BOOKED", converted: "BOOKED", bookedconverted: "BOOKED",
  dropped: "DROPPED", lost: "DROPPED", closed: "DROPPED",
  notinterested: "NOT_INTERESTED", ni: "NOT_INTERESTED",
  rnr: "RNR", ringingnoresponse: "RNR", noresponse: "RNR", notreachable: "RNR", switchedoff: "RNR", notanswering: "RNR",
  invalid: "INVALID", invalidduplicate: "INVALID", wrongnumber: "INVALID", duplicate: "INVALID", junk: "INVALID", spam: "INVALID",
};
const POTENTIAL_MAP: Record<string, LeadPriority> = {
  highpotential: "HOT", high: "HOT", hot: "HOT", veryhigh: "HOT",
  potential: "WARM", medium: "WARM", warm: "WARM", mediumpotential: "WARM",
  low: "COLD", cold: "COLD", lowpotential: "COLD", toqualify: "COLD",
};
const SOURCE_MAP: Record<string, LeadSource> = {
  facebook: "FACEBOOK", fb: "FACEBOOK", meta: "FACEBOOK", facebookads: "FACEBOOK",
  instagram: "INSTAGRAM", ig: "INSTAGRAM", insta: "INSTAGRAM",
  google: "GOOGLE", googleads: "GOOGLE", website: "WEBSITE", web: "WEBSITE", whatsapp: "WHATSAPP",
  walkin: "WALK_IN", referral: "REFERRAL", reference: "REFERRAL", developer: "DEVELOPER", builder: "DEVELOPER",
  "99acres": "PROPERTY_PORTAL", magicbricks: "PROPERTY_PORTAL", housing: "PROPERTY_PORTAL", portal: "PROPERTY_PORTAL",
  call: "PHONE_INBOUND", inbound: "PHONE_INBOUND", inboundcall: "PHONE_INBOUND", phone: "PHONE_INBOUND",
};

export type ParsedRow = {
  row: number;
  errors: string[];
  warnings: string[];
  name: string;
  mobile: string | null;
  altMobile: string | null;
  email: string | null;
  city: string | null;
  receivedAt: string | null;
  lastCallAt: string | null;
  nextFollowUpAt?: string | null;
  status: LeadStatus;
  priority: LeadPriority | null;
  source: LeadSource;
  developerId: string | null;
  projectId: string | null;
  assigneeId: string | null;
  remarks: string | null;
  flags: string[]; // workbook facts kept as history, never turned into visits/bookings
  existingCustomerId: string | null;
  legacy: Record<string, string>;
};

const text = (v: unknown) => {
  if (v == null) return null;
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
  return s === "" ? null : s;
};
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

function colFinder(sheet: SheetData) {
  const present = new Set(sheet.headers.map(headerKey));
  const mapping: Record<string, string | null> = {};
  for (const [field, keys] of Object.entries(COLS)) mapping[field] = keys.find((k) => present.has(k)) ?? null;
  return mapping;
}

export async function previewLeadImport(file: File) {
  const actor = await requirePermission("leads", "create");
  const sheet = await readSheet(file, { preferSheet: (names) => names.find((n) => /all\s*leads/i.test(n)) });
  const mapping = colFinder(sheet);
  if (!mapping.mobile) throw new AppError("No mobile/contact column found. Expected a column such as Contact, Mobile or Phone.");
  if (!mapping.received) throw new AppError("No lead date column found. Expected a column such as Lead Received Date.");

  const [developers, projects, users] = await Promise.all([
    prisma.developer.findMany({ select: { id: true, companyName: true, displayName: true } }),
    prisma.project.findMany({ select: { id: true, name: true, developerId: true } }),
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
  ]);
  const devByName = new Map<string, string | null>();
  for (const d of developers) for (const n of [d.companyName, d.displayName]) if (n) devByName.set(norm(n), devByName.has(norm(n)) && devByName.get(norm(n)) !== d.id ? null : d.id);
  const userByName = new Map(users.map((u) => [norm(u.name), u.id]));

  const now = Date.now();
  const rows: ParsedRow[] = sheet.rows.map(({ rowNumber, values }) => {
    const get = (f: string) => (mapping[f] ? values[mapping[f]!] : null);
    const r: ParsedRow = {
      row: rowNumber, errors: [], warnings: [], name: text(get("name")) ?? "", mobile: null, altMobile: null, email: null, city: text(get("city")),
      receivedAt: null, lastCallAt: null, status: "NEW", priority: null, source: "LEGACY_IMPORT", developerId: null, projectId: null, assigneeId: null,
      remarks: text(get("remarks")), flags: [], existingCustomerId: null, legacy: {},
    };
    for (const [k, v] of Object.entries(values)) { const t = text(v); if (t != null) r.legacy[k] = t.slice(0, 2000); }

    const rawMobile = text(get("mobile"));
    r.mobile = normaliseMobile(rawMobile);
    if (!rawMobile) r.errors.push("Mobile number missing.");
    else if (!r.mobile) r.errors.push(`Mobile "${rawMobile}" is not a valid number.`);
    const alt = text(get("altMobile"));
    if (alt) { r.altMobile = normaliseMobile(alt); if (!r.altMobile) r.warnings.push(`Alternate number "${alt}" ignored (invalid).`); }
    if (!r.name) { r.name = "(name not recorded)"; r.warnings.push("Customer name missing."); }
    const email = text(get("email"));
    if (email) { if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) r.email = email.toLowerCase(); else r.warnings.push(`Email "${email}" ignored (invalid).`); }

    const rec = parseWall(get("received"));
    if (!rec) r.errors.push(get("received") ? `Lead date "${text(get("received"))}" could not be read.` : "Lead received date missing.");
    else {
      const at = wallToIstInstant(rec);
      if (at.getTime() > now) r.errors.push("Lead date is in the future.");
      r.receivedAt = at.toISOString();
    }
    const lc = parseWall(get("lastCall"));
    if (lc) r.lastCallAt = wallToIstInstant(lc).toISOString();
    else if (get("lastCall")) r.warnings.push(`Last calling date "${text(get("lastCall"))}" could not be read.`);

    const st = text(get("status"));
    if (st) {
      const mapped = STATUS_MAP[headerKey(st)];
      if (mapped) r.status = mapped;
      else r.warnings.push(`Status "${st}" not recognised; imported as New.`);
    }
    const pot = text(get("potential"));
    if (pot) { r.priority = POTENTIAL_MAP[headerKey(pot)] ?? null; if (!r.priority) r.warnings.push(`Potential "${pot}" not recognised; priority left blank.`); }
    const src = text(get("source"));
    if (src) r.source = SOURCE_MAP[headerKey(src)] ?? "LEGACY_IMPORT";

    const devName = text(get("developer"));
    if (devName) {
      const id = devByName.get(norm(devName));
      if (id) r.developerId = id;
      else r.warnings.push(id === null ? `Developer "${devName}" matches more than one record; not linked.` : `Developer "${devName}" not found; kept as legacy text.`);
    }
    const projName = text(get("project"));
    if (projName) {
      const cands = projects.filter((p) => norm(p.name) === norm(projName) && (!r.developerId || p.developerId === r.developerId));
      if (cands.length === 1) { r.projectId = cands[0].id; r.developerId = cands[0].developerId; }
      else r.warnings.push(cands.length ? `Project "${projName}" is ambiguous; not linked.` : `Project "${projName}" not found; kept as legacy text.`);
    }
    const owner = text(get("assignee"));
    if (owner) { r.assigneeId = userByName.get(norm(owner)) ?? null; if (!r.assigneeId) r.warnings.push(`Owner "${owner}" is not an active user; left unassigned.`); }

    const sv = text(get("siteVisited")), bk = text(get("booked")), nf = text(get("nextFollowUp"));
    if (sv) r.flags.push(`Site visited: ${sv}`);
    if (bk) r.flags.push(`Booked: ${bk}`);
    if (nf) {
      r.flags.push(`Next follow-up: ${nf}`);
      const w = parseWall(get("nextFollowUp"));
      if (w) r.nextFollowUpAt = wallToIstInstant(w).toISOString();
      else r.warnings.push(`Next follow-up "${nf}" could not be read as a date; kept as a note only.`);
    }
    if (st) r.flags.push(`Workbook status: ${st}`);
    if (pot) r.flags.push(`Potential: ${pot}`);
    return r;
  });

  // Mark rows whose mobile already belongs to a customer (they will be linked, not duplicated).
  const mobiles = [...new Set(rows.map((r) => r.mobile).filter((m): m is string => !!m))];
  const existing = mobiles.length ? await prisma.customer.findMany({ where: { mobile: { in: mobiles } }, select: { id: true, mobile: true } }) : [];
  const byMobile = new Map(existing.map((c) => [c.mobile, c.id]));
  for (const r of rows) if (r.mobile) r.existingCustomerId = byMobile.get(r.mobile) ?? null;

  const errorRows = rows.filter((r) => r.errors.length).length;
  const stored = await saveUpload(file);
  return prisma.$transaction(async (tx) => {
    const code = await nextCode(tx, "import");
    const batch = await tx.importBatch.create({
      data: {
        code, kind: "LEADS", fileName: stored.fileName, storageKey: stored.storageKey, sheetName: sheet.sheetName, totalRows: rows.length,
        validRows: rows.length - errorRows, errorRows, rows: { mapping, rows } as unknown as Prisma.InputJsonValue, createdById: actor.id,
      },
    });
    await audit(tx, actor, { action: "IMPORT_PREVIEW", entity: "ImportBatch", entityId: batch.id, summary: `Uploaded "${stored.fileName}" for lead import ${code}: ${rows.length} rows, ${errorRows} with errors` });
    return batch;
  });
}

export async function listImportBatches() {
  await requirePermission("leads", "view");
  return prisma.importBatch.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { id: true, code: true, fileName: true, sheetName: true, status: true, totalRows: true, validRows: true, errorRows: true, result: true, createdAt: true, committedAt: true, createdBy: { select: { name: true } } } });
}

export async function getImportBatch(id: string) {
  await requirePermission("leads", "view");
  const b = await prisma.importBatch.findUnique({ where: { id }, include: { createdBy: { select: { name: true } } } });
  if (!b) throw new NotFoundError("Import");
  const data = b.rows as unknown as { mapping: Record<string, string | null>; rows: ParsedRow[] };
  const [devs, projs] = await Promise.all([
    prisma.developer.findMany({ where: { id: { in: [...new Set(data.rows.map((r) => r.developerId).filter(Boolean) as string[])] } }, select: { id: true, companyName: true } }),
    prisma.project.findMany({ where: { id: { in: [...new Set(data.rows.map((r) => r.projectId).filter(Boolean) as string[])] } }, select: { id: true, name: true } }),
  ]);
  const count = <K extends string>(f: (r: ParsedRow) => K | null) => {
    const m = new Map<K, number>();
    for (const r of data.rows) if (!r.errors.length) { const k = f(r); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const valid = data.rows.filter((r) => !r.errors.length);
  return {
    batch: b,
    mapping: data.mapping,
    summary: {
      existingCustomers: new Set(valid.filter((r) => r.existingCustomerId).map((r) => r.mobile)).size,
      newCustomers: new Set(valid.filter((r) => !r.existingCustomerId).map((r) => r.mobile)).size,
      withWarnings: valid.filter((r) => r.warnings.length).length,
      byStatus: count((r) => STATUS_LABEL[r.status]),
      byDeveloper: count((r) => (r.developerId ? devs.find((d) => d.id === r.developerId)?.companyName ?? null : "Not linked")),
      byProject: count((r) => (r.projectId ? projs.find((p) => p.id === r.projectId)?.name ?? null : "Not linked")),
      warningsTop: count((r) => (r.warnings[0] ? r.warnings[0].replace(/"[^"]*"/g, "…") : null)).slice(0, 10),
    },
    errorRows: data.rows.filter((r) => r.errors.length).slice(0, 200),
    sample: valid.slice(0, 15),
  };
}

export async function cancelImport(id: string) {
  const actor = await requirePermission("leads", "create");
  return prisma.$transaction(async (tx) => {
    const b = await tx.importBatch.findUnique({ where: { id } });
    if (!b) throw new NotFoundError("Import");
    if (b.status !== "PREVIEW") throw new AppError("Only a preview can be cancelled.");
    await tx.importBatch.update({ where: { id }, data: { status: "CANCELLED" } });
    await audit(tx, actor, { action: "IMPORT_CANCEL", entity: "ImportBatch", entityId: id, summary: `Cancelled lead import ${b.code}` });
  });
}

const sameName = (a: string, b: string) => norm(a) === norm(b) || norm(a).split(" ")[0] === norm(b).split(" ")[0];

export async function commitLeadImport(id: string) {
  const actor = await requirePermission("leads", "create");
  return prisma.$transaction(async (tx) => {
    // Lock the batch row so a double click cannot import twice.
    const locked = await tx.$queryRaw<{ status: string }[]>`SELECT "status" FROM "ImportBatch" WHERE "id" = ${id} FOR UPDATE`;
    if (!locked.length) throw new NotFoundError("Import");
    if (locked[0].status !== "PREVIEW") throw new AppError("This import has already been committed or cancelled.");
    const b = await tx.importBatch.findUniqueOrThrow({ where: { id } });
    const rows = (b.rows as unknown as { rows: ParsedRow[] }).rows.filter((r) => !r.errors.length);
    if (!rows.length) throw new AppError("There are no valid rows to import.");
    const now = new Date();

    // Customers: reuse by mobile; create the rest (first row for a mobile supplies the profile).
    const mobiles = [...new Set(rows.map((r) => r.mobile!))];
    const existing = await tx.customer.findMany({ where: { mobile: { in: mobiles } } });
    const customers = new Map(existing.map((c) => [c.mobile, c]));
    const firstRow = new Map<string, ParsedRow>();
    for (const r of rows) if (!customers.has(r.mobile!) && !firstRow.has(r.mobile!)) firstRow.set(r.mobile!, r);
    const custCodes = await nextCodes(tx, "customer", firstRow.size);
    const created = await tx.customer.createManyAndReturn({
      data: [...firstRow.values()].map((r, i) => ({ code: custCodes[i], name: r.name, mobile: r.mobile!, altMobile: r.altMobile !== r.mobile ? r.altMobile : null, email: r.email, city: r.city, createdById: actor.id })),
    });
    for (const c of created) customers.set(c.mobile, c);

    // Leads.
    const leadCodes = await nextCodes(tx, "lead", rows.length);
    const leads = await tx.lead.createManyAndReturn({
      data: rows.map((r, i) => ({
        code: leadCodes[i], customerId: customers.get(r.mobile!)!.id, receivedAt: new Date(r.receivedAt!), source: r.source, developerId: r.developerId, projectId: r.projectId,
        status: r.status, statusChangedAt: now, closeReason: CLOSED_STATUSES.includes(r.status) ? `Legacy status: ${r.legacy[Object.keys(r.legacy).find((k) => COLS.status.includes(k)) ?? ""] ?? STATUS_LABEL[r.status]}` : null,
        priority: r.priority, assigneeId: r.assigneeId, assignedAt: r.assigneeId ? now : null, lastActivityAt: r.lastCallAt ? new Date(r.lastCallAt) : null,
        importBatchId: id, legacyData: { row: r.row, ...r.legacy }, createdById: actor.id,
      })),
      select: { id: true, code: true },
    });

    // History: creation, the original remarks (as legacy notes; author unknown), and workbook flags.
    const acts: Prisma.LeadActivityCreateManyInput[] = [];
    rows.forEach((r, i) => {
      const leadId = leads[i].id;
      acts.push({ leadId, type: "LEAD_CREATED", occurredAt: new Date(r.receivedAt!), body: `Imported from "${b.fileName}" (${b.sheetName}, row ${r.row}), batch ${b.code}.`, source: "SYSTEM", authorId: actor.id });
      if (r.remarks) acts.push({ leadId, type: "LEGACY_NOTE", occurredAt: new Date(r.lastCallAt ?? r.receivedAt!), body: `${r.remarks}\n\n(Legacy workbook remark; author not recorded${r.lastCallAt ? ", dated by last calling date" : ", dated by lead date"}.)`, source: "LEGACY_IMPORT" });
      if (r.flags.length) acts.push({ leadId, type: "LEGACY_NOTE", occurredAt: new Date(r.receivedAt!), body: `Workbook fields: ${r.flags.join(" · ")}`, source: "LEGACY_IMPORT" });
    });
    await tx.leadActivity.createMany({ data: acts });
    const assigned = rows.map((r, i) => (r.assigneeId ? { leadId: leads[i].id, toUserId: r.assigneeId, byId: actor.id, note: "Owner from legacy workbook" } : null)).filter(Boolean) as Prisma.LeadAssignmentCreateManyInput[];
    if (assigned.length) await tx.leadAssignment.createMany({ data: assigned });

    // Next follow-up dates on open leads become pending follow-ups in the worklist.
    const fuRows = rows.map((r, i) => ({ r, lead: leads[i] })).filter(({ r }) => r.nextFollowUpAt && !CLOSED_STATUSES.includes(r.status));
    const fuCodes = await nextCodes(tx, "followUp", fuRows.length);
    for (const [k, { r, lead }] of fuRows.entries()) {
      const fu = await tx.followUp.create({
        data: { code: fuCodes[k], leadId: lead.id, dueAt: new Date(r.nextFollowUpAt!), action: "Follow up (date from legacy workbook)", channel: "CALL", assigneeId: r.assigneeId, createdById: actor.id },
      });
      await tx.leadActivity.create({ data: { leadId: lead.id, followUpId: fu.id, type: "FOLLOW_UP_SCHEDULED", occurredAt: now, body: `${fu.code}: next follow-up date from legacy workbook row ${r.row}`, source: "LEGACY_IMPORT" } });
    }

    // Duplicate flags for review (never merged).
    const dups: Prisma.DuplicateCandidateCreateManyInput[] = [];
    const seen = new Map<string, number>(); // customer+project → first index in this file
    const openBefore = await tx.lead.findMany({ where: { customerId: { in: existing.map((c) => c.id) }, status: { notIn: CLOSED_STATUSES }, importBatchId: { not: id } }, select: { id: true, code: true, customerId: true, projectId: true } });
    const emails = [...new Set(rows.map((r) => r.email).filter(Boolean) as string[])];
    const emailOwners = emails.length ? await tx.customer.findMany({ where: { email: { in: emails, mode: "insensitive" } }, select: { id: true, code: true, name: true, email: true } }) : [];
    rows.forEach((r, i) => {
      const cust = customers.get(r.mobile!)!;
      const leadId = leads[i].id;
      if (!sameName(r.name, cust.name) && r.name !== "(name not recorded)") dups.push({ leadId, customerId: cust.id, importBatchId: id, reason: `Same mobile as ${cust.code} but name "${r.name}" differs from "${cust.name}".` });
      const key = `${cust.id}|${r.projectId ?? ""}`;
      const first = seen.get(key);
      if (first !== undefined) dups.push({ leadId, otherLeadId: leads[first].id, customerId: cust.id, importBatchId: id, reason: `Repeat enquiry in the workbook for the same customer and ${r.projectId ? "project" : "unlinked project"} (also row ${rows[first].row}).` });
      else {
        seen.set(key, i);
        const prior = openBefore.find((l) => l.customerId === cust.id && l.projectId === r.projectId);
        if (prior) dups.push({ leadId, otherLeadId: prior.id, customerId: cust.id, importBatchId: id, reason: `Customer already had open enquiry ${prior.code} for the same project before this import.` });
      }
      if (r.email) {
        const other = emailOwners.find((c) => c.email?.toLowerCase() === r.email && c.id !== cust.id);
        if (other) dups.push({ leadId, customerId: other.id, importBatchId: id, reason: `Email ${r.email} also belongs to ${other.code} ${other.name} (different mobile).` });
      }
    });
    if (dups.length) await tx.duplicateCandidate.createMany({ data: dups });

    // Reconcile: every valid row must have produced exactly one lead.
    const imported = await tx.lead.count({ where: { importBatchId: id } });
    if (imported !== rows.length) throw new AppError(`Reconciliation failed: ${rows.length} valid rows but ${imported} leads created. Nothing was imported.`);
    const result = { leads: imported, newCustomers: created.length, linkedCustomers: mobiles.length - created.length, activities: acts.length + fuRows.length, followUps: fuRows.length, duplicateFlags: dups.length, skippedRows: b.totalRows - rows.length };
    await tx.importBatch.update({ where: { id }, data: { status: "COMMITTED", committedAt: now, result } });
    await audit(tx, actor, { action: "IMPORT_COMMIT", entity: "ImportBatch", entityId: id, summary: `Committed lead import ${b.code}: ${imported} leads, ${created.length} new customers, ${dups.length} duplicate flags`, after: result });
    return result;
  }, { timeout: 600_000, maxWait: 10_000 });
}
