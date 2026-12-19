/**
 * Create the first Super Admin. Refuses if one already exists.
 *   BOOTSTRAP_EMAIL=you@company.com BOOTSTRAP_NAME="Your Name" npm run bootstrap
 * A strong random password is generated and printed once unless BOOTSTRAP_PASSWORD is set.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";

const prisma = new PrismaClient();
async function main() {
  const email = process.env.BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const name = process.env.BOOTSTRAP_NAME?.trim() || "Super Admin";
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) throw new Error("Set BOOTSTRAP_EMAIL to a valid email.");
  if (await prisma.user.count({ where: { role: "SUPER_ADMIN" } })) throw new Error("A Super Admin already exists. Use User Management instead.");
  const password = process.env.BOOTSTRAP_PASSWORD || `${randomBytes(9).toString("base64url")}7a`;
  if (password.length < 10) throw new Error("BOOTSTRAP_PASSWORD must be at least 10 characters.");
  const u = await prisma.user.create({ data: { email, name, role: "SUPER_ADMIN", passwordHash: await bcrypt.hash(password, 12) } });
  await prisma.auditLog.create({ data: { action: "CREATE", entity: "User", entityId: u.id, summary: `Bootstrapped first Super Admin ${email}` } });
  console.log(`Super Admin created: ${email}`);
  if (!process.env.BOOTSTRAP_PASSWORD) console.log(`Temporary password (shown once, change it in Settings): ${password}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); }).finally(() => prisma.$disconnect());
