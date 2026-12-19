import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { developerWhere } from "@/lib/services/developers";
import { projectWhere, inventoryByProject } from "@/lib/services/projects";
import { unitWhere } from "@/lib/services/inventory";
import { commissionValue } from "@/lib/services/commission-format";
import { fmtDate, fmtDateTime, humanize } from "@/lib/format";
import type { Module } from "@/lib/rbac";
import { campaignMetrics, campaignWhere, costPer, PLATFORM_LABEL, ALLOCATION_LABEL } from "@/lib/services/campaigns";
import { leadWhere } from "@/lib/services/leads";
import { PRIORITY_LABEL, PURPOSE_LABEL, SOURCE_LABEL, STATUS_LABEL, TIMELINE_LABEL } from "@/lib/lead-vocab";
import { fmtMobile } from "@/lib/phone";
import { bookingWhere } from "@/lib/services/bookings";
import { invoiceWhere, receiptWhere } from "@/lib/services/receivables";
import { expenseWhere } from "@/lib/services/expenses";
import { CATEGORY_LABEL, listPolicies } from "@/lib/services/policies";
import { KIND_LABEL, listRegister, ownerOfRow } from "@/lib/services/document-register";
import { BOOKING_STATUS_LABEL, EXPENSE_STATUS_LABEL, INVOICE_STATUS_LABEL, PAYMENT_MODE_LABEL } from "@/lib/finance-vocab";

const num = (v: { toString(): string } | null | undefined) => (v == null ? null : Number(v.toString()));

const MAX_ROWS = 50_000;
type Col = { header: string; key: string; width?: number };
type Sheet = { name: string; columns: Col[]; rows: Record<string, unknown>[] };

