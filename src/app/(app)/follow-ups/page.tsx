import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { FOLLOW_UP_VIEWS, listFollowUps } from "@/lib/services/followups";
import { projectOptions } from "@/lib/services/projects";
import { userOptions } from "@/lib/services/users";
import { CHANNEL_LABEL, FOLLOW_UP_CHANNELS, FOLLOW_UP_STATUS_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { EmptyState } from "@/components/empty-state";
import { fmtDateTime } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { dueLabel } from "../leads/[id]/crm-cards";
import { FollowUpsSubnav, ViewTabs } from "./subnav";
import { Worklist } from "./worklist";

export const metadata = { title: "Follow-ups" };
type SP = Record<string, string | undefined>;

const EMPTY: Record<string, string> = {
  today: "Nothing due today.", overdue: "No overdue follow-ups.", upcoming: "No upcoming follow-ups.", unassigned: "Every pending follow-up has an owner.",
  completed: "No completed follow-ups yet.", missed: "No missed follow-ups.", cancelled: "No cancelled follow-ups.", all: "No follow-ups yet.",
};

export default async function FollowUpsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("followups");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [{ rows, total, view, counts }, users, projects] = await Promise.all([listFollowUps({ ...sp, skip, take }), userOptions(), projectOptions()]);
  const filtered = ["q", "assignee", "channel", "project"].some((k) => sp[k]);
  return (
    <>
      <PageHeader title="Follow-ups" description="Daily worklist of next actions on every enquiry. Due today, overdue and upcoming are calculated on IST calendar days." />
      <FollowUpsSubnav active="/follow-ups" />
      <ViewTabs base="/follow-ups" sp={sp} views={FOLLOW_UP_VIEWS} counts={counts} active={view}
        tone={{ overdue: counts.overdue ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600", unassigned: counts.unassigned ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600" }} />
      <FilterBar base="/follow-ups" q={sp.q} placeholder="Search customer, mobile, lead ID or action" hasFilters={filtered}>
        <input type="hidden" name="view" value={view} />
        <FilterSelect name="assignee" value={sp.assignee} all="All owners" options={[{ value: "me", label: "Mine" }, { value: "none", label: "Unassigned" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
        <FilterSelect name="channel" value={sp.channel} all="Any channel" options={FOLLOW_UP_CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title={filtered ? "No follow-ups match these filters" : EMPTY[view]} description={view === "today" && !filtered ? "Schedule follow-ups from a lead page, or after logging a call." : undefined} />
      ) : (
        <Worklist canEdit={can(user.role, "followups", "edit")} users={users}
          rows={rows.map((f) => {
            const d = dueLabel(f.dueAt);
            return {
              id: f.id, code: f.code, status: f.status, statusLabel: FOLLOW_UP_STATUS_LABEL[f.status], due: fmtDateTime(f.dueAt), dueTone: d.tone, dueText: d.text, action: f.action,
              channel: CHANNEL_LABEL[f.channel], postponed: f.postponeCount, leadId: f.lead.id, leadCode: f.lead.code, customer: f.lead.customer.name, mobile: fmtMobile(f.lead.customer.mobile),
              tel: f.lead.customer.mobile, project: f.lead.project?.name ?? null, owner: f.assignee?.name ?? null, ownerId: f.assignee?.id ?? null, leadOwnerId: null,
              outcome: f.outcome, closed: f.closedAt ? `${fmtDateTime(f.closedAt)}${f.closedBy ? ` by ${f.closedBy.name}` : ""}` : null, visitId: f.siteVisit?.id ?? null, visitCode: f.siteVisit?.code ?? null,
            };
          })} />
      )}
      <Pagination base="/follow-ups" sp={sp} total={total} page={page} />
    </>
  );
}
