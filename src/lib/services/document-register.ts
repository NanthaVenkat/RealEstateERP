import "server-only";
import { z } from "zod";
import type { DocumentKind, Prisma, Role } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit, diff } from "../audit";
import { AppError, NotFoundError } from "../errors";
import { can, type Module } from "../rbac";
import { istToday } from "../format";
import { optDate, optStr } from "../validation/common";
import { ownerModule } from "./documents";

/**
 * The document register: one searchable list of every file held in the ERP (developer agreements, project files,
 * commission agreements, visit evidence, booking proofs, invoices, payment proofs, bills and policy files), with a title,
 * reference and expiry date for renewals. Files still belong to their record; access follows the record's module.
 */
export const KIND_LABEL: Record<DocumentKind, string> = {
  AGREEMENT: "Agreement", BROCHURE: "Brochure", IMAGE: "Image", FLOOR_PLAN: "Floor plan", LAYOUT_PLAN: "Layout plan", PRICE_LIST: "Price list",
  APPROVAL: "Approval / RERA", VISIT_EVIDENCE: "Visit evidence", BOOKING_PROOF: "Booking confirmation", INVOICE: "Invoice copy",
  PAYMENT_PROOF: "Payment proof", EXPENSE_BILL: "Bill / receipt", POLICY: "Policy file", OTHER: "Other",
};

export const OWNER_TYPES = {
  developer: { label: "Developer", field: "developerId", module: "developers" },
  project: { label: "Project", field: "projectId", module: "projects" },
  commission: { label: "Commission rule", field: "commissionRuleId", module: "commission" },
  siteVisit: { label: "Site visit", field: "siteVisitId", module: "siteVisits" },
  booking: { label: "Booking", field: "bookingId", module: "bookings" },
  invoice: { label: "Invoice", field: "invoiceId", module: "commission" },
  receipt: { label: "Receipt", field: "receiptId", module: "commission" },
  expense: { label: "Expense", field: "expenseId", module: "finance" },
  policy: { label: "Policy", field: "policyVersionId", module: "policies" },
} as const satisfies Record<string, { label: string; field: string; module: Module }>;
export type OwnerType = keyof typeof OWNER_TYPES;

export const EXPIRY_VIEWS = [["all", "All"], ["expired", "Expired"], ["30", "Expiring in 30 days"], ["90", "Expiring in 90 days"], ["none", "No expiry set"]] as const;

export type RegisterFilters = { q?: string; kind?: string; owner?: string; developer?: string; project?: string; expiry?: string; archived?: string };

/** Only documents whose owning record the user may view; unpublished policy drafts only for policy editors. */
function visibleTo(role: Role): Prisma.DocumentWhereInput {
  const or: Prisma.DocumentWhereInput[] = [];
  for (const t of Object.values(OWNER_TYPES)) {
    if (!can(role, t.module, "view")) continue;
    if (t.field === "policyVersionId") {
      or.push(can(role, "policies", "edit") ? { policyVersionId: { not: null } } : { policyVersion: { status: { in: ["PUBLISHED", "SUPERSEDED", "WITHDRAWN"] } } });
      continue;
    }
    // A file counts under the most specific record it belongs to (same order as ownerModule).
    or.push({ [t.field]: { not: null } });
  }
  return or.length ? { OR: or } : { id: "__none__" };
}

export function registerWhere(f: RegisterFilters, role: Role): Prisma.DocumentWhereInput {
  const today = istToday();
  const and: Prisma.DocumentWhereInput[] = [visibleTo(role), { isArchived: f.archived === "1" }];
  if (f.q) and.push({ OR: [{ fileName: { contains: f.q, mode: "insensitive" } }, { title: { contains: f.q, mode: "insensitive" } }, { reference: { contains: f.q, mode: "insensitive" } }] });
  if (f.kind && f.kind in KIND_LABEL) and.push({ kind: f.kind as DocumentKind });
  if (f.owner && f.owner in OWNER_TYPES) and.push({ [OWNER_TYPES[f.owner as OwnerType].field]: { not: null } });
  if (f.developer) and.push({ OR: [{ developerId: f.developer }, { project: { developerId: f.developer } }, { booking: { project: { developerId: f.developer } } }, { invoice: { developerId: f.developer } }] });
  if (f.project) and.push({ OR: [{ projectId: f.project }, { commissionRule: { projectId: f.project } }, { booking: { projectId: f.project } }, { invoice: { projectId: f.project } }, { siteVisit: { projectId: f.project } }, { expense: { projectId: f.project } }] });
  const days = (n: number) => new Date(today.getTime() + n * 86_400_000);
  if (f.expiry === "expired") and.push({ expiryDate: { lt: today } });
  else if (f.expiry === "30") and.push({ expiryDate: { gte: today, lte: days(30) } });
  else if (f.expiry === "90") and.push({ expiryDate: { gte: today, lte: days(90) } });
  else if (f.expiry === "none") and.push({ expiryDate: null });
  return { AND: and };
}

