import "server-only";
import { prisma, type Tx } from "../db";
import { requireUser } from "../auth";

export type NotificationInput = { kind: string; title: string; body?: string | null; href?: string | null; dedupeKey: string };

/** Notify users once per dedupe key (a repeat of the same key for the same user is ignored). Returns how many were new. */
export async function notify(db: Tx | typeof prisma, userIds: string[], n: NotificationInput) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return 0;
  const r = await db.notification.createMany({
    data: ids.map((userId) => ({ userId, kind: n.kind, title: n.title.slice(0, 300), body: n.body?.slice(0, 2000) ?? null, href: n.href ?? null, dedupeKey: n.dedupeKey })),
    skipDuplicates: true,
  });
  return r.count;
}

export async function myNotificationSummary(limit = 6) {
  const me = await requireUser();
  const [unread, latest] = await Promise.all([
    prisma.notification.count({ where: { userId: me.id, readAt: null } }),
    prisma.notification.findMany({ where: { userId: me.id }, orderBy: { createdAt: "desc" }, take: limit }),
  ]);
  return { unread, latest };
}

export async function listMyNotifications(view: string | undefined, skip: number, take: number) {
  const me = await requireUser();
  const where = { userId: me.id, ...(view === "unread" ? { readAt: null } : {}) };
  const [rows, total, unread] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, skip, take }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: me.id, readAt: null } }),
  ]);
  return { rows, total, unread };
}

/** Mark the signed-in user's notifications read: the given ids, or all of them. Other users' notifications are never touched. */
export async function markNotificationsRead(ids: string[] | "all") {
  const me = await requireUser();
  const r = await prisma.notification.updateMany({ where: { userId: me.id, readAt: null, ...(ids === "all" ? {} : { id: { in: ids } }) }, data: { readAt: new Date() } });
  return r.count;
}
