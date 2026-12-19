import "server-only";
import { z } from "zod";
import type { Prisma, ProjectStatus, ProjectType, ProjectVisibility, PropertyCategory, UnitStatus, VerificationStatus } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit, diff } from "../audit";
import { nextCode } from "../codes";
import { AppError, NotFoundError } from "../errors";
import { getSettings } from "../settings";
import { optDate, optId, optInt, optMoney, optNum, optStr, reqStr } from "../validation/common";

export const PROJECT_TYPES: ProjectType[] = ["PLOTS", "APARTMENTS", "VILLAS", "MIXED"];
export const PROPERTY_CATEGORIES: PropertyCategory[] = ["RESIDENTIAL", "COMMERCIAL", "MIXED_USE", "OTHER"];
export const PROJECT_STATUSES: ProjectStatus[] = ["UPCOMING", "ACTIVE", "ON_HOLD", "COMPLETED", "INACTIVE"];
export const VISIBILITIES: ProjectVisibility[] = ["INTERNAL", "APPROVED_FOR_MARKETING", "LIVE_FOR_CRM", "TEMPORARILY_HIDDEN", "INACTIVE"];
export const VERIFICATION: VerificationStatus[] = ["UNVERIFIED", "VERIFIED", "NEEDS_REVIEW"];
export const UNIT_STATUSES: UnitStatus[] = ["AVAILABLE", "ON_HOLD", "BOOKED", "SOLD", "WITHDRAWN"];

const MAPS_RE = /^https:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/i;

