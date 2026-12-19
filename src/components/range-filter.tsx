import Link from "next/link";
import type { ReactNode } from "react";
import { PRESETS } from "@/lib/date-range";

const sel = "h-9 rounded-md border border-slate-300 bg-white px-2 pr-8 text-sm focus:border-navy-500 focus:outline-none";

/** GET form with a date-range preset (custom from/to) plus optional extra selects. */
export function RangeFilter({ base, preset, from, to, label, children }: { base: string; preset: string; from?: string; to?: string; label: string; children?: ReactNode }) {
  return (
    <form method="get" action={base} className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-card">
      <select name="range" defaultValue={preset} className={sel} aria-label="Date range">{PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <input type="date" name="from" defaultValue={from} aria-label="From (custom range)" className={sel} />
      <input type="date" name="to" defaultValue={to} aria-label="To (custom range)" className={sel} />
      {children}
      <button className="h-9 rounded-md bg-navy-800 px-4 text-sm font-medium text-white hover:bg-navy-900">Apply</button>
      <Link href={base} className="inline-flex h-9 items-center rounded-md px-3 text-sm text-slate-600 hover:bg-slate-100">Reset</Link>
      <span className="ml-auto text-xs text-slate-500">Period: <span className="font-medium text-navy-800">{label}</span></span>
    </form>
  );
}
export const selectClass = sel;
