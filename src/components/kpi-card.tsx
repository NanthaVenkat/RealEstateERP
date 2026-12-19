import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function KpiCard({ label, value, href, sub, icon, tone = "navy" }: { label: string; value: ReactNode; href?: string; sub?: ReactNode; icon?: ReactNode; tone?: "navy" | "accent" | "green" | "amber" | "purple" | "slate" }) {
  const toneCls = {
    navy: "bg-navy-50 text-navy-700", accent: "bg-accent-50 text-accent-600", green: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600", purple: "bg-violet-50 text-violet-600", slate: "bg-slate-100 text-slate-600",
  }[tone];
  const body = (
    <div className={cn("group relative flex h-full flex-col rounded-lg border border-slate-200 bg-white p-4 shadow-card transition", href && "hover:border-navy-300 hover:shadow-md")}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        {icon && <span className={cn("rounded-md p-1.5", toneCls)}>{icon}</span>}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-navy-950 tabular-nums">{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
      {href && <ArrowUpRight className="absolute bottom-3 right-3 h-3.5 w-3.5 text-slate-300 group-hover:text-accent-500" />}
    </div>
  );
  return href ? <Link href={href} className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-400 rounded-lg">{body}</Link> : body;
}
