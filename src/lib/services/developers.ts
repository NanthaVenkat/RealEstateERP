import "server-only";
import { z } from "zod";
import type { DeveloperNoteKind, DeveloperStatus, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit, diff } from "../audit";
import { nextCode } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { humanize } from "../format";
import { mobile, optDate, optEmail, optId, optStr, reqStr } from "../validation/common";

export const DEVELOPER_STATUSES: DeveloperStatus[] = ["PROSPECT", "UNDER_DISCUSSION", "AGREEMENT_PENDING", "ACTIVE", "INACTIVE", "SUSPENDED"];

export const developerSchema = z
  .object({
    companyName: reqStr("Company name", 200),
    displayName: optStr(200),
    contactPerson: reqStr("Contact person", 120),
    designation: optStr(100),
    mobile,
    email: optEmail,
    officeAddress: optStr(500),
    city: reqStr("City", 100),
    gstNumber: z.preprocess(
      (v) => (v == null || (typeof v === "string" && v.trim() === "") ? null : typeof v === "string" ? v.trim().toUpperCase() : v),
      z.string().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "Enter a valid 15-character GSTIN.").nullable(),
    ),
    registrationDetails: optStr(500),
    relationshipOwnerId: optId,
    status: z.enum(DEVELOPER_STATUSES as [DeveloperStatus, ...DeveloperStatus[]]),
    agreementStartDate: optDate,
    agreementExpiryDate: optDate,
  })
  .refine((d) => !d.agreementStartDate || !d.agreementExpiryDate || d.agreementExpiryDate >= d.agreementStartDate, {
    message: "Expiry date must be on or after the start date.",
    path: ["agreementExpiryDate"],
  });
export type DeveloperInput = z.infer<typeof developerSchema>;

export type DeveloperFilters = { q?: string; status?: string; city?: string; owner?: string; archived?: string; expiring?: string };

export function developerWhere(f: DeveloperFilters): Prisma.DeveloperWhereInput {
  const where: Prisma.DeveloperWhereInput = { isArchived: f.archived === "1" };
  if (f.q)
    where.OR = [
      { companyName: { contains: f.q, mode: "insensitive" } },
      { displayName: { contains: f.q, mode: "insensitive" } },
      { code: { contains: f.q, mode: "insensitive" } },
      { contactPerson: { contains: f.q, mode: "insensitive" } },
      { mobile: { contains: f.q } },
    ];
  if (f.status && DEVELOPER_STATUSES.includes(f.status as DeveloperStatus)) where.status = f.status as DeveloperStatus;
  if (f.city) where.city = { equals: f.city, mode: "insensitive" };
  if (f.owner) where.relationshipOwnerId = f.owner;
  if (f.expiring === "1") {
    const in60 = new Date(Date.now() + 60 * 86400_000);
    where.agreementExpiryDate = { lte: in60 };
  }
  return where;
}

export async function listDevelopers(f: DeveloperFilters & { skip: number; take: number }) {
  await requirePermission("developers", "view");
  const where = developerWhere(f);
  const [rows, total] = await Promise.all([
    prisma.developer.findMany({
      where,
      include: { relationshipOwner: { select: { name: true } }, _count: { select: { projects: { where: { isArchived: false } } } } },
      orderBy: { companyName: "asc" },
      skip: f.skip,
      take: f.take,
    }),
    prisma.developer.count({ where }),
  ]);
  return { rows, total };
}

export async function developerCities() {
  const rows = await prisma.developer.findMany({ where: { isArchived: false }, distinct: ["city"], select: { city: true }, orderBy: { city: "asc" } });
  return rows.map((r) => r.city);
}

export async function developerOptions() {
  return prisma.developer.findMany({ where: { isArchived: false }, select: { id: true, companyName: true, code: true }, orderBy: { companyName: "asc" } });
}

export async function getDeveloper(id: string) {
  await requirePermission("developers", "view");
  const d = await prisma.developer.findUnique({
    where: { id },
    include: {
      relationshipOwner: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
      projects: {
        where: { isArchived: false },
        orderBy: { name: "asc" },
        include: { _count: { select: { units: true } } },
      },
      notes: { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true } } } },
      documents: { where: { isArchived: false }, orderBy: { uploadedAt: "desc" }, include: { uploadedBy: { select: { name: true } } } },
    },
  });
  if (!d) throw new NotFoundError("Developer");
  return d;
}

