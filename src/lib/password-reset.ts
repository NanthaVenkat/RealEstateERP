import "server-only";
import { prisma } from "./db";
import { newToken, sha256 } from "./auth";

/** Invalidate outstanding tokens and issue a single-use 30-minute reset link. Not a server action. */
export async function issueResetLink(userId: string) {
  const token = newToken();
  await prisma.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
  await prisma.passwordResetToken.create({ data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60_000) } });
  return `${process.env.APP_URL ?? "http://localhost:3000"}/reset-password?token=${token}`;
}
