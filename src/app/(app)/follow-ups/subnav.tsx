import Link from "next/link";
import { cn } from "@/lib/cn";

const TABS = [["Worklist", "/follow-ups"], ["Employee report", "/follow-ups/report"], ["Communication log", "/follow-ups/communications"], ["WhatsApp templates", "/follow-ups/templates"]] as const;

export function FollowUpsSubnav({ active }: { active: (typeof TABS)[number][1] }) {
  return (
    <nav className="-mt-2 mb-5 flex gap-1 overflow-x-auto border-b border-slate-200" aria-label="Follow-up sections">
      {TABS.map(([label, href]) => (
        <Link key={href} href={href} aria-current={active === href ? "page" : undefined}
          className={cn("whitespace-nowrap border-b-2 px-3 py-2 text-sm", active === href ? "border-accent-500 font-medium text-navy-900" : "border-transparent text-slate-500 hover:text-navy-700")}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Tab strip that keeps the other query filters. */
export function ViewTabs({ base, sp, views, counts, active, tone }: {
  base: string; sp: Record<string, string | undefined>; views: readonly (readonly [string, string])[]; counts: Record<string, number>; active: string; tone?: Record<string, string>;
}) {
  const href = (v: string) => {
    const q = new URLSearchParams();
    for (const [k, val] of Object.entries(sp)) if (val && k !== "view" && k !== "page") q.set(k, val);
    q.set("view", v);
    return `${base}?${q}`;
  };
  return (
    <div className="mb-4 flex flex-wrap gap-2" role="tablist">
      {views.map(([v, label]) => (
        <Link key={v} href={href(v)} role="tab" aria-selected={active === v}
          className={cn("inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm", active === v ? "border-navy-800 bg-navy-800 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50")}>
          {label}
          <span className={cn("rounded-full px-1.5 text-xs", active === v ? "bg-white/20" : tone?.[v] ?? "bg-slate-100 text-slate-600")}>{counts[v] ?? 0}</span>
        </Link>
      ))}
    </div>
  );
}
