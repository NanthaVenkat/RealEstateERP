import Link from "next/link";
import { Inbox } from "lucide-react";
import { myNotificationSummary } from "@/lib/services/notifications";
import { fmtDateTime } from "@/lib/format";

/** Header alerts from automation rules: unread count and the latest few. */
export async function NotificationBell() {
  const { unread, latest } = await myNotificationSummary(6);
  return (
    <details className="relative">
      <summary className="relative flex cursor-pointer list-none items-center rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-navy-800 [&::-webkit-details-marker]:hidden" aria-label={`Notifications: ${unread} unread`}>
        <Inbox className="h-4 w-4" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-navy-700 px-1 text-center text-[10px] font-semibold leading-[18px] text-white">{unread > 99 ? "99+" : unread}</span>}
      </summary>
      <div className="absolute right-0 z-30 mt-2 w-80 rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-lg">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Notifications</p>
        {latest.length ? (
          <ul className="space-y-1">
            {latest.map((n) => (
              <li key={n.id}>
                <a href={`/notifications/open/${n.id}`} className="block rounded px-1 py-1 hover:bg-slate-50">
                  <p className={`truncate text-sm ${n.readAt ? "text-slate-600" : "font-medium text-navy-900"}`}>{n.title}</p>
                  <p className="text-[11px] text-slate-500">{fmtDateTime(n.createdAt)}</p>
                </a>
              </li>
            ))}
          </ul>
        ) : <p className="text-xs text-slate-500">No notifications.</p>}
        <Link href="/notifications" className="mt-2 block border-t border-slate-100 pt-2 text-xs text-navy-700 hover:underline">{unread ? `See all (${unread} unread)` : "See all"}</Link>
      </div>
    </details>
  );
}
