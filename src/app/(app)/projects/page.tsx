import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { listProjects, projectCities, PROJECT_STATUSES, PROJECT_TYPES, VERIFICATION } from "@/lib/services/projects";
import { developerOptions } from "@/lib/services/developers";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDate, fmtINRCompact, humanize } from "@/lib/format";

export const metadata = { title: "Projects" };
type SP = Record<string, string | undefined>;

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("projects");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [{ rows, total }, cities, developers, settings] = await Promise.all([listProjects({ ...sp, skip, take }), projectCities(), developerOptions(), getSettings()]);
  const staleBefore = Date.now() - settings.verificationStaleDays * 86400_000;
  const filtered = Object.entries(sp).some(([k, v]) => k !== "page" && v);
  return (
    <>
      <PageHeader title="Projects" description="Registered projects across all developers."
        actions={<>
          {can(user.role, "projects", "export") && <ExportLink report="projects" sp={sp} />}
          {can(user.role, "projects", "create") && <LinkButton href="/projects/new" variant="accent"><Plus className="h-4 w-4" />Register project</LinkButton>}
        </>} />
      <FilterBar base="/projects" q={sp.q} placeholder="Search project, code, locality or developer" hasFilters={filtered}>
        <FilterSelect name="developer" value={sp.developer} all="All developers" options={developers.map((d) => ({ value: d.id, label: d.companyName }))} />
        <FilterSelect name="type" value={sp.type} all="All types" options={PROJECT_TYPES.map((t) => ({ value: t, label: humanize(t) }))} />
        <FilterSelect name="status" value={sp.status} all="All statuses" options={PROJECT_STATUSES.map((t) => ({ value: t, label: humanize(t) }))} />
        <FilterSelect name="city" value={sp.city} all="All cities" options={cities.map((c) => ({ value: c, label: c }))} />
        <FilterSelect name="verification" value={sp.verification} all="Any verification" options={VERIFICATION.map((t) => ({ value: t, label: humanize(t) }))} />
        <FilterSelect name="stale" value={sp.stale} all="Any freshness" options={[{ value: "1", label: `Not verified in ${settings.verificationStaleDays} days` }]} />
        <FilterSelect name="archived" value={sp.archived} all="Current" options={[{ value: "1", label: "Archived" }]} />
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title={filtered ? "No projects match these filters" : "No projects yet"}
          action={!filtered && can(user.role, "projects", "create") && <LinkButton href="/projects/new" variant="accent">Register project</LinkButton>} />
      ) : (
        <Table>
          <THead><tr><Th>Project</Th><Th>Developer</Th><Th>Type</Th><Th>Location</Th><Th>Price from</Th><Th className="text-right">Available / Units</Th><Th>Status</Th><Th>Verified</Th></tr></THead>
          <TBody>
            {rows.map((p) => {
              const stale = !p.lastVerifiedAt || p.lastVerifiedAt.getTime() < staleBefore;
              return (
                <Tr key={p.id}>
                  <Td><Link href={`/projects/${p.id}`} className="font-medium text-navy-800 hover:underline">{p.name}</Link><p className="font-mono text-xs text-slate-500">{p.code} · {p.projectCode}</p></Td>
                  <Td><Link href={`/developers/${p.developer.id}`} className="hover:underline">{p.developer.companyName}</Link></Td>
                  <Td>{humanize(p.projectType)}</Td>
                  <Td>{p.locality}<p className="text-xs text-slate-500">{p.city}</p></Td>
                  <Td className="tabular-nums">{fmtINRCompact(p.startingPrice ? Number(p.startingPrice) : null)}</Td>
                  <Td className="text-right tabular-nums"><Link href={`/inventory?project=${p.id}&status=AVAILABLE`} className="font-medium text-emerald-700 hover:underline">{p.inventory.AVAILABLE}</Link><span className="text-slate-400"> / {p.inventory.TOTAL}</span></Td>
                  <Td><StatusBadge value={p.status} /></Td>
                  <Td><StatusBadge value={p.verificationStatus} />{stale && <p className="mt-0.5 text-[11px] text-accent-700">{p.lastVerifiedAt ? `Last ${fmtDate(p.lastVerifiedAt)}` : "Never verified"}</p>}</Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination base="/projects" sp={sp} total={total} page={page} />
      {rows.some((r) => r.isArchived) && <Badge>Showing archived</Badge>}
    </>
  );
}
