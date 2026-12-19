import "server-only";
import { z } from "zod";
import type { Prisma, PropertyType, UnitStatus } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit, diff } from "../audit";
import { AppError, NotFoundError } from "../errors";
import { humanize } from "../format";
import { optInt, optMoney, optNum, optStr } from "../validation/common";

export const PROPERTY_TYPES: PropertyType[] = ["PLOT", "APARTMENT", "VILLA"];
export const UNIT_STATUSES: UnitStatus[] = ["AVAILABLE", "ON_HOLD", "BOOKED", "SOLD", "WITHDRAWN"];
const COMMITTED: UnitStatus[] = ["BOOKED", "SOLD"];

const area = (l: string) => optNum(l).refine((v) => v == null || (v > 0 && v < 10_000_000), `${l} must be a positive number.`);

const unitFields = {
  propertyType: z.enum(PROPERTY_TYPES as [PropertyType, ...PropertyType[]], { error: "Choose a property type." }),
  tower: optStr(50),
  floor: optInt("Floor").refine((v) => v == null || (v >= -5 && v <= 200), "Floor must be between -5 and 200."),
  bhk: optInt("BHK").refine((v) => v == null || (v >= 0 && v <= 20), "BHK must be between 0 and 20."),
  carpetArea: area("Carpet area"),
  builtUpArea: area("Built-up area"),
  plotArea: area("Plot area"),
  dimensions: optStr(60),
  facing: optStr(40),
  roadWidth: optStr(40),
  configuration: optStr(100),
  price: optMoney,
  remarks: optStr(1000),
};

export const unitSchema = z.object({
  projectId: z.string({ error: "Choose a project." }).min(1, "Choose a project."),
  unitNumber: z.string({ error: "Unit number is required." }).trim().min(1, "Unit number is required.").max(40),
  ...unitFields,
});
export const unitEditSchema = z.object(unitFields);

/** Generate a series like P-001 … P-050 sharing the same attributes. */
export const seriesSchema = z
  .object({
    projectId: z.string({ error: "Choose a project." }).min(1, "Choose a project."),
    prefix: z.string().trim().max(20).default(""),
    start: z.coerce.number({ error: "Start number is required." }).int().min(0, "Start must be 0 or more."),
    count: z.coerce.number({ error: "Count is required." }).int().min(1, "Create at least 1 unit.").max(500, "Create at most 500 units at a time."),
    pad: z.coerce.number().int().min(0).max(6).default(0),
    ...unitFields,
  });

export type UnitFilters = { q?: string; project?: string; developer?: string; type?: string; status?: string; bhk?: string; city?: string; facing?: string };

export function unitWhere(f: UnitFilters): Prisma.UnitWhereInput {
  const where: Prisma.UnitWhereInput = { project: { isArchived: false } };
  if (f.q) where.OR = [{ unitNumber: { contains: f.q, mode: "insensitive" } }, { tower: { contains: f.q, mode: "insensitive" } }, { project: { name: { contains: f.q, mode: "insensitive" } } }];
  if (f.project) where.projectId = f.project;
  if (f.developer) where.project = { isArchived: false, developerId: f.developer };
  if (f.city) where.project = { ...(where.project as object), city: { equals: f.city, mode: "insensitive" } };
  if (f.type && PROPERTY_TYPES.includes(f.type as PropertyType)) where.propertyType = f.type as PropertyType;
  if (f.status && UNIT_STATUSES.includes(f.status as UnitStatus)) where.status = f.status as UnitStatus;
  if (f.bhk && /^\d+$/.test(f.bhk)) where.bhk = Number(f.bhk);
  if (f.facing) where.facing = { equals: f.facing, mode: "insensitive" };
  return where;
}

