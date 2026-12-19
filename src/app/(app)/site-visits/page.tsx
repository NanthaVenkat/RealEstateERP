import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { VISIT_VIEWS, listVisits } from "@/lib/services/site-visits";
import { projectOptions } from "@/lib/services/projects";
import { userOptions } from "@/lib/services/users";
import { PRESETS } from "@/lib/date-range";
import { INTEREST_LABEL, STATUS_LABEL, VISIT_STATUS_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { fmtDateTime } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { ViewTabs } from "../follow-ups/subnav";
import { VisitsSubnav } from "./subnav";

export const metadata = { title: "Site visits" };
type SP = Record<string, string | undefined>;

export default async function SiteVisitsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePage("siteVisits");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [{ rows, total, view, counts }, projects, users] = await Promise.all([listVisits({ ...sp, preset: sp.range, skip, take }), projectOptions(), userOptions()]);
  const filtered = ["q", "project", "coordinator", "range"].some((k) => sp[k]);
  return (
    <>
      <PageHeader title="Site visits" description="Scheduled, completed and cancelled visits with outcome and next step. Schedule new visits from a lead page." />
      <VisitsSubnav active="/site-visits" />
      <ViewTabs base="/site-visits" sp={sp} views={VISIT_VIEWS} counts={counts} active={view} tone={{ overdue: counts.overdue ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600" }} />
      <FilterBar base="/site-visits" q={sp.q} placeholder="Search visit ID, customer, mobile or lead ID" hasFilters={filtered}>
        <input type="hidden" name="view" value={view} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <FilterSelect name="coordinator" value={sp.coordinator} all="All coordinators" options={[{ value: "me", label: "Mine" }, { value: "none", label: "No coordinator" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
        <FilterSelect name="range" value={sp.range} all="Any date" options={PRESETS.filter(([v]) => v !== "custom" && v !== "all").map(([value, label]) => ({ value, label: `Scheduled: ${label.toLowerCase()}` }))} />
      </FilterBar>
      {rows.length === 0 ? <EmptyState title={filtered ? "No visits match these filters" : view === "overdue" ? "Every past visit has an outcome recorded." : "No visits in this view"} /> : (
        <Table>
          <THead><tr><Th>Visit</Th><Th>When</Th><Th>Customer</Th><Th>Project / unit</Th><Th>Coordinator</Th><Th>Status</Th><Th>Next step</Th></tr></THead>
          <TBody>
            {rows.map((v) => (
              <Tr key={v.id}>
                <Td><Link href={`/site-visits/${v.id}`} className="font-mono text-xs font-medium text-navy-700 hover:underline">{v.code}</Link></Td>
                <Td className="whitespace-nowrap text-xs">{fmtDateTime(v.status === "COMPLETED" ? v.visitedAt : v.scheduledAt)}</Td>
                <Td><Link href={`/leads/${v.lead.id}`} className="font-medium text-navy-700 hover:underline">{v.lead.customer.name}</Link><div className="text-xs text-slate-500">{fmtMobile(v.lead.customer.mobile)} · <StatusBadge value={v.lead.status} label={STATUS_LABEL[v.lead.status]} /></div></Td>
                <Td className="text-xs">{v.project.name}{v.unit ? ` · ${v.unit.unitNumber}` : ""}</Td>
                <Td className="text-xs">{v.coordinator?.name ?? <span className="text-amber-700">None</span>}</Td>
                <Td><div className="flex flex-col items-start gap-1"><StatusBadge value={v.status} label={VISIT_STATUS_LABEL[v.status]} />{v.interestLevel && <StatusBadge value={v.interestLevel} label={`Interest: ${INTEREST_LABEL[v.interestLevel]}`} />}</div></Td>
                <Td className="text-xs">{v.followUps[0] ? <span>{v.followUps[0].code} · {fmtDateTime(v.followUps[0].dueAt)}</span> : v.status === "COMPLETED" ? <Badge>Closed</Badge> : "—"}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination base="/site-visits" sp={sp} total={total} page={page} />
    </>
  );
}
