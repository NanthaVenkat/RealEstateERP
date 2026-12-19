import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { CATEGORY_LABEL, listPolicies, policySummary, POLICY_CATEGORIES } from "@/lib/services/policies";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDate, istToday } from "@/lib/format";
import { ViewTabs } from "../follow-ups/subnav";
import { PoliciesSubnav } from "./subnav";

export const metadata = { title: "Policies" };
type SP = Record<string, string | undefined>;

export default async function PoliciesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("policies");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [list, sum] = await Promise.all([listPolicies({ view: sp.view, q: sp.q, category: sp.category, skip, take }), policySummary()]);
  const views = [["inforce", "In force"], ...(list.editor ? [["drafts", "Drafts"] as const] : []), ["review", "Review due"], ["withdrawn", "Withdrawn"], ["archived", "Archived"], ["all", "All"]] as const;
  const today = istToday();
  const filtered = !!(sp.q || sp.category);
  return (
    <>
      <PageHeader title="Policy & Document Management" description="BBIT's internal policies with their published versions, and a register of every document held in the ERP."
        actions={<>
          {can(user.role, "policies", "export") && <ExportLink report="policies" sp={{ ...sp, view: list.view }} />}
          {can(user.role, "policies", "create") && <LinkButton href="/policies/new" variant="accent"><Plus className="h-4 w-4" />New policy</LinkButton>}
        </>} />
      <PoliciesSubnav active="/policies" />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Policies in force" value={String(sum.inForce)} href="/policies?view=inforce" />
        <KpiCard label="Review overdue" value={String(sum.overdue)} tone={sum.overdue ? "amber" : "navy"} href="/policies?view=review" />
        <KpiCard label={`Review due in ${sum.soonDays} days`} value={String(sum.dueSoon)} href="/policies?view=review" />
        {sum.drafts != null ? <KpiCard label="Drafts awaiting publishing" value={String(sum.drafts)} href="/policies?view=drafts" /> : <KpiCard label="Document register" value="Open" href="/policies/documents" />}
      </div>
      <ViewTabs base="/policies" sp={sp} views={views} counts={list.counts} active={list.view} tone={{ review: list.counts.review ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600" }} />
      <FilterBar base="/policies" q={sp.q} placeholder="Search policy ID, title or summary" hasFilters={filtered}>
        <input type="hidden" name="view" value={list.view} />
        <FilterSelect name="category" value={sp.category} all="All categories" options={POLICY_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} />
      </FilterBar>
      {list.rows.length === 0 ? (
        <EmptyState title={filtered ? "No policies match these filters" : list.view === "inforce" ? "No policies in force yet" : "Nothing here"}
          description={!filtered && list.view === "inforce" && can(user.role, "policies", "create") ? "Create a policy, write its text and publish it." : undefined} />
      ) : (
        <Table>
          <THead><tr><Th>Policy</Th><Th>Category</Th><Th>In force</Th><Th>Since</Th><Th>Next review</Th><Th>Owner</Th></tr></THead>
          <TBody>
            {list.rows.map((p) => {
              const cur = p.versions.find((v) => v.status === "PUBLISHED");
              const draft = p.versions.find((v) => v.status === "DRAFT");
              const withdrawn = !cur && p.versions.find((v) => v.status === "WITHDRAWN");
              const overdue = cur?.reviewDue && cur.reviewDue < today;
              return (
                <Tr key={p.id}>
                  <Td>
                    <Link href={`/policies/${p.id}`} className="font-medium text-navy-800 hover:underline">{p.title}</Link>
                    <p className="text-xs text-slate-500">{p.code}{p.description ? ` · ${p.description}` : ""}</p>
                  </Td>
                  <Td className="whitespace-nowrap">{CATEGORY_LABEL[p.category]}</Td>
                  <Td className="whitespace-nowrap">
                    {cur ? <StatusBadge value="PUBLISHED" label={`v${cur.version}`} /> : withdrawn ? <StatusBadge value="WITHDRAWN" label="Withdrawn" /> : <Badge>Not published</Badge>}
                    {draft && <span className="ml-1"><Badge tone="amber">Draft v{draft.version}</Badge></span>}
                    {p.isArchived && <span className="ml-1"><Badge>Archived</Badge></span>}
                  </Td>
                  <Td className="whitespace-nowrap">{cur ? fmtDate(cur.effectiveFrom, true) : "—"}</Td>
                  <Td className="whitespace-nowrap">{cur?.reviewDue ? <span className={overdue ? "font-medium text-amber-700" : ""}>{fmtDate(cur.reviewDue, true)}{overdue ? " (overdue)" : ""}</span> : "—"}</Td>
                  <Td>{p.owner?.name ?? "—"}</Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination base="/policies" sp={sp} total={list.total} page={page} />
    </>
  );
}
