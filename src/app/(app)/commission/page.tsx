import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { COMMISSION_TYPES, listRules, projectsWithoutActiveRule, RULE_STATUSES, TRIGGERS } from "@/lib/services/commission";
import { commissionValue } from "@/lib/services/commission-format";
import { projectOptions } from "@/lib/services/projects";
import { developerOptions } from "@/lib/services/developers";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDate, humanize } from "@/lib/format";
import { CommissionSubnav } from "./subnav";

export const metadata = { title: "Commission" };
type SP = Record<string, string | undefined>;

export default async function CommissionPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("commission");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [{ rows, total }, missing, projects, developers] = await Promise.all([listRules({ ...sp, skip, take }), projectsWithoutActiveRule(), projectOptions(), developerOptions()]);
  const filtered = Object.entries(sp).some(([k, v]) => k !== "page" && v);
  return (
    <>
      <PageHeader title="Commission" description="Project-wise commission rules with full version history. A booking uses the rule in force on its booking date; revisions never change past bookings."
        actions={<>
          {can(user.role, "commission", "export") && <ExportLink report="commission" sp={sp} />}
          {can(user.role, "commission", "create") && <LinkButton href="/commission/new" variant="accent"><Plus className="h-4 w-4" />New rule</LinkButton>}
        </>} />
      <CommissionSubnav active="/commission" />
      {missing.length > 0 && (
        <div className="mb-4"><Alert kind="warning">{missing.length} active project(s) have no commission rule in force today: {missing.slice(0, 6).map((p, i) => <span key={p.id}>{i > 0 && ", "}<Link className="font-medium underline" href={`/commission/new?project=${p.id}`}>{p.name}</Link></span>)}{missing.length > 6 && "…"}</Alert></div>
      )}
      <FilterBar base="/commission" placeholder="" hasFilters={filtered}>
        <FilterSelect name="developer" value={sp.developer} all="All developers" options={developers.map((d) => ({ value: d.id, label: d.companyName }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <FilterSelect name="status" value={sp.status} all="All statuses" options={RULE_STATUSES.map((s) => ({ value: s, label: humanize(s) }))} />
        <FilterSelect name="type" value={sp.type} all="All types" options={COMMISSION_TYPES.map((s) => ({ value: s, label: humanize(s) }))} />
        <FilterSelect name="trigger" value={sp.trigger} all="All triggers" options={TRIGGERS.map((s) => ({ value: s, label: humanize(s) }))} />
      </FilterBar>
      {rows.length === 0 ? <EmptyState title={filtered ? "No rules match these filters" : "No commission rules yet"} /> : (
        <Table>
          <THead><tr><Th>Rule</Th><Th>Project</Th><Th>Unit type</Th><Th>Commission</Th><Th>Trigger</Th><Th>Effective</Th><Th>Status</Th></tr></THead>
          <TBody>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td><Link href={`/commission/${r.id}`} className="font-mono text-xs font-medium text-navy-800 hover:underline">{r.code}</Link><p className="text-xs text-slate-500">v{r.version}</p></Td>
                <Td><Link href={`/projects/${r.project.id}`} className="hover:underline">{r.project.name}</Link><p className="text-xs text-slate-500">{r.project.developer.companyName}</p></Td>
                <Td>{r.applicablePropertyType ? humanize(r.applicablePropertyType) : "All units"}</Td>
                <Td className="font-medium">{commissionValue(r)}</Td>
                <Td>{humanize(r.trigger)}</Td>
                <Td className="whitespace-nowrap text-xs">{fmtDate(r.effectiveFrom, true)} → {r.effectiveTo ? fmtDate(r.effectiveTo, true) : "open"}</Td>
                <Td><StatusBadge value={r.status} /></Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination base="/commission" sp={sp} total={total} page={page} />
    </>
  );
}