/** Pull coordinates out of common Google Maps URL shapes (…/@12.97,77.59,… or ?q=12.97,77.59). */
export function coordsFromMapsUrl(url: string): { lat: number; lng: number } | null {
  const m = url.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/) ?? url.match(/[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export const projectSchema = z
  .object({
    developerId: z.string({ error: "Choose a developer." }).min(1, "Choose a developer."),
    name: reqStr("Project name", 200),
    projectCode: z.string({ error: "Project code is required." }).trim().toUpperCase().min(2, "Project code is required.").max(30).regex(/^[A-Z0-9\-_/]+$/, "Use letters, numbers, - _ / only."),
    projectType: z.enum(PROJECT_TYPES as [ProjectType, ...ProjectType[]], { error: "Choose a project type." }),
    propertyCategory: z.enum(PROPERTY_CATEGORIES as [PropertyCategory, ...PropertyCategory[]]),
    address: reqStr("Address", 500),
    locality: reqStr("Area / locality", 120),
    city: reqStr("City", 100),
    pinCode: z.string({ error: "PIN code is required." }).trim().regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit PIN code."),
    mapsUrl: z.string({ error: "Google Maps location is required." }).trim().min(1, "Google Maps location is required.").refine((s) => MAPS_RE.test(s), "Paste a Google Maps link (https://maps.app.goo.gl/… or https://www.google.com/maps/…)."),
    latitude: optNum("Latitude").refine((v) => v == null || Math.abs(v) <= 90, "Latitude must be between -90 and 90."),
    longitude: optNum("Longitude").refine((v) => v == null || Math.abs(v) <= 180, "Longitude must be between -180 and 180."),
    landmarks: optStr(1000),
    totalUnits: optInt("Total units").transform((v) => v ?? 0).refine((v) => v >= 0, "Total units cannot be negative."),
    totalLandArea: optStr(100),
    description: optStr(5000),
    startingPrice: optMoney,
    priceMin: optMoney,
    priceMax: optMoney,
    amenities: z.preprocess((v) => (typeof v === "string" ? v.split(",").map((s) => s.trim()).filter(Boolean) : v ?? []), z.array(z.string().max(80)).max(60)),
    reraNumber: optStr(100),
    approvalDetails: optStr(2000),
    launchDate: optDate,
    expectedCompletionDate: optDate,
    projectManagerId: optId,
    status: z.enum(PROJECT_STATUSES as [ProjectStatus, ...ProjectStatus[]]),
    visibility: z.enum(VISIBILITIES as [ProjectVisibility, ...ProjectVisibility[]]),
  })
  .refine((d) => d.priceMin == null || d.priceMax == null || d.priceMax >= d.priceMin, { message: "Maximum price must be ≥ minimum price.", path: ["priceMax"] })
  .refine((d) => !d.launchDate || !d.expectedCompletionDate || d.expectedCompletionDate >= d.launchDate, { message: "Completion must be on or after launch.", path: ["expectedCompletionDate"] })
  .transform((d) => {
    if (d.latitude == null || d.longitude == null) {
      const c = coordsFromMapsUrl(d.mapsUrl);
      if (c) return { ...d, latitude: c.lat, longitude: c.lng };
    }
    return d;
  });
export type ProjectInput = z.infer<typeof projectSchema>;

export type ProjectFilters = { q?: string; developer?: string; type?: string; status?: string; city?: string; verification?: string; visibility?: string; manager?: string; archived?: string; stale?: string };

export async function projectWhere(f: ProjectFilters): Promise<Prisma.ProjectWhereInput> {
  const where: Prisma.ProjectWhereInput = { isArchived: f.archived === "1" };
  if (f.q)
    where.OR = [
      { name: { contains: f.q, mode: "insensitive" } },
      { projectCode: { contains: f.q, mode: "insensitive" } },
      { code: { contains: f.q, mode: "insensitive" } },
      { locality: { contains: f.q, mode: "insensitive" } },
      { developer: { companyName: { contains: f.q, mode: "insensitive" } } },
    ];
  if (f.developer) where.developerId = f.developer;
  if (f.type && PROJECT_TYPES.includes(f.type as ProjectType)) where.projectType = f.type as ProjectType;
  if (f.status && PROJECT_STATUSES.includes(f.status as ProjectStatus)) where.status = f.status as ProjectStatus;
  if (f.visibility && VISIBILITIES.includes(f.visibility as ProjectVisibility)) where.visibility = f.visibility as ProjectVisibility;
  if (f.verification && VERIFICATION.includes(f.verification as VerificationStatus)) where.verificationStatus = f.verification as VerificationStatus;
  if (f.city) where.city = { equals: f.city, mode: "insensitive" };
  if (f.manager) where.projectManagerId = f.manager;
  if (f.stale === "1") {
    const { verificationStaleDays } = await getSettings();
    where.AND = [{ OR: [{ lastVerifiedAt: null }, { lastVerifiedAt: { lt: new Date(Date.now() - verificationStaleDays * 86400_000) } }] }];
  }
  return where;
}

/** Live unit counts per project, from the unit register. */
export async function inventoryByProject(projectIds: string[]) {
  const rows = await prisma.unit.groupBy({ by: ["projectId", "status"], where: { projectId: { in: projectIds } }, _count: { _all: true } });
  const out: Record<string, Record<UnitStatus | "TOTAL", number>> = {};
  for (const id of projectIds) out[id] = { AVAILABLE: 0, ON_HOLD: 0, BOOKED: 0, SOLD: 0, WITHDRAWN: 0, TOTAL: 0 };
  for (const r of rows) {
    out[r.projectId][r.status] = r._count._all;
    out[r.projectId].TOTAL += r._count._all;
  }
  return out;
}

export async function listProjects(f: ProjectFilters & { skip: number; take: number }) {
  await requirePermission("projects", "view");
  const where = await projectWhere(f);
  const [rows, total] = await Promise.all([
    prisma.project.findMany({
      where,
      include: { developer: { select: { id: true, companyName: true } }, projectManager: { select: { name: true } } },
      orderBy: [{ name: "asc" }],
      skip: f.skip,
      take: f.take,
    }),
    prisma.project.count({ where }),
  ]);
  const inv = await inventoryByProject(rows.map((r) => r.id));
  return { rows: rows.map((r) => ({ ...r, inventory: inv[r.id] })), total };
}

export async function projectCities() {
  const r = await prisma.project.findMany({ where: { isArchived: false }, distinct: ["city"], select: { city: true }, orderBy: { city: "asc" } });
  return r.map((x) => x.city);
}
export async function projectOptions(developerId?: string) {
  return prisma.project.findMany({
    where: { isArchived: false, ...(developerId ? { developerId } : {}) },
    select: { id: true, name: true, projectCode: true, projectType: true, developerId: true },
    orderBy: { name: "asc" },
  });
}

export async function getProject(id: string) {
  await requirePermission("projects", "view");
  const p = await prisma.project.findUnique({
    where: { id },
    include: {
      developer: { select: { id: true, companyName: true, code: true, status: true } },
      projectManager: { select: { id: true, name: true } },
      lastVerifiedBy: { select: { name: true } },
      createdBy: { select: { name: true } },
      documents: { where: { isArchived: false }, orderBy: { uploadedAt: "desc" }, include: { uploadedBy: { select: { name: true } } } },
      commissionRules: { orderBy: [{ status: "asc" }, { effectiveFrom: "desc" }] },
    },
  });
  if (!p) throw new NotFoundError("Project");
  const byTypeStatus = await prisma.unit.groupBy({ by: ["propertyType", "status"], where: { projectId: id }, _count: { _all: true } });
  const inv = (await inventoryByProject([id]))[id];
  return { ...p, inventory: inv, inventoryByType: byTypeStatus.map((r) => ({ type: r.propertyType, status: r.status, count: r._count._all })) };
}

async function assertRefs(input: ProjectInput) {
  const dev = await prisma.developer.findUnique({ where: { id: input.developerId } });
  if (!dev || dev.isArchived) throw new AppError("Choose an active developer.", 400, { developerId: "Choose an active developer." });
  if (input.projectManagerId) {
    const u = await prisma.user.findFirst({ where: { id: input.projectManagerId, isActive: true } });
    if (!u) throw new AppError("Project manager must be an active user.", 400, { projectManagerId: "Choose an active user." });
  }
}

export async function createProject(input: ProjectInput) {
  const actor = await requirePermission("projects", "create");
  await assertRefs(input);
  return prisma.$transaction(async (tx) => {
    const code = await nextCode(tx, "project");
    const p = await tx.project.create({ data: { ...input, code, createdById: actor.id } });
    await audit(tx, actor, { action: "CREATE", entity: "Project", entityId: p.id, summary: `Created project ${code} ${p.name}`, after: p });
    return p;
  });
}

export async function updateProject(id: string, input: ProjectInput) {
  const actor = await requirePermission("projects", "edit");
  await assertRefs(input);
  return prisma.$transaction(async (tx) => {
    const before = await tx.project.findUnique({ where: { id } });
    if (!before) throw new NotFoundError("Project");
    if (before.isArchived) throw new AppError("Archived projects cannot be edited. Restore it first.");
    // Commercial/location changes mean the record needs re-verification.
    const sensitive: (keyof ProjectInput)[] = ["startingPrice", "priceMin", "priceMax", "mapsUrl", "totalUnits", "status"];
    const ch = diff(before as unknown as Record<string, unknown>, input);
    const needsReview = before.verificationStatus === "VERIFIED" && ch.changed.some((k) => sensitive.includes(k as keyof ProjectInput));
    const p = await tx.project.update({ where: { id }, data: { ...input, ...(needsReview ? { verificationStatus: "NEEDS_REVIEW" } : {}) } });
    if (ch.changed.length) {
      await audit(tx, actor, {
        action: "UPDATE", entity: "Project", entityId: id,
        summary: `Updated ${p.code}: ${ch.changed.join(", ")}${needsReview ? " (verification reset to Needs Review)" : ""}`,
        before: ch.before, after: ch.after,
      });
    }
    return p;
  });
}

export async function setProjectVerification(id: string, status: VerificationStatus) {
  const actor = await requirePermission("projects", "approve");
  return prisma.$transaction(async (tx) => {
    const p = await tx.project.findUnique({ where: { id } });
    if (!p) throw new NotFoundError("Project");
    const data: Prisma.ProjectUpdateInput =
      status === "VERIFIED" ? { verificationStatus: status, lastVerifiedAt: new Date(), lastVerifiedBy: { connect: { id: actor.id } } } : { verificationStatus: status };
    await tx.project.update({ where: { id }, data });
    await audit(tx, actor, { action: "VERIFY", entity: "Project", entityId: id, summary: `Set ${p.code} verification to ${status}`, before: { verificationStatus: p.verificationStatus }, after: { verificationStatus: status } });
  });
}

export async function setProjectArchived(id: string, archived: boolean) {
  const actor = await requirePermission("projects", "delete");
  return prisma.$transaction(async (tx) => {
    const p = await tx.project.findUnique({ where: { id }, include: { developer: true } });
    if (!p) throw new NotFoundError("Project");
    if (!archived && p.developer.isArchived) throw new AppError("Restore the developer first.");
    if (archived) {
      const committed = await tx.unit.count({ where: { projectId: id, status: { in: ["ON_HOLD", "BOOKED"] } } });
      if (committed > 0) throw new AppError(`${committed} unit(s) are on hold or booked. Resolve them before archiving.`);
    }
    await tx.project.update({ where: { id }, data: { isArchived: archived } });
    await audit(tx, actor, { action: archived ? "ARCHIVE" : "RESTORE", entity: "Project", entityId: id, summary: `${archived ? "Archived" : "Restored"} ${p.code} ${p.name}` });
  });
}
