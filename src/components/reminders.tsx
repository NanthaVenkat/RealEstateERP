import Link from "next/link";
import { Bell } from "lucide-react";
import { myReminders } from "@/lib/services/followups";
import { fmtDateTime } from "@/lib/format";

/** Header reminder bell: the signed-in user's overdue and due-today follow-ups and today's visits. */
export async function Reminders() {
  const r = await myReminders();
  if (!r) return null;
  const urgent = r.overdue + r.dueToday + r.visitsToday;
  return (
    <details className="relative">
      <summary className="relative flex cursor-pointer list-none items-center rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-navy-800 [&::-webkit-details-marker]:hidden"
        aria-label={`Reminders: ${r.overdue} overdue, ${r.dueToday} due today, ${r.visitsToday} visits today`}>
        <Bell className="h-4 w-4" />
        {urgent > 0 && <span className={`absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full px-1 text-center text-[10px] font-semibold leading-[18px] text-white ${r.overdue ? "bg-red-600" : "bg-accent-500"}`}>{urgent > 99 ? "99+" : urgent}</span>}
      </summary>
      <div className="absolute right-0 z-30 mt-2 w-80 rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-lg">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">My reminders</p>
        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          <Link href="/follow-ups?view=overdue&assignee=me" className="rounded-md bg-red-50 px-2 py-1.5 hover:bg-red-100"><p className="text-lg font-semibold text-red-700">{r.overdue}</p><p className="text-[11px] text-red-800">Overdue</p></Link>
          <Link href="/follow-ups?view=today&assignee=me" className="rounded-md bg-amber-50 px-2 py-1.5 hover:bg-amber-100"><p className="text-lg font-semibold text-amber-700">{r.dueToday}</p><p className="text-[11px] text-amber-800">Due today</p></Link>
          <Link href="/site-visits?view=today&coordinator=me" className="rounded-md bg-violet-50 px-2 py-1.5 hover:bg-violet-100"><p className="text-lg font-semibold text-violet-700">{r.visitsToday}</p><p className="text-[11px] text-violet-800">Visits today</p></Link>
        </div>
        {r.next.length > 0 ? (
          <ul className="space-y-2 border-t border-slate-100 pt-2">
            {r.next.map((f) => (
              <li key={f.id}><Link href={`/leads/${f.lead.id}`} className="block rounded px-1 py-0.5 hover:bg-slate-50"><p className="truncate text-sm text-navy-900">{f.lead.customer.name} · {f.action}</p><p className="text-[11px] text-slate-500">{fmtDateTime(f.dueAt)} · {f.code}</p></Link></li>
            ))}
          </ul>
        ) : <p className="border-t border-slate-100 pt-2 text-xs text-slate-500">Nothing due for you today.</p>}
        {r.unassigned > 0 && <Link href="/follow-ups?view=unassigned" className="mt-2 block text-xs text-amber-800 hover:underline">{r.unassigned} follow-up(s) have no owner →</Link>}
      </div>
    </details>
  );
}
