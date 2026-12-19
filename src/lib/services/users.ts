import "server-only";
import { z } from "zod";
import type { Prisma, Role } from "@prisma/client";
import { prisma } from "../db";
import { hashPassword, passwordProblem, requirePermission, type SessionUser } from "../auth";
import { audit, diff } from "../audit";
import { AppError, NotFoundError } from "../errors";
import { optStr, reqStr } from "../validation/common";

export const userSchema = z.object({
  name: reqStr("Name", 120),
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  phone: optStr(20),
  designation: optStr(100),
  role: z.enum(["SUPER_ADMIN", "ADMIN"], { error: "Choose a role." }),
});

const publicSelect = {
  id: true, name: true, email: true, phone: true, designation: true, role: true, isActive: true,
  lastLoginAt: true, createdAt: true, updatedAt: true, lockedUntil: true,
} satisfies Prisma.UserSelect;

export async function listUsers(params: { q?: string; role?: string; status?: string; skip: number; take: number }) {
  await requirePermission("users", "view");
  // The automation account is never listed or editable here.
  const where: Prisma.UserWhereInput = { isSystem: false };
  if (params.q) where.OR = [{ name: { contains: params.q, mode: "insensitive" } }, { email: { contains: params.q, mode: "insensitive" } }];
  if (params.role === "SUPER_ADMIN" || params.role === "ADMIN") where.role = params.role;
  if (params.status === "active") where.isActive = true;
  if (params.status === "inactive") where.isActive = false;
  const [rows, total] = await Promise.all([
    prisma.user.findMany({ where, select: publicSelect, orderBy: [{ isActive: "desc" }, { name: "asc" }], skip: params.skip, take: params.take }),
    prisma.user.count({ where }),
  ]);
  return { rows, total };
}

export async function getUser(id: string) {
  await requirePermission("users", "view");
  const u = await prisma.user.findFirst({ where: { id, isSystem: false }, select: { ...publicSelect, createdBy: { select: { name: true } } } });
  if (!u) throw new NotFoundError("User");
  return u;
}

/** Active users for owner / manager dropdowns (any module that can be edited). */
export async function userOptions() {
  return prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
}

export async function createUser(raw: z.infer<typeof userSchema> & { password: string }) {
  const input = { ...raw, email: raw.email.trim().toLowerCase() };
  const actor = await requirePermission("users", "create");
  const problem = passwordProblem(input.password);
  if (problem) throw new AppError(problem, 400, { password: problem });
  const exists = await prisma.user.findUnique({ where: { email: input.email } });
  if (exists) throw new AppError("A user with this email already exists.", 400, { email: "Email already in use." });
  const passwordHash = await hashPassword(input.password);
  return prisma.$transaction(async (tx) => {
    const { password: _pw, ...data } = input;
    const u = await tx.user.create({ data: { ...data, passwordHash, createdById: actor.id }, select: publicSelect });
    await audit(tx, actor, { action: "CREATE", entity: "User", entityId: u.id, summary: `Created ${u.role === "SUPER_ADMIN" ? "Super Admin" : "Admin"} ${u.email}`, after: u });
    return u;
  });
}

async function assertNotLastSuperAdmin(tx: Prisma.TransactionClient, userId: string) {
  const others = await tx.user.count({ where: { role: "SUPER_ADMIN", isActive: true, id: { not: userId } } });
  if (others === 0) throw new AppError("This is the last active Super Admin. Create or activate another Super Admin first.");
}

export async function updateUser(id: string, raw: z.infer<typeof userSchema>) {
  const input = { ...raw, email: raw.email.trim().toLowerCase() };
  const actor = await requirePermission("users", "edit");
  return prisma.$transaction(async (tx) => {
    const before = await tx.user.findFirst({ where: { id, isSystem: false }, select: publicSelect });
    if (!before) throw new NotFoundError("User");
    if (id === actor.id && input.role !== before.role) throw new AppError("You cannot change your own role.");
    if (before.role === "SUPER_ADMIN" && input.role !== "SUPER_ADMIN") await assertNotLastSuperAdmin(tx, id);
    const u = await tx.user.update({ where: { id }, data: input, select: publicSelect });
    const d = diff(before as unknown as Record<string, unknown>, input);
    if (d.changed.length) {
      await audit(tx, actor, { action: "UPDATE", entity: "User", entityId: id, summary: `Updated ${u.email}: ${d.changed.join(", ")}`, before: d.before, after: d.after });
      if (d.changed.includes("role")) await tx.session.deleteMany({ where: { userId: id } }); // force re-login with new rights
    }
    return u;
  });
}

export async function setUserActive(id: string, active: boolean) {
  const actor = await requirePermission("users", "edit");
  if (id === actor.id && !active) throw new AppError("You cannot deactivate your own account.");
  return prisma.$transaction(async (tx) => {
    const before = await tx.user.findFirst({ where: { id, isSystem: false }, select: publicSelect });
    if (!before) throw new NotFoundError("User");
    if (!active && before.role === "SUPER_ADMIN") await assertNotLastSuperAdmin(tx, id);
    await tx.user.update({ where: { id }, data: { isActive: active, ...(active ? { failedLoginCount: 0, lockedUntil: null } : {}) } });
    if (!active) await tx.session.deleteMany({ where: { userId: id } });
    await audit(tx, actor, { action: active ? "ACTIVATE" : "DEACTIVATE", entity: "User", entityId: id, summary: `${active ? "Activated" : "Deactivated"} ${before.email}` });
  });
}

export async function changeOwnPassword(actor: SessionUser, current: string, next: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
  const { verifyPassword } = await import("../auth");
  if (!(await verifyPassword(current, u.passwordHash))) throw new AppError("Current password is incorrect.", 400, { current: "Incorrect password." });
  const problem = passwordProblem(next);
  if (problem) throw new AppError(problem, 400, { password: problem });
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: actor.id }, data: { passwordHash: await hashPassword(next), passwordChangedAt: new Date() } });
    await audit(tx, actor, { action: "PASSWORD_CHANGE", entity: "User", entityId: actor.id, summary: `${actor.email} changed own password` });
  });
}

export const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: "ADMIN", label: "Admin" },
  { value: "SUPER_ADMIN", label: "Super Admin" },
];
