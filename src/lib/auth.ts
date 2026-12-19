import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { prisma } from "./db";
import { can, type Action, type Module } from "./rbac";
import { ForbiddenError } from "./errors";

export const SESSION_COOKIE = "bbit_session";
const SESSION_ABSOLUTE_MS = 7 * 24 * 3600_000;
const SESSION_IDLE_MS = 12 * 3600_000;
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;

export type SessionUser = { id: string; name: string; email: string; role: Role };

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

let _dummy: Promise<string> | null = null;
const dummyHash = () => (_dummy ??= bcrypt.hash("timing-equaliser", 12));

export const hashPassword =(pw: string) => bcrypt.hash(pw, 12);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return "Password must be at least 10 characters.";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "Password must contain letters and numbers.";
  return null;
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

/** Validate credentials with lockout. Returns user or an error message. */
export async function authenticate(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
  const ip = await clientIp();
  const fail = async (reason: string, userId?: string) => {
    await prisma.auditLog.create({
      data: { action: "LOGIN_FAILED", entity: "Auth", entityId: userId, actorId: userId, summary: `Failed login for ${email}: ${reason}`, ip },
    });
    return { error: "Invalid email or password." as string };
  };
  if (!user) {
    await bcrypt.compare(password, await dummyHash()); // equalise timing for unknown emails
    return fail("unknown email");
  }
  if (!user.isActive) return fail("account deactivated", user.id);
  if (user.lockedUntil && user.lockedUntil > new Date())
    return { error: "Account temporarily locked after repeated failed attempts. Try again in 15 minutes." };

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    const count = user.failedLoginCount + 1;
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: count >= MAX_FAILED ? 0 : count, lockedUntil: count >= MAX_FAILED ? new Date(Date.now() + LOCK_MS) : null },
    });
    return fail(count >= MAX_FAILED ? "wrong password, account locked" : "wrong password", user.id);
  }
  await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
  return { user };
}

export async function createSession(userId: string) {
  const token = newToken();
  const h = await headers();
  await prisma.session.create({
    data: {
      id: sha256(token),
      userId,
      expiresAt: new Date(Date.now() + SESSION_ABSOLUTE_MS),
      ip: await clientIp(),
      userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
    },
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_ABSOLUTE_MS / 1000,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { id: sha256(token) } });
  jar.delete(SESSION_COOKIE);
}

/** Current user for this request (memoised). Null if not signed in or session invalid. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const id = sha256(token);
  const session = await prisma.session.findUnique({
    where: { id },
    include: { user: { select: { id: true, name: true, email: true, role: true, isActive: true, passwordChangedAt: true } } },
  });
  if (!session) return null;
  const now = Date.now();
  if (
    session.expiresAt.getTime() < now ||
    now - session.lastSeenAt.getTime() > SESSION_IDLE_MS ||
    !session.user.isActive ||
    session.user.passwordChangedAt > session.createdAt
  ) {
    await prisma.session.deleteMany({ where: { id } });
    return null;
  }
  if (now - session.lastSeenAt.getTime() > 5 * 60_000) {
    await prisma.session.update({ where: { id }, data: { lastSeenAt: new Date() } });
  }
  const { id: uid, name, email, role } = session.user;
  return { id: uid, name, email, role };
});

/** For pages: redirect to login if not signed in. */
export async function requireUser(): Promise<SessionUser> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return u;
}

/** For pages: redirect to /forbidden when the role lacks the permission. */
export async function requirePage(module: Module, action: Action = "view"): Promise<SessionUser> {
  const u = await requireUser();
  if (!can(u.role, module, action)) redirect("/forbidden");
  return u;
}

/** For server actions / services: throw when not permitted (backend enforcement). */
export async function requirePermission(module: Module, action: Action): Promise<SessionUser> {
  const u = await getCurrentUser();
  if (!u) throw new ForbiddenError("Your session has expired. Please sign in again.");
  if (!can(u.role, module, action)) {
    await prisma.auditLog.create({
      data: { actorId: u.id, action: "ACCESS_DENIED", entity: "Auth", summary: `Denied ${action} on ${module}`, ip: await clientIp() },
    });
    throw new ForbiddenError();
  }
  return u;
}
