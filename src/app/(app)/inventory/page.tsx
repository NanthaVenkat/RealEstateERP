import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { listUnits, PROPERTY_TYPES, UNIT_STATUSES } from "@/lib/services/inventory";
import { projectCities, projectOptions } from "@/lib/services/projects";
import { developerOptions } from "@/lib/services/developers";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { cn } from "@/lib/cn";
import { fmtDate, fmtINR, humanize } from "@/lib/format";
import { UnitsTable } from "./units-table";

export const metadata = { title: "Inventory" };
type SP = Record<string, string | undefined>;

export default async function InventoryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("inventory");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [{ rows, total, summary }, projects, developers, cities] = await Promise.all([listUnits({ ...sp, skip, take }), projectOptions(), developerOptions(), projectCities()]);
  const filtered = Object.entries(sp).some(([k, v]) => k !== "page" && v);
  const base = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "status" && k !== "page") as [string, string][]);
  const statusHref = (s?: string) => { const q = new URLSearchParams(base); if (s) q.set("status", s); const x = q.toString(); return x ? `/inventory?${x}` : "/inventory"; };
  const totalAll = Object.values(summary).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHeader title="Inventory" description="Unit-level register. Project summaries are calculated from these records."
        actions={<>
          {can(user.role, "inventory", "export") && <ExportLink report="inventory" sp={sp} />}
          {can(user.role, "inventory", "create") && <LinkButton href={`/inventory/new${sp.project ? `?project=${sp.project}` : ""}`} variant="accent"><Plus className="h-4 w-4" />Add units</LinkButton>}
        </>} />
      <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
        {[[undefined, "All", totalAll] as const, ...UNIT_STATUSES.map((s) => [s, humanize(s), summary[s]] as const)].map(([s, label, n]) => (
          <Link key={label} href={statusHref(s)} className={cn("rounded-lg border bg-white px-3 py-2 shadow-card", (sp.status ?? undefined) === s ? "border-accent-400 ring-1 ring-accent-300" : "border-slate-200 hover:border-navy-300")}>
            <p className="text-lg font-semibold tabular-nums text-navy-950">{n}</p><p className="text-[11px] text-slate-500">{label}</p>
          </Link>
        ))}
      </div>
      <FilterBar base="/inventory" q={sp.q} placeholder="Search unit number, tower or project" hasFilters={filtered}>
        <FilterSelect name="developer" value={sp.developer} all="All developers" options={developers.map((d) => ({ value: d.id, label: d.companyName }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <FilterSelect name="city" value={sp.city} all="All cities" options={cities.map((c) => ({ value: c, label: c }))} />
        <FilterSelect name="type" value={sp.type} all="All types" options={PROPERTY_TYPES.map((t) => ({ value: t, label: humanize(t) }))} />
        <FilterSelect name="bhk" value={sp.bhk} all="Any BHK" options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} BHK` }))} />
        {sp.status && <input type="hidden" name="status" value={sp.status} />}
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title={filtered ? "No units match these filters" : "No inventory yet"} description={filtered ? undefined : "Add units to a project to start tracking availability."} />
      ) : (
        <UnitsTable canEdit={can(user.role, "inventory", "edit")} rows={rows.map((u) => ({
          id: u.id, unitNumber: u.unitNumber, projectId: u.project.id, projectName: u.project.name, propertyType: u.propertyType, tower: u.tower, floor: u.floor, bhk: u.bhk,
          size: u.propertyType === "PLOT" ? (u.plotArea ? `${Number(u.plotArea)} sq.ft${u.dimensions ? ` (${u.dimensions})` : ""}` : u.dimensions ?? "—") : u.builtUpArea ? `${Number(u.builtUpArea)} sq.ft BUA` : u.carpetArea ? `${Number(u.carpetArea)} sq.ft carpet` : "—",
          facing: u.facing, price: fmtINR(u.price), status: u.status, updated: fmtDate(u.statusUpdatedAt),
        }))} />
      )}
      <Pagination base="/inventory" sp={sp} total={total} page={page} />
    </>
  );
}