const builders: Record<string, { module: Module; build: (sp: Record<string, string>) => Promise<Sheet> }> = {
  developers: {
    module: "developers",
    async build(sp) {
      const rows = await prisma.developer.findMany({ where: developerWhere(sp), include: { relationshipOwner: true, _count: { select: { projects: { where: { isArchived: false } } } } }, orderBy: { companyName: "asc" }, take: MAX_ROWS });
      return {
        name: "Developers",
        columns: [
          { header: "Developer ID", key: "code", width: 12 }, { header: "Company", key: "companyName", width: 32 }, { header: "Contact person", key: "contactPerson", width: 22 },
          { header: "Designation", key: "designation", width: 18 }, { header: "Mobile", key: "mobile", width: 15 }, { header: "Email", key: "email", width: 26 },
          { header: "City", key: "city", width: 14 }, { header: "GSTIN", key: "gstNumber", width: 18 }, { header: "Relationship owner", key: "owner", width: 20 },
          { header: "Status", key: "status", width: 18 }, { header: "Active projects", key: "projects", width: 10 },
          { header: "Agreement start", key: "start", width: 14 }, { header: "Agreement expiry", key: "expiry", width: 14 },
        ],
        rows: rows.map((d) => ({ ...d, owner: d.relationshipOwner?.name, status: humanize(d.status), projects: d._count.projects, start: fmtDate(d.agreementStartDate, true), expiry: fmtDate(d.agreementExpiryDate, true) })),
      };
    },
  },
  projects: {
    module: "projects",
    async build(sp) {
      const rows = await prisma.project.findMany({ where: await projectWhere(sp), include: { developer: true, projectManager: true }, orderBy: { name: "asc" }, take: MAX_ROWS });
      const inv = await inventoryByProject(rows.map((r) => r.id));
      return {
        name: "Projects",
        columns: [
          { header: "Project ID", key: "code", width: 12 }, { header: "Project code", key: "projectCode", width: 14 }, { header: "Project", key: "name", width: 28 }, { header: "Developer", key: "dev", width: 26 },
          { header: "Type", key: "type", width: 12 }, { header: "Locality", key: "locality", width: 18 }, { header: "City", key: "city", width: 14 }, { header: "PIN", key: "pinCode", width: 8 },
          { header: "Maps link", key: "mapsUrl", width: 30 }, { header: "Starting price", key: "startingPrice", width: 14 }, { header: "Declared units", key: "totalUnits", width: 10 },
          { header: "Units in register", key: "uTotal", width: 10 }, { header: "Available", key: "uAvail", width: 10 }, { header: "On hold", key: "uHold", width: 10 },
          { header: "Booked", key: "uBooked", width: 10 }, { header: "Sold", key: "uSold", width: 10 }, { header: "Status", key: "status", width: 12 },
          { header: "Verification", key: "ver", width: 14 }, { header: "Last verified", key: "lastVerified", width: 14 }, { header: "Project manager", key: "pm", width: 18 }, { header: "RERA", key: "reraNumber", width: 18 },
        ],
        rows: rows.map((p) => ({
          ...p, dev: p.developer.companyName, type: humanize(p.projectType), startingPrice: p.startingPrice ? Number(p.startingPrice) : null,
          uTotal: inv[p.id].TOTAL, uAvail: inv[p.id].AVAILABLE, uHold: inv[p.id].ON_HOLD, uBooked: inv[p.id].BOOKED, uSold: inv[p.id].SOLD,
          status: humanize(p.status), ver: humanize(p.verificationStatus), lastVerified: fmtDate(p.lastVerifiedAt), pm: p.projectManager?.name,
        })),
      };
    },
  },
  inventory: {
    module: "inventory",
    async build(sp) {
      const rows = await prisma.unit.findMany({ where: unitWhere(sp), include: { project: { include: { developer: true } } }, orderBy: [{ project: { name: "asc" } }, { unitNumber: "asc" }], take: MAX_ROWS });
      return {
        name: "Inventory",
        columns: [
          { header: "Developer", key: "dev", width: 24 }, { header: "Project", key: "proj", width: 24 }, { header: "Unit", key: "unitNumber", width: 12 }, { header: "Type", key: "type", width: 11 },
          { header: "Tower", key: "tower", width: 8 }, { header: "Floor", key: "floor", width: 6 }, { header: "BHK", key: "bhk", width: 6 }, { header: "Carpet sq.ft", key: "carpetArea", width: 10 },
          { header: "Built-up sq.ft", key: "builtUpArea", width: 10 }, { header: "Plot sq.ft", key: "plotArea", width: 10 }, { header: "Dimensions", key: "dimensions", width: 12 },
          { header: "Facing", key: "facing", width: 10 }, { header: "Price", key: "price", width: 14 }, { header: "Status", key: "status", width: 12 }, { header: "Status since", key: "since", width: 14 },
          { header: "Project last verified", key: "verified", width: 16 }, { header: "Remarks", key: "remarks", width: 30 },
        ],
        rows: rows.map((u) => ({
          ...u, dev: u.project.developer.companyName, proj: u.project.name, type: humanize(u.propertyType),
          carpetArea: u.carpetArea ? Number(u.carpetArea) : null, builtUpArea: u.builtUpArea ? Number(u.builtUpArea) : null, plotArea: u.plotArea ? Number(u.plotArea) : null,
          price: u.price ? Number(u.price) : null, status: humanize(u.status), since: fmtDate(u.statusUpdatedAt), verified: fmtDate(u.project.lastVerifiedAt),
        })),
      };
    },
  },
  commission: {
    module: "commission",
    async build(sp) {
      const rows = await prisma.commissionRule.findMany({
        where: { ...(sp.project ? { projectId: sp.project } : {}), ...(sp.developer ? { project: { developerId: sp.developer } } : {}), ...(sp.status ? { status: sp.status as never } : {}) },
        include: { project: { include: { developer: true } } }, orderBy: [{ project: { name: "asc" } }, { effectiveFrom: "desc" }], take: MAX_ROWS,
      });
      return {
        name: "Commission rules",
        columns: [
          { header: "Rule", key: "code", width: 10 }, { header: "Version", key: "version", width: 8 }, { header: "Developer", key: "dev", width: 24 }, { header: "Project", key: "proj", width: 24 },
          { header: "Unit type", key: "ut", width: 12 }, { header: "Commission", key: "value", width: 26 }, { header: "Trigger", key: "trigger", width: 16 }, { header: "Due days", key: "paymentDueDays", width: 9 },
          { header: "Effective from", key: "from", width: 14 }, { header: "Effective to", key: "to", width: 14 }, { header: "Status", key: "status", width: 12 }, { header: "Payment terms", key: "paymentTerms", width: 30 },
        ],
        rows: rows.map((r) => ({ ...r, dev: r.project.developer.companyName, proj: r.project.name, ut: r.applicablePropertyType ? humanize(r.applicablePropertyType) : "All units", value: commissionValue(r), trigger: humanize(r.trigger), from: fmtDate(r.effectiveFrom, true), to: r.effectiveTo ? fmtDate(r.effectiveTo, true) : "Open", status: humanize(r.status) })),
      };
    },
  },
  audit: {
    module: "auditLogs",
    async build(sp) {
      const rows = await prisma.auditLog.findMany({
        where: { ...(sp.entity ? { entity: sp.entity } : {}), ...(sp.actor ? { actorId: sp.actor } : {}), ...(sp.action ? { action: sp.action } : {}) },
        include: { actor: true }, orderBy: { at: "desc" }, take: MAX_ROWS,
      });
      return {
        name: "Audit log",
        columns: [{ header: "When (IST)", key: "when", width: 22 }, { header: "User", key: "user", width: 20 }, { header: "Action", key: "action", width: 16 }, { header: "Entity", key: "entity", width: 14 }, { header: "Summary", key: "summary", width: 60 }, { header: "IP", key: "ip", width: 14 }],
        rows: rows.map((a) => ({ ...a, when: fmtDateTime(a.at), user: a.actor?.name ?? "System" })),
      };
    },
  },
};

