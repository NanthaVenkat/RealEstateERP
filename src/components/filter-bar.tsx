import { Search } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

/** GET-form toolbar: search box + selects; state lives in the URL. */
export function FilterBar({ base, q, placeholder = "Search…", children, hasFilters }: { base: string; q?: string; placeholder?: string; children?: ReactNode; hasFilters?: boolean }) {
  return (
    <form method="get" action={base} className="mb-4 flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-card md:flex-row md:flex-wrap md:items-center">
      <div className="relative flex-1 md:min-w-[240px]">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
        <input name="q" defaultValue={q} placeholder={placeholder} className="h-9 w-full rounded-md border border-slate-300 pl-8 pr-3 text-sm focus:border-navy-500 focus:outline-none focus:ring-2 focus:ring-navy-100" />
      </div>
      {children}
      <div className="flex gap-2">
        <button className="h-9 rounded-md bg-navy-800 px-4 text-sm font-medium text-white hover:bg-navy-900">Apply</button>
        {hasFilters && <Link href={base} className="inline-flex h-9 items-center rounded-md px-3 text-sm text-slate-600 hover:bg-slate-100">Clear</Link>}
      </div>
    </form>
  );
}

export function FilterSelect({ name, value, options, all }: { name: string; value?: string; options: { value: string; label: string }[]; all: string }) {
  return (
    <select name={name} defaultValue={value ?? ""} aria-label={all} className="h-9 rounded-md border border-slate-300 bg-white px-2 pr-8 text-sm focus:border-navy-500 focus:outline-none md:w-auto">
      <option value="">{all}</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** Date-preset select for list filters. Keeps a custom range (from drill-down links) selectable and submitted. */
export function RangeSelect({ sp, prefix, all }: { sp: Record<string, string | undefined>; prefix: string; all: string }) {
  const custom = sp.range === "custom" && (sp.from || sp.to);
  const presets: [string, string][] = [["today", "Today"], ["yesterday", "Yesterday"], ["last7", "Last 7 days"], ["last30", "Last 30 days"], ["thisMonth", "This month"], ["lastMonth", "Last month"]];
  return (
    <>
      <FilterSelect name="range" value={sp.range} all={all}
        options={[...presets.map(([value, label]) => ({ value, label: `${prefix}: ${label.toLowerCase()}` })), ...(custom ? [{ value: "custom", label: `${prefix}: ${sp.from ?? "…"} to ${sp.to ?? "…"}` }] : [])]} />
      {custom && <><input type="hidden" name="from" value={sp.from ?? ""} /><input type="hidden" name="to" value={sp.to ?? ""} /></>}
    </>
  );
}