async function assertOwner(id: string | null) {
  if (!id) return;
  const u = await prisma.user.findFirst({ where: { id, isActive: true } });
  if (!u) throw new AppError("Relationship owner must be an active user.", 400, { relationshipOwnerId: "Choose an active user." });
}

export async function createDeveloper(input: DeveloperInput) {
  const actor = await requirePermission("developers", "create");
  await assertOwner(input.relationshipOwnerId);
  const dup = await prisma.developer.findFirst({ where: { companyName: { equals: input.companyName, mode: "insensitive" }, isArchived: false } });
  if (dup) throw new AppError(`A developer named "${dup.companyName}" already exists (${dup.code}).`, 400, { companyName: "Duplicate company name." });
  return prisma.$transaction(async (tx) => {
    const code = await nextCode(tx, "developer");
    const d = await tx.developer.create({ data: { ...input, code, createdById: actor.id } });
    await tx.developerNote.create({ data: { developerId: d.id, kind: "STATUS_CHANGE", body: `Onboarded with status ${humanize(d.status)}.`, authorId: actor.id } });
    await audit(tx, actor, { action: "CREATE", entity: "Developer", entityId: d.id, summary: `Created developer ${code} ${d.companyName}`, after: d });
    return d;
  });
}

export async function updateDeveloper(id: string, input: DeveloperInput) {
  const actor = await requirePermission("developers", "edit");
  await assertOwner(input.relationshipOwnerId);
  return prisma.$transaction(async (tx) => {
    const before = await tx.developer.findUnique({ where: { id } });
    if (!before) throw new NotFoundError("Developer");
    if (before.isArchived) throw new AppError("Archived developers cannot be edited. Restore it first.");
    const d = await tx.developer.update({ where: { id }, data: input });
    const ch = diff(before as unknown as Record<string, unknown>, input);
    if (ch.changed.length) {
      await audit(tx, actor, { action: "UPDATE", entity: "Developer", entityId: id, summary: `Updated ${d.code}: ${ch.changed.join(", ")}`, before: ch.before, after: ch.after });
    }
    if (before.status !== d.status) {
      await tx.developerNote.create({
        data: { developerId: id, kind: "STATUS_CHANGE", body: `Status changed from ${humanize(before.status)} to ${humanize(d.status)}.`, authorId: actor.id },
      });
    }
    return d;
  });
}

export async function addDeveloperNote(developerId: string, kind: DeveloperNoteKind, body: string) {
  const actor = await requirePermission("developers", "edit");
  if (!body.trim()) throw new AppError("Note cannot be empty.");
  if (kind === "STATUS_CHANGE") throw new AppError("Status-change entries are recorded automatically.");
  return prisma.$transaction(async (tx) => {
    const exists = await tx.developer.findUnique({ where: { id: developerId }, select: { id: true } });
    if (!exists) throw new NotFoundError("Developer");
    const n = await tx.developerNote.create({ data: { developerId, kind, body: body.trim().slice(0, 4000), authorId: actor.id } });
    await audit(tx, actor, { action: "NOTE", entity: "Developer", entityId: developerId, summary: `Added ${kind.toLowerCase()} note` });
    return n;
  });
}

export async function setDeveloperArchived(id: string, archived: boolean) {
  const actor = await requirePermission("developers", "delete");
  return prisma.$transaction(async (tx) => {
    const d = await tx.developer.findUnique({ where: { id }, include: { _count: { select: { projects: { where: { isArchived: false } } } } } });
    if (!d) throw new NotFoundError("Developer");
    if (archived && d._count.projects > 0) throw new AppError(`Archive or reassign this developer's ${d._count.projects} active project(s) first.`);
    await tx.developer.update({ where: { id }, data: { isArchived: archived } });
    await audit(tx, actor, { action: archived ? "ARCHIVE" : "RESTORE", entity: "Developer", entityId: id, summary: `${archived ? "Archived" : "Restored"} ${d.code} ${d.companyName}` });
  });
}
