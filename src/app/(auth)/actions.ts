"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { authenticate, createSession, destroySession, getCurrentUser, hashPassword, passwordProblem, sha256, clientIp } from "@/lib/auth";
import type { ActionState } from "@/lib/errors";
import { issueResetLink } from "@/lib/password-reset";

const loginSchema = z.object({ email: z.string().trim().email("Enter a valid email."), password: z.string().min(1, "Enter your password.") });

export async function loginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({ email: fd.get("email"), password: fd.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const res = await authenticate(parsed.data.email, parsed.data.password);
  if ("error" in res) return { error: res.error };
  await createSession(res.user.id);
  await prisma.auditLog.create({
    data: { actorId: res.user.id, action: "LOGIN", entity: "Auth", entityId: res.user.id, summary: `${res.user.email} signed in`, ip: await clientIp() },
  });
  const next = String(fd.get("next") ?? "");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function logoutAction() {
  const u = await getCurrentUser();
  await destroySession();
  if (u) await prisma.auditLog.create({ data: { actorId: u.id, action: "LOGOUT", entity: "Auth", entityId: u.id, summary: `${u.email} signed out` } });
  redirect("/login");
}

/** Always returns the same message so the form cannot be used to discover accounts. */
export async function forgotPasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const generic = { ok: true, message: "If that email belongs to an active account, a reset link has been sent. It expires in 30 minutes." };
  if (!z.string().email().safeParse(email).success) return { error: "Enter a valid email." };
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) return generic;
  const link = await issueResetLink(user.id);
  // Email delivery is pluggable (docs/OPERATIONS.md). Until SMTP is configured, the link goes to the server log only.
  console.info(`[password-reset] ${email}: ${link}`);
  await prisma.auditLog.create({ data: { actorId: user.id, action: "PASSWORD_RESET_REQUESTED", entity: "Auth", entityId: user.id, summary: `Reset requested for ${email}`, ip: await clientIp() } });
  return generic;
}


export async function resetPasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const token = String(fd.get("token") ?? "");
  const pw = String(fd.get("password") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  const problem = passwordProblem(pw);
  if (problem) return { fieldErrors: { password: problem }, error: problem };
  if (pw !== confirm) return { fieldErrors: { confirm: "Passwords do not match." }, error: "Passwords do not match." };
  const rec = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!rec || rec.usedAt || rec.expiresAt < new Date()) return { error: "This reset link is invalid or has expired. Request a new one." };
  await prisma.$transaction([
    prisma.user.update({ where: { id: rec.userId }, data: { passwordHash: await hashPassword(pw), passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null } }),
    prisma.passwordResetToken.update({ where: { id: rec.id }, data: { usedAt: new Date() } }),
    prisma.session.deleteMany({ where: { userId: rec.userId } }),
    prisma.auditLog.create({ data: { actorId: rec.userId, action: "PASSWORD_RESET", entity: "Auth", entityId: rec.userId, summary: "Password reset via link" } }),
  ]);
  return { ok: true, message: "Password updated. You can now sign in." };
}