export async function listUnits(f: UnitFilters & { skip: number; take: number }) {
  await requirePermission("inventory", "view");
  const where = unitWhere(f);
  const [rows, total, counts] = await Promise.all([
    prisma.unit.findMany({
      where,
      include: { project: { select: { id: true, name: true, code: true, lastVerifiedAt: true } } },
      orderBy: [{ project: { name: "asc" } }, { tower: "asc" }, { unitNumber: "asc" }],
      skip: f.skip,
      take: f.take,
    }),
    prisma.unit.count({ where }),
    prisma.unit.groupBy({ by: ["status"], where: { ...where, status: undefined }, _count: { _all: true } }),
  ]);
  const summary = Object.fromEntries(UNIT_STATUSES.map((s) => [s, 0])) as Record<UnitStatus, number>;
  for (const c of counts) summary[c.status] = c._count._all;
  return { rows, total, summary };
}

export async function getUnit(id: string) {
  await requirePermission("inventory", "view");
  const u = await prisma.unit.findUnique({
    where: { id },
    include: {
      project: { select: { id: true, name: true, code: true, isArchived: true, developer: { select: { id: true, companyName: true } } } },
      createdBy: { select: { name: true } },
      history: { orderBy: { changedAt: "desc" }, include: { changedBy: { select: { name: true } } } },
    },
  });
  if (!u) throw new NotFoundError("Unit");
  return u;
}

async function activeProject(projectId: string) {
  const p = await prisma.project.findUnique({ where: { id: projectId } });
  if (!p || p.isArchived) throw new AppError("Choose an active project.", 400, { projectId: "Choose an active project." });
  return p;
}

function checkTypeFits(projectType: string, t: PropertyType) {
  const ok = projectType === "MIXED" || (projectType === "PLOTS" && t === "PLOT") || (projectType === "APARTMENTS" && t === "APARTMENT") || (projectType === "VILLAS" && t === "VILLA");
  if (!ok) throw new AppError(`A ${humanize(projectType)} project cannot hold ${humanize(t)} units.`, 400, { propertyType: "Does not match project type." });
}

export async function createUnit(input: z.infer<typeof unitSchema>) {
  const actor = await requirePermission("inventory", "create");
  const p = await activeProject(input.projectId);
  checkTypeFits(p.projectType, input.propertyType);
  return prisma.$transaction(async (tx) => {
    const u = await tx.unit.create({ data: { ...input, status: "AVAILABLE", createdById: actor.id } });
    await tx.unitStatusHistory.create({ data: { unitId: u.id, fromStatus: null, toStatus: "AVAILABLE", reason: "Unit created", changedById: actor.id } });
    await audit(tx, actor, { action: "CREATE", entity: "Unit", entityId: u.id, summary: `Added unit ${u.unitNumber} to ${p.code}`, after: u });
    return u;
  });
}

export async function createSeries(input: z.infer<typeof seriesSchema>) {
  const actor = await requirePermission("inventory", "create");
  const p = await activeProject(input.projectId);
  checkTypeFits(p.projectType, input.propertyType);
  const { prefix, start, count, pad, projectId, ...attrs } = input;
  const numbers = Array.from({ length: count }, (_, i) => `${prefix}${String(start + i).padStart(pad, "0")}`);
  const clash = await prisma.unit.findMany({ where: { projectId, unitNumber: { in: numbers } }, select: { unitNumber: true }, take: 5 });
  if (clash.length) throw new AppError(`These unit numbers already exist in this project: ${clash.map((c) => c.unitNumber).join(", ")}${clash.length === 5 ? "…" : ""}`);
  return prisma.$transaction(async (tx) => {
    const created = await tx.unit.createManyAndReturn({
      data: numbers.map((unitNumber) => ({ ...attrs, projectId, unitNumber, status: "AVAILABLE" as const, createdById: actor.id })),
      select: { id: true },
    });
    await tx.unitStatusHistory.createMany({ data: created.map((c) => ({ unitId: c.id, fromStatus: null, toStatus: "AVAILABLE" as const, reason: "Unit created (series)", changedById: actor.id })) });
    await audit(tx, actor, { action: "CREATE", entity: "Unit", entityId: projectId, summary: `Added ${count} units ${numbers[0]}…${numbers[numbers.length - 1]} to ${p.code}`, after: { ...attrs, count } });
    return created.length;
  }, { timeout: 30_000 });
}

