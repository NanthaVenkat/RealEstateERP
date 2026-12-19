import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowUp, Download, FileText } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getReport, runReport, type FilterKey } from "@/lib/reports/registry";
import { cellText, parseFilters } from "@/lib/reports/format";
import { developerOptions } from "@/lib/services/developers";
import { projectCities, projectOptions } from "@/lib/services/projects";
import { campaignOptions } from "@/lib/services/campaigns";
import { userOptions } from "@/lib/services/users";
import { listCategories } from "@/lib/services/expenses";
import { PRESETS } from "@/lib/date-range";
import { LEAD_SOURCES, SOURCE_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { FilterSelect } from "@/components/filter-bar";
import { Pagination } from "@/components/pagination";
import { EmptyState } from "@/components/empty-state";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/cn";

type SP = Record<string, string | undefined>;
const PAGE = 25;
const sel = "h-9 rounded-md border border-slate-300 bg-white px-2 pr-8 text-sm";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return { title: getReport(key)?.title ?? "Report" };
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<SP> }) {
  const user = await requirePage("reports");
  const { key } = await params;
  const def = getReport(key);
  if (!def) notFound();
  const sp = await searchParams;
  const f = parseFilters(sp);
  const has = (k: FilterKey) => def.filters.includes(k);
  const [r, developers, projects, cities, campaigns, users, cats] = await Promise.all([
    runReport(def, f, sp.sort, sp.dir),
    has("developer") ? developerOptions() : [],
    has("project") ? projectOptions() : [],
    has("city") ? projectCities() : [],
    has("campaign") ? campaignOptions() : [],
    has("owner") ? userOptions() : [],
    has("category") ? listCategories() : [],
  ]);
  const page = Math.max(1, Number(sp.page) || 1);
  const rows = r.rows.slice((page - 1) * PAGE, page * PAGE);
  const keep = (o: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...o })) if (v) q.set(k, v);
    return q.toString();
  };
  const exportQ = (format: string) => keep({ page: undefined, format });
  const canExport = can(user.role, "reports", "export");
  const filtered = Object.keys(f).length > 0;
  return (
    <>
      <PageHeader title={def.title} crumbs={[["Reports & Analytics", "/reports"], [def.title]]} description={def.description}
        actions={canExport && (
          <>
            <a href={`/api/reports/${def.key}?${exportQ("xlsx")}`} className={buttonClass("secondary")}><Download className="h-4 w-4" />Excel</a>
            <a href={`/api/reports/${def.key}?${exportQ("pdf")}`} className={buttonClass("secondary")}><FileText className="h-4 w-4" />PDF</a>
          </>
        )} />
      <form method="get" action={`/reports/${def.key}`} className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-card">
        {sp.sort && <input type="hidden" name="sort" value={sp.sort} />}
        {sp.dir && <input type="hidden" name="dir" value={sp.dir} />}
        {has("range") && (
          <>
            <select name="range" defaultValue={f.range ?? def.defaultRange} className={sel} aria-label="Date range">{PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <input type="date" name="from" defaultValue={f.from} aria-label="From (custom range)" className={sel} />
            <input type="date" name="to" defaultValue={f.to} aria-label="To (custom range)" className={sel} />
          </>
        )}
        {has("months") && (
          <>
            <label className="flex items-center gap-1 text-xs text-slate-600">From<input type="month" name="fromMonth" defaultValue={f.fromMonth} className={sel} /></label>
            <label className="flex items-center gap-1 text-xs text-slate-600">To<input type="month" name="toMonth" defaultValue={f.toMonth} className={sel} /></label>
          </>
        )}
        {has("developer") && <FilterSelect name="developer" value={f.developer} all="All developers" options={developers.map((d) => ({ value: d.id, label: d.companyName }))} />}
        {has("project") && <FilterSelect name="project" value={f.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />}
        {has("city") && <FilterSelect name="city" value={f.city} all="All cities" options={cities.map((c) => ({ value: c, label: c }))} />}
        {has("campaign") && <FilterSelect name="campaign" value={f.campaign} all="All campaigns" options={campaigns.map((c) => ({ value: c.id, label: c.name }))} />}
        {has("owner") && <FilterSelect name="owner" value={f.owner} all="All employees" options={users.map((u) => ({ value: u.id, label: u.name }))} />}
        {has("source") && <FilterSelect name="source" value={f.source} all="All sources" options={LEAD_SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} />}
        {has("ptype") && <FilterSelect name="ptype" value={f.ptype} all="All unit types" options={[{ value: "APARTMENT", label: "Apartments" }, { value: "VILLA", label: "Villas" }, { value: "PLOT", label: "Plots" }]} />}
        {has("category") && <FilterSelect name="category" value={f.category} all="All categories" options={cats.map((c) => ({ value: c.id, label: c.name }))} />}
        {has("bookingStatus") && (
          <select name="status" defaultValue={f.status ?? "active"} className={sel} aria-label="Booking status">
            <option value="active">Sales (confirmed + registered)</option><option value="INITIATED">Awaiting confirmation</option><option value="CONFIRMED">Confirmed</option>
            <option value="REGISTERED">Registered</option><option value="CANCELLED">Cancelled</option><option value="all">All bookings</option>
          </select>
        )}
        <button className="h-9 rounded-md bg-navy-800 px-4 text-sm font-medium text-white hover:bg-navy-900">Apply</button>
        {filtered && <Link href={`/reports/${def.key}`} className="inline-flex h-9 items-center rounded-md px-3 text-sm text-slate-600 hover:bg-slate-100">Reset</Link>}
        {r.period && <span className="ml-auto text-xs text-slate-500">Period: <span className="font-medium text-navy-800">{r.period}</span></span>}
      </form>
      {r.rows.length === 0 ? <EmptyState title="No data for these filters" description="Widen the period or clear a filter." /> : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-card">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500">
              <tr>
                {def.columns.map((c) => {
                  const active = r.sort === c.key;
                  const next = active && r.dir === "desc" ? "asc" : active ? "desc" : c.kind === "text" ? "asc" : "desc";
                  return (
                    <th key={c.key} className={cn("whitespace-nowrap px-4 py-2.5", c.kind === "text" ? "text-left" : "text-right")} aria-sort={active ? (r.dir === "asc" ? "ascending" : "descending") : undefined}>
                      <Link href={`/reports/${def.key}?${keep({ sort: c.key, dir: next, page: undefined })}`} className={cn("inline-flex items-center gap-1 hover:text-navy-800", active && "text-navy-900")}>
                        {c.label}{active && (r.dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                      </Link>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, i) => (
                <tr key={String(row.id ?? row.projectId ?? row.month ?? row.order ?? row.source ?? i)} className="hover:bg-slate-50/70">
                  {def.columns.map((c, j) => {
                    const text = cellText(c, row[c.key]);
                    const href = c.href?.(row);
                    const neg = c.kind === "money" && typeof row[c.key] === "number" && (row[c.key] as number) < 0;
                    return (
                      <td key={c.key} className={cn("px-4 py-2.5 align-top", c.kind === "text" ? "text-left" : "text-right tabular-nums", j === 0 && "font-medium", neg && "text-red-700")}>
                        {href && row[c.key] != null ? <Link href={href} className="text-navy-700 hover:underline">{text}</Link> : text}
                        {c.sub && row[c.sub] && <p className="text-xs font-normal text-slate-500">{String(row[c.sub])}</p>}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {r.totals && (
                <tr className="bg-slate-50 font-medium">
                  {def.columns.map((c, j) => (
                    <td key={c.key} className={cn("px-4 py-2.5", c.kind === "text" ? "text-left" : "text-right tabular-nums")}>{j === 0 ? "Total" : r.totals![c.key] != null ? cellText(c, r.totals![c.key]) : ""}</td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {r.note && <p className="mt-2 text-xs text-slate-500">{r.note}</p>}
      <Pagination base={`/reports/${def.key}`} sp={sp} total={r.rows.length} page={page} />
    </>
  );
}