Object.assign(builders, {
  campaigns: {
    module: "marketing",
    async build(sp: Record<string, string>): Promise<Sheet> {
      const rows = await prisma.campaign.findMany({ where: campaignWhere(sp), include: { owner: true, projects: { include: { project: true } } }, orderBy: { startDate: "desc" }, take: MAX_ROWS });
      const m = await campaignMetrics(rows.map((r) => r.id));
      return {
        name: "Campaigns",
        columns: [
          { header: "Campaign ID", key: "code", width: 12 }, { header: "Campaign", key: "name", width: 30 }, { header: "Platform", key: "platform", width: 18 }, { header: "Placement", key: "placement", width: 14 },
          { header: "Status", key: "status", width: 12 }, { header: "Owner", key: "owner", width: 18 }, { header: "Start", key: "start", width: 12 }, { header: "End", key: "end", width: 12 },
          { header: "Projects", key: "projects", width: 36 }, { header: "Spend allocation", key: "alloc", width: 24 }, { header: "Approved budget", key: "approved", width: 14 }, { header: "Allocated budget", key: "allocated", width: 14 },
          { header: "Spend to date", key: "spend", width: 14 }, { header: "Remaining budget", key: "remaining", width: 14 }, { header: "Leads", key: "leads", width: 8 }, { header: "Qualified", key: "qualified", width: 9 },
          { header: "Site visits", key: "visits", width: 9 }, { header: "Bookings", key: "bookings", width: 9 }, { header: "Cost per lead", key: "cpl", width: 12 }, { header: "Cost per qualified lead", key: "cpql", width: 14 },
        ],
        rows: rows.map((c) => {
          const x = m.get(c.id)!;
          const budget = c.allocatedBudget ?? c.approvedBudget;
          return {
            ...c, platform: PLATFORM_LABEL[c.platform], status: humanize(c.status), owner: c.owner?.name, start: fmtDate(c.startDate, true), end: c.endDate ? fmtDate(c.endDate, true) : "",
            projects: c.projects.map((p) => p.project.name + (p.allocationPct ? ` (${p.allocationPct}%)` : "")).join(", "), alloc: ALLOCATION_LABEL[c.allocationMethod],
            approved: c.approvedBudget ? Number(c.approvedBudget) : null, allocated: c.allocatedBudget ? Number(c.allocatedBudget) : null, spend: x.spend,
            remaining: budget != null ? Number(budget) - x.spend : null, leads: x.leads, qualified: x.qualified, visits: x.visits, bookings: x.bookings, cpl: costPer(x.spend, x.leads), cpql: costPer(x.spend, x.qualified),
          };
        }),
      };
    },
  },
  leads: {
    module: "leads",
    async build(sp: Record<string, string>): Promise<Sheet> {
      const rows = await prisma.lead.findMany({
        where: leadWhere(sp), include: { customer: true, project: true, developer: true, campaign: true, assignee: true }, orderBy: { receivedAt: "desc" }, take: MAX_ROWS,
      });
      return {
        name: "Leads",
        columns: [
          { header: "Lead ID", key: "code", width: 11 }, { header: "Received", key: "received", width: 20 }, { header: "Customer ID", key: "cust", width: 11 }, { header: "Customer", key: "name", width: 22 },
          { header: "Mobile", key: "mobile", width: 16 }, { header: "Email", key: "email", width: 24 }, { header: "City", key: "city", width: 12 }, { header: "Source", key: "source", width: 14 },
          { header: "Campaign", key: "campaign", width: 24 }, { header: "Developer", key: "developer", width: 22 }, { header: "Project", key: "project", width: 22 }, { header: "Owner", key: "owner", width: 16 },
          { header: "Status", key: "status", width: 18 }, { header: "Priority", key: "priority", width: 9 }, { header: "Close reason", key: "closeReason", width: 24 },
          { header: "Property type", key: "ptype", width: 12 }, { header: "Budget from", key: "bmin", width: 12 }, { header: "Budget to", key: "bmax", width: 12 }, { header: "Preferred area", key: "preferredArea", width: 18 },
          { header: "BHK", key: "bhk", width: 6 }, { header: "Purpose", key: "purpose", width: 14 }, { header: "Timeline", key: "timeline", width: 14 }, { header: "Last activity", key: "last", width: 20 },
        ],
        rows: rows.map((l) => ({
          ...l, received: fmtDateTime(l.receivedAt), cust: l.customer.code, name: l.customer.name, mobile: fmtMobile(l.customer.mobile), email: l.customer.email, city: l.customer.city,
          source: SOURCE_LABEL[l.source], campaign: l.campaign?.name, developer: l.developer?.companyName, project: l.project?.name, owner: l.assignee?.name, status: STATUS_LABEL[l.status],
          priority: l.priority ? PRIORITY_LABEL[l.priority] : "", ptype: l.propertyType ? humanize(l.propertyType) : "", bmin: l.budgetMin ? Number(l.budgetMin) : null, bmax: l.budgetMax ? Number(l.budgetMax) : null,
          purpose: l.purpose ? PURPOSE_LABEL[l.purpose] : "", timeline: l.timeline ? TIMELINE_LABEL[l.timeline] : "", last: l.lastActivityAt ? fmtDateTime(l.lastActivityAt) : "",
        })),
      };
    },
  },
  bookings: {
    module: "bookings",
    async build(sp) {
      const rows = await prisma.booking.findMany({
        where: bookingWhere({ ...sp, view: sp.view || "active" }),
        include: { lead: { include: { customer: true, assignee: true } }, project: { include: { developer: true } }, unit: true, commissionRule: true },
        orderBy: [{ bookingDate: "desc" }, { code: "desc" }], take: MAX_ROWS,
      });
      return {
        name: "Bookings",
        columns: [
          { header: "Booking ID", key: "code", width: 11 }, { header: "Booking date", key: "date", width: 13 }, { header: "Status", key: "status", width: 18 }, { header: "Lead ID", key: "lead", width: 11 },
          { header: "Customer", key: "customer", width: 22 }, { header: "Mobile", key: "mobile", width: 15 }, { header: "Developer", key: "dev", width: 24 }, { header: "Project", key: "proj", width: 24 },
          { header: "Unit", key: "unit", width: 10 }, { header: "Unit type", key: "type", width: 11 }, { header: "Sale value", key: "sale", width: 15 }, { header: "Booking amount", key: "amt", width: 14 },
          { header: "Payment date", key: "paid", width: 13 }, { header: "Developer ref", key: "developerRef", width: 16 }, { header: "Commission rule", key: "rule", width: 14 },
          { header: "Expected commission", key: "expected", width: 16 }, { header: "Commission due from", key: "trigger", width: 14 }, { header: "Agreement date", key: "agr", width: 13 },
          { header: "Registration date", key: "reg", width: 13 }, { header: "Owner", key: "owner", width: 18 }, { header: "Cancel reason", key: "cancelReason", width: 30 },
        ],
        rows: rows.map((b) => ({
          ...b, date: fmtDate(b.bookingDate, true), status: BOOKING_STATUS_LABEL[b.status], lead: b.lead.code, customer: b.lead.customer.name, mobile: fmtMobile(b.lead.customer.mobile),
          dev: b.project.developer.companyName, proj: b.project.name, unit: b.unit.unitNumber, type: humanize(b.unit.propertyType), sale: num(b.saleValue), amt: num(b.bookingAmount),
          paid: b.paymentDate ? fmtDate(b.paymentDate, true) : null, rule: b.commissionRule ? `${b.commissionRule.code} v${b.commissionRule.version}` : null, expected: num(b.expectedCommission),
          trigger: b.triggerDate ? fmtDate(b.triggerDate, true) : null, agr: b.agreementDate ? fmtDate(b.agreementDate, true) : null, reg: b.registrationDate ? fmtDate(b.registrationDate, true) : null, owner: b.lead.assignee?.name,
        })),
      };
    },
  },
  invoices: {
    module: "commission",
    async build(sp) {
      const rows = await prisma.commissionInvoice.findMany({ where: invoiceWhere(sp), include: { project: true, developer: true, lines: { include: { booking: true } } }, orderBy: [{ invoiceDate: "desc" }, { code: "desc" }], take: MAX_ROWS });
      return {
        name: "Commission invoices",
        columns: [
          { header: "Invoice number", key: "invoiceNumber", width: 18 }, { header: "ID", key: "code", width: 9 }, { header: "Invoice date", key: "date", width: 13 }, { header: "Due date", key: "due", width: 13 },
          { header: "Developer", key: "dev", width: 24 }, { header: "Project", key: "proj", width: 24 }, { header: "Bookings", key: "bookings", width: 24 }, { header: "Commission", key: "amt", width: 14 },
          { header: "Tax", key: "tax", width: 12 }, { header: "Total", key: "total", width: 14 }, { header: "Received", key: "rec", width: 14 }, { header: "Outstanding", key: "out", width: 14 },
          { header: "Status", key: "status", width: 12 }, { header: "Cancel reason", key: "cancelReason", width: 26 },
        ],
        rows: rows.map((i) => ({
          ...i, date: fmtDate(i.invoiceDate, true), due: fmtDate(i.dueDate, true), dev: i.developer.companyName, proj: i.project.name, bookings: i.lines.map((l) => l.booking.code).join(", "),
          amt: num(i.amount), tax: num(i.taxAmount), total: num(i.totalAmount), rec: num(i.amountReceived), out: i.status === "CANCELLED" ? 0 : Number(i.totalAmount) - Number(i.amountReceived), status: INVOICE_STATUS_LABEL[i.status],
        })),
      };
    },
  },
  receipts: {
    module: "commission",
    async build(sp) {
      const rows = await prisma.commissionReceipt.findMany({ where: receiptWhere(sp), include: { invoice: { include: { project: true, developer: true } }, createdBy: true }, orderBy: [{ receivedDate: "desc" }, { code: "desc" }], take: MAX_ROWS });
      return {
        name: "Commission receipts",
        columns: [
          { header: "Receipt ID", key: "code", width: 11 }, { header: "Received", key: "date", width: 13 }, { header: "Invoice", key: "inv", width: 18 }, { header: "Developer", key: "dev", width: 24 },
          { header: "Project", key: "proj", width: 24 }, { header: "Amount", key: "amt", width: 14 }, { header: "Mode", key: "mode", width: 16 }, { header: "Reference", key: "reference", width: 18 },
          { header: "Recorded by", key: "by", width: 18 }, { header: "Reversed", key: "rev", width: 13 }, { header: "Reverse reason", key: "reverseReason", width: 26 },
        ],
        rows: rows.map((r) => ({ ...r, date: fmtDate(r.receivedDate, true), inv: r.invoice.invoiceNumber, dev: r.invoice.developer.companyName, proj: r.invoice.project.name, amt: num(r.amount), mode: PAYMENT_MODE_LABEL[r.mode], by: r.createdBy?.name, rev: r.reversedAt ? fmtDate(r.reversedAt) : null })),
      };
    },
  },
  expenses: {
    module: "finance",
    async build(sp) {
      const rows = await prisma.expense.findMany({ where: expenseWhere(sp), include: { category: true, project: true, campaign: true, submittedBy: true, decidedBy: true }, orderBy: [{ expenseDate: "desc" }, { code: "desc" }], take: MAX_ROWS });
      return {
        name: "Expenses",
        columns: [
          { header: "Expense ID", key: "code", width: 11 }, { header: "Date", key: "date", width: 13 }, { header: "Category", key: "cat", width: 22 }, { header: "Payee", key: "payee", width: 22 },
          { header: "Description", key: "description", width: 32 }, { header: "Amount", key: "amt", width: 14 }, { header: "Paid by", key: "mode", width: 16 }, { header: "Reference", key: "reference", width: 16 },
          { header: "Project", key: "proj", width: 22 }, { header: "Campaign", key: "camp", width: 22 }, { header: "Status", key: "status", width: 16 }, { header: "Submitted by", key: "sub", width: 18 },
          { header: "Decided by", key: "dec", width: 18 }, { header: "Decision note", key: "decisionNote", width: 26 },
        ],
        rows: rows.map((e) => ({ ...e, date: fmtDate(e.expenseDate, true), cat: e.category.name, amt: num(e.amount), mode: e.paymentMode ? PAYMENT_MODE_LABEL[e.paymentMode] : null, proj: e.project?.name, camp: e.campaign?.name, status: EXPENSE_STATUS_LABEL[e.status], sub: e.submittedBy?.name, dec: e.decidedBy?.name })),
      };
    },
  },
  policies: {
    module: "policies",
    async build(sp) {
      const { rows } = await listPolicies({ view: sp.view, q: sp.q, category: sp.category, skip: 0, take: MAX_ROWS });
      return {
        name: "Policies",
        columns: [
          { header: "Policy ID", key: "code", width: 11 }, { header: "Title", key: "title", width: 36 }, { header: "Category", key: "cat", width: 20 },
          { header: "Version in force", key: "ver", width: 10 }, { header: "In force from", key: "from", width: 14 }, { header: "Next review", key: "review", width: 14 },
          { header: "Draft pending", key: "draft", width: 10 }, { header: "Owner", key: "owner", width: 20 }, { header: "Archived", key: "arch", width: 9 }, { header: "Summary", key: "description", width: 40 },
        ],
        rows: rows.map((p) => {
          const cur = p.versions.find((v) => v.status === "PUBLISHED");
          const draft = p.versions.find((v) => v.status === "DRAFT");
          return { ...p, cat: CATEGORY_LABEL[p.category], ver: cur ? `v${cur.version}` : p.versions.some((v) => v.status === "WITHDRAWN") ? "Withdrawn" : "Not published", from: cur ? fmtDate(cur.effectiveFrom, true) : null, review: cur?.reviewDue ? fmtDate(cur.reviewDue, true) : null, draft: draft ? `v${draft.version}` : null, owner: p.owner?.name, arch: p.isArchived ? "Yes" : "" };
        }),
      };
    },
  },
  documents: {
    module: "policies",
    async build(sp) {
      const { rows } = await listRegister({ q: sp.q, kind: sp.kind, owner: sp.owner, developer: sp.developer, project: sp.project, expiry: sp.view, archived: sp.archived }, 0, MAX_ROWS);
      return {
        name: "Document register",
        columns: [
          { header: "Title", key: "t", width: 32 }, { header: "File name", key: "fileName", width: 34 }, { header: "Type", key: "kind", width: 18 }, { header: "Belongs to", key: "ownerType", width: 16 },
          { header: "Record", key: "owner", width: 34 }, { header: "Reference", key: "reference", width: 18 }, { header: "Expiry", key: "exp", width: 13 }, { header: "Size (KB)", key: "kb", width: 10 },
          { header: "Uploaded", key: "up", width: 20 }, { header: "Uploaded by", key: "by", width: 18 }, { header: "Removed", key: "arch", width: 9 },
        ],
        rows: rows.map((d) => { const o = ownerOfRow(d); return { ...d, t: d.title, kind: KIND_LABEL[d.kind], ownerType: o.type, owner: o.label, exp: d.expiryDate ? fmtDate(d.expiryDate, true) : null, kb: Math.round(d.sizeBytes / 1024), up: fmtDateTime(d.uploadedAt), by: d.uploadedBy?.name, arch: d.isArchived ? "Yes" : "" }; }),
      };
    },
  },
  "lead-template": {
    module: "leads",
    async build(): Promise<Sheet> {
      const cols = ["Developer/Company", "Project", "Customer Name", "Contact", "Email", "City", "Lead Received Date", "Last Calling Date", "Remarks", "Next Follow-up", "Lead Status", "Potential", "Source", "Site Visited", "Booked", "Assigned To"];
      return { name: "All Leads", columns: cols.map((h) => ({ header: h, key: h, width: Math.max(12, h.length + 2) })), rows: [] };
    },
  },
} satisfies typeof builders);

export async function GET(req: Request, { params }: { params: Promise<{ report: string }> }) {
  try {
    const { report } = await params;
    const b = builders[report];
    if (!b) return NextResponse.json({ error: "Unknown report" }, { status: 404 });
    const actor = await requirePermission(b.module, "export");
    const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
    const sheet = await b.build(sp);

    const wb = new ExcelJS.Workbook();
    wb.creator = "BBIT Partner ERP";
    wb.created = new Date();
    const ws = wb.addWorksheet(sheet.name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = sheet.columns;
    ws.addRows(sheet.rows);
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1C2B4A" } };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columns.length } };
    const buf = await wb.xlsx.writeBuffer();

    await prisma.auditLog.create({ data: { actorId: actor.id, action: "EXPORT", entity: "Report", entityId: report, summary: `Exported ${sheet.name} (${sheet.rows.length} rows)`, after: sp } });
    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(new Uint8Array(buf as ArrayBuffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="bbit-${report}-${stamp}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    const status = e instanceof AppError ? e.status : 500;
    if (status === 500) console.error(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Export failed" }, { status });
  }
}
