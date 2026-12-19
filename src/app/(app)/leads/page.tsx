import { Plus, Upload } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { LEAD_SOURCES, LEAD_STATUSES, PRIORITIES, PRIORITY_LABEL, SOURCE_LABEL, STATUS_LABEL, listLeads } from "@/lib/services/leads";
import { campaignOptions } from "@/lib/services/campaigns";
import { projectOptions } from "@/lib/services/projects";
import { userOptions } from "@/lib/services/users";
import { PRESETS } from "@/lib/date-range";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDateTime } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { LeadsSubnav } from "./leads-subnav";
import { LeadsTable } from "./leads-table";

export const metadata = { title: "Leads (CRM)" };
type SP = Record<string, string | undefined>;
const STAGES = [["contacted", "Reached: contacted"], ["qualified", "Reached: qualified"], ["visitScheduled", "Reached: visit scheduled"], ["visited", "Reached: site visit done"], ["booked", "Reached: booked"]];

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("leads");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [{ rows, total }, campaigns, projects, users, openDups] = await Promise.all([
    listLeads({ ...sp, skip, take }), campaignOptions(), projectOptions(), userOptions(), prisma.duplicateCandidate.count({ where: { status: "OPEN" } }),
  ]);
  const filtered = Object.entries(sp).some(([k, v]) => v && k !== "page");
  return (
    <>
      <PageHeader title="Leads (CRM)" description="Every enquiry, its owner, status and full case history. Organisation-wide."
        actions={<>
          {can(user.role, "leads", "export") && <ExportLink report="leads" sp={sp} />}
          {can(user.role, "leads", "create") && <LinkButton href="/leads/import" variant="secondary"><Upload className="h-4 w-4" />Import</LinkButton>}
          {can(user.role, "leads", "create") && <LinkButton href="/leads/new" variant="accent"><Plus className="h-4 w-4" />New lead</LinkButton>}
        </>} />
      <LeadsSubnav active="/leads" openDuplicates={openDups} />
      <FilterBar base="/leads" q={sp.q} placeholder="Search name, mobile, email, lead ID or project" hasFilters={filtered}>
        <FilterSelect name="status" value={sp.status} all="All statuses" options={[{ value: "open", label: "Open (not closed)" }, { value: "closed", label: "Closed" }, ...LEAD_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))]} />
        <FilterSelect name="assignee" value={sp.assignee} all="All owners" options={[{ value: "none", label: "Unassigned" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
        <FilterSelect name="source" value={sp.source} all="All sources" options={LEAD_SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} />
        <FilterSelect name="campaign" value={sp.campaign} all="All campaigns" options={[{ value: "any", label: "Any campaign" }, ...campaigns.map((c) => ({ value: c.id, label: `${c.code} ${c.name}` }))]} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <FilterSelect name="priority" value={sp.priority} all="Any priority" options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
        <FilterSelect name="stage" value={sp.stage} all="Any stage" options={STAGES.map(([value, label]) => ({ value, label }))} />
        <FilterSelect name="range" value={sp.range} all="Received: any time" options={PRESETS.filter(([v]) => v !== "custom" && v !== "all").map(([value, label]) => ({ value, label: `Received: ${label.toLowerCase()}` }))} />
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title={filtered ? "No leads match these filters" : "No leads yet"} description={filtered ? undefined : "Capture an enquiry or import the existing leads workbook."}
          action={!filtered && can(user.role, "leads", "create") && <LinkButton href="/leads/new" variant="accent">New lead</LinkButton>} />
      ) : (
        <LeadsTable canEdit={can(user.role, "leads", "edit")} users={users}
          rows={rows.map((l) => ({
            id: l.id, code: l.code, customerId: l.customer.id, customerName: l.customer.name, mobile: fmtMobile(l.customer.mobile), city: l.customer.city,
            project: l.project?.name ?? null, projectId: l.project?.id ?? null, campaign: l.campaign ? `${l.campaign.code} ${l.campaign.name}` : null, source: SOURCE_LABEL[l.source],
            status: l.status, statusLabel: STATUS_LABEL[l.status], priority: l.priority, assignee: l.assignee?.name ?? null, received: fmtDateTime(l.receivedAt), lastActivity: l.lastActivityAt ? fmtDateTime(l.lastActivityAt) : null,
          }))} />
      )}
      <Pagination base="/leads" sp={sp} total={total} page={page} />
    </>
  );
}
