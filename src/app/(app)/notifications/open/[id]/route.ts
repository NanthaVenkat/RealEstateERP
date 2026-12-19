import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

/** Open a notification: mark it read (only the signed-in user's own) and go to its page. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getCurrentUser();
  const { id } = await params;
  const base = new URL(req.url);
  if (!me) return NextResponse.redirect(new URL("/login", base));
  const n = await prisma.notification.findFirst({ where: { id, userId: me.id } });
  if (!n) return NextResponse.redirect(new URL("/notifications", base));
  if (!n.readAt) await prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
  // Only ever redirect within the app.
  const target = n.href && n.href.startsWith("/") && !n.href.startsWith("//") ? n.href : "/notifications";
  return NextResponse.redirect(new URL(target, base));
}