export const registerInclude = {
  uploadedBy: { select: { name: true } },
  registerUpdatedBy: { select: { name: true } },
  developer: { select: { id: true, code: true, companyName: true, agreementExpiryDate: true } },
  project: { select: { id: true, code: true, name: true } },
  commissionRule: { select: { id: true, code: true, project: { select: { id: true, name: true } } } },
  siteVisit: { select: { id: true, code: true, lead: { select: { id: true } } } },
  booking: { select: { id: true, code: true } },
  invoice: { select: { id: true, code: true, invoiceNumber: true } },
  receipt: { select: { id: true, code: true, invoiceId: true } },
  expense: { select: { id: true, code: true } },
  policyVersion: { select: { version: true, status: true, policy: { select: { id: true, code: true, title: true } } } },
} satisfies Prisma.DocumentInclude;
export type RegisterRow = Prisma.DocumentGetPayload<{ include: typeof registerInclude }>;

/** Where a file belongs: label and in-app link. */
export function ownerOfRow(d: RegisterRow): { type: string; label: string; href: string | null } {
  if (d.policyVersion) return { type: "Policy", label: `${d.policyVersion.policy.code} ${d.policyVersion.policy.title} (v${d.policyVersion.version})`, href: `/policies/${d.policyVersion.policy.id}` };
  if (d.expense) return { type: "Expense", label: d.expense.code, href: `/finance/expenses/${d.expense.id}` };
  if (d.receipt) return { type: "Receipt", label: d.receipt.code, href: `/commission/invoices/${d.receipt.invoiceId}` };
  if (d.invoice) return { type: "Invoice", label: `${d.invoice.code} · ${d.invoice.invoiceNumber}`, href: `/commission/invoices/${d.invoice.id}` };
  if (d.booking) return { type: "Booking", label: d.booking.code, href: `/bookings/${d.booking.id}` };
  if (d.siteVisit) return { type: "Site visit", label: d.siteVisit.code, href: `/site-visits/${d.siteVisit.id}` };
  if (d.commissionRule) return { type: "Commission rule", label: `${d.commissionRule.code} · ${d.commissionRule.project.name}`, href: `/projects/${d.commissionRule.project.id}` };
  if (d.project) return { type: "Project", label: `${d.project.code} · ${d.project.name}`, href: `/projects/${d.project.id}` };
  if (d.developer) return { type: "Developer", label: `${d.developer.code} · ${d.developer.companyName}`, href: `/developers/${d.developer.id}` };
  return { type: "—", label: "—", href: null };
}

export async function listRegister(f: RegisterFilters, skip: number, take: number) {
  const user = await requirePermission("policies", "view");
  const where = registerWhere(f, user.role);
  const [rows, total] = await Promise.all([
    prisma.document.findMany({ where, include: registerInclude, orderBy: [{ expiryDate: { sort: "asc", nulls: "last" } }, { uploadedAt: "desc" }], skip, take }),
    prisma.document.count({ where }),
  ]);
  return { rows, total, role: user.role };
}

export async function registerSummary() {
  const user = await requirePermission("policies", "view");
  const base = visibleTo(user.role);
  const today = istToday();
  const c = (w: Prisma.DocumentWhereInput) => prisma.document.count({ where: { AND: [base, { isArchived: false }, w] } });
  const [total, expired, soon30, noExpiryAgreements] = await Promise.all([
    c({}), c({ expiryDate: { lt: today } }), c({ expiryDate: { gte: today, lte: new Date(today.getTime() + 30 * 86_400_000) } }),
    c({ kind: { in: ["AGREEMENT", "APPROVAL"] }, expiryDate: null }),
  ]);
  return { total, expired, soon30, noExpiryAgreements };
}

export const registerEntrySchema = z.object({
  title: optStr(200),
  reference: optStr(100),
  expiryDate: optDate,
});

/** Set a file's register details (title, reference, expiry). Needs edit permission on the record the file belongs to. */
export async function updateRegisterEntry(id: string, input: z.infer<typeof registerEntrySchema>) {
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) throw new NotFoundError("Document");
  const owner = Object.fromEntries(Object.values(OWNER_TYPES).map((t) => [t.field, (doc as Record<string, unknown>)[t.field] ?? undefined]).filter(([, v]) => v));
  const actor = await requirePermission(ownerModule(owner), "edit");
  if (doc.isArchived) throw new AppError("This file has been removed from its record.");
  if (input.expiryDate && input.expiryDate.getUTCFullYear() > 2200) throw new AppError("Check the expiry date.", 400, { expiryDate: "Too far ahead." });
  return prisma.$transaction(async (tx) => {
    const changes = diff(doc as unknown as Record<string, unknown>, input);
    if (!changes) return doc;
    const u = await tx.document.update({ where: { id }, data: { ...input, registerUpdatedAt: new Date(), registerUpdatedById: actor.id } });
    await audit(tx, actor, { action: "DOCUMENT_REGISTER", entity: "Document", entityId: id, summary: `Register details updated for "${doc.fileName}"`, ...changes });
    return u;
  });
}
