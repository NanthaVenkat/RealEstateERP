import { requireUser } from "@/lib/auth";
import { listMyNotifications } from "@/lib/services/notifications";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Pagination, pageParams } from "@/components/pagination";
import { EmptyState } from "@/components/empty-state";
import { ViewTabs } from "../follow-ups/subnav";
import { fmtDateTime } from "@/lib/format";
import { MarkRead } from "./mark-read";

export const metadata = { title: "Notifications" };
type SP = Record<string, string | undefined>;

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireUser();
  const sp = await searchParams;
  const view = sp.view === "all" ? "all" : "unread";
  const { page, skip, take } = pageParams(sp);
  const n = await listMyNotifications(view, skip, take);
  return (
    <>
      <PageHeader title="Notifications" description="Alerts raised for you by the automation rules (Settings → Automation). Each item is raised once." actions={n.unread > 0 ? <MarkRead label="Mark all read" /> : undefined} />
      <ViewTabs base="/notifications" sp={sp} views={[["unread", "Unread"], ["all", "All"]] as const} active={view} counts={{ unread: n.unread, all: view === "all" ? n.total : n.unread }} />
      <Card bodyClass="p-0">
        {n.rows.length === 0 ? <div className="p-4"><EmptyState title={view === "unread" ? "You're all caught up" : "No notifications yet"} /></div> : (
          <ul className="divide-y divide-slate-100">
            {n.rows.map((x) => (
              <li key={x.id} className={`flex items-start justify-between gap-4 px-4 py-3 ${x.readAt ? "" : "bg-navy-50/40"}`}>
                <a href={`/notifications/open/${x.id}`} className="min-w-0 flex-1 hover:underline">
                  <p className={`text-sm ${x.readAt ? "text-slate-700" : "font-medium text-navy-950"}`}>{x.title}</p>
                  {x.body && <p className="mt-0.5 text-xs text-slate-600">{x.body}</p>}
                  <p className="mt-1 text-[11px] text-slate-400">{fmtDateTime(x.createdAt)}</p>
                </a>
                {!x.readAt && <MarkRead id={x.id} />}
              </li>
            ))}
          </ul>
        )}
        <div className="p-4"><Pagination base="/notifications" sp={sp} total={n.total} page={page} /></div>
      </Card>
    </>
  );
}
