import "server-only";
import { prisma } from "./db";
import type { SessionUser } from "./auth";

export const SYSTEM_USER_ID = "system-automation";
let cached: SessionUser | null = null;

/**
 * The built-in automation account. It authors what integrations and automation rules do (leads captured from Meta,
 * assignments, follow-ups) so history shows "BBIT Automation" rather than a person. It is inactive and has an
 * unusable password, so it can never sign in (also enforced by a CHECK constraint), and it is hidden from user lists.
 */
export async function systemActor(): Promise<SessionUser> {
  if (cached) return cached;
  const u = await prisma.user.upsert({
    where: { id: SYSTEM_USER_ID },
    update: {},
    create: { id: SYSTEM_USER_ID, name: "BBIT Automation", email: "automation@system.invalid", passwordHash: "!disabled", role: "ADMIN", isActive: false, isSystem: true },
    select: { id: true, name: true, email: true, role: true },
  });
  cached = u;
  return u;
}