export async function updateUnit(id: string, input: z.infer<typeof unitEditSchema>) {
  const actor = await requirePermission("inventory", "edit");
  return prisma.$transaction(async (tx) => {
    const before = await tx.unit.findUnique({ where: { id }, include: { project: true } });
    if (!before) throw new NotFoundError("Unit");
    if (before.project.isArchived) throw new AppError("The project is archived.");
    checkTypeFits(before.project.projectType, input.propertyType);
    const u = await tx.unit.update({ where: { id }, data: input });
    const ch = diff(before as unknown as Record<string, unknown>, input);
    if (ch.changed.length) await audit(tx, actor, { action: "UPDATE", entity: "Unit", entityId: id, summary: `Updated unit ${u.unitNumber} (${before.project.code}): ${ch.changed.join(", ")}`, before: ch.before, after: ch.after });
    return u;
  });
}

/**
 * Change status for one or many units. Each change writes an append-only history row and is guarded against
 * concurrent edits (the row must still have the status the user saw). Moving a committed (booked/sold) unit
 * back requires a reason.
 */
export async function changeUnitStatus(ids: string[], toStatus: UnitStatus, reason: string | null) {
  const actor = await requirePermission("inventory", "edit");
  if (!UNIT_STATUSES.includes(toStatus)) throw new AppError("Choose a valid status.");
  if (ids.length === 0) throw new AppError("Select at least one unit.");
  if (ids.length > 500) throw new AppError("Update at most 500 units at a time.");
  return prisma.$transaction(async (tx) => {
    const units = await tx.unit.findMany({ where: { id: { in: ids } }, include: { project: { select: { code: true, isArchived: true } } } });
    if (units.length !== ids.length) throw new NotFoundError("One or more units");
    const held = await tx.booking.findMany({ where: { unitId: { in: ids }, status: { in: ["INITIATED", "CONFIRMED", "REGISTERED"] } }, select: { unitId: true, code: true } });
    let changed = 0;
    for (const u of units) {
      if (u.status === toStatus) continue;
      const hb = held.find((h) => h.unitId === u.id);
      if (hb) throw new AppError(`Unit ${u.unitNumber} is held by booking ${hb.code}. Its status changes with the booking (confirm, register or cancel).`, 409);
      if (u.project.isArchived) throw new AppError(`Unit ${u.unitNumber} belongs to an archived project.`);
      if (COMMITTED.includes(u.status) && !reason?.trim())
        throw new AppError(`Unit ${u.unitNumber} is ${humanize(u.status)}. Give a reason to change it.`, 400, { reason: "Reason required." });
      if (u.status === "SOLD" && toStatus === "BOOKED") throw new AppError(`Unit ${u.unitNumber} is already sold.`);
      const res = await tx.unit.updateMany({ where: { id: u.id, status: u.status }, data: { status: toStatus, statusUpdatedAt: new Date() } });
      if (res.count !== 1) throw new AppError(`Unit ${u.unitNumber} was changed by someone else. Reload and try again.`, 409);
      await tx.unitStatusHistory.create({ data: { unitId: u.id, fromStatus: u.status, toStatus, reason: reason?.trim() || null, changedById: actor.id } });
      changed++;
    }
    if (changed)
      await audit(tx, actor, {
        action: "STATUS_CHANGE", entity: "Unit", entityId: ids.length === 1 ? ids[0] : null,
        summary: `Set ${changed} unit(s) to ${humanize(toStatus)}: ${units.slice(0, 10).map((u) => `${u.project.code}/${u.unitNumber}`).join(", ")}${units.length > 10 ? "…" : ""}`,
        after: { toStatus, reason, unitIds: ids },
      });
    return changed;
  });
}
