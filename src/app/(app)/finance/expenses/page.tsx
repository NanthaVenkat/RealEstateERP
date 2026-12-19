import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { listCategories, listExpenses } from "@/lib/services/expenses";
import { projectOptions } from "@/lib/services/projects";
import { campaignOptions } from "@/lib/services/campaigns";
import { userOptions } from "@/lib/services/users";
import { EXPENSE_STATUS_LABEL } from "@/lib/finance-vocab";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect, RangeSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDate, fmtMoney } from "@/lib/format";
import { ViewTabs } from "../../follow-ups/subnav";
import { FinanceSubnav } from "../subnav";

export const metadata = { title: "Expenses" };
type SP = Record<string, string | undefined>;
const VIEWS = [["SUBMITTED", "Awaiting approval"], ["APPROVED", "Approved"], ["REJECTED", "Rejected"], ["WITHDRAWN", "Withdrawn"], ["all", "All"]] as const;

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("finance");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const view = VIEWS.some(([v]) => v === sp.view) ? sp.view! : "all";
  const [{ rows, total, counts, approvedTotal, pendingAmount }, cats, projects, campaigns, users] = await Promise.all([
    listExpenses({ ...sp, status: view, skip, take }), listCategories(), projectOptions(), campaignOptions(), userOptions(),
  ]);
  const filtered = ["q", "category", "project", "campaign", "range", "submitter"].some((k) => sp[k]);
  return (
    <>
      <PageHeader title="Finance & Expenses" description="Operating expenses with bills and approval. Only approved expenses count in budgets and the financial report."
        actions={<>
          {can(user.role, "finance", "export") && <ExportLink report="expenses" sp={{ ...sp, status: view }} />}
          {can(user.role, "finance", "create") && <LinkButton href="/finance/expenses/new" variant="accent"><Plus className="h-4 w-4" />Add expense</LinkButton>}
        </>} />
      <FinanceSubnav active="/finance/expenses" />
      <ViewTabs base="/finance/expenses" sp={sp} views={VIEWS} counts={counts} active={view} tone={{ SUBMITTED: counts.SUBMITTED ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600" }} />
      <FilterBar base="/finance/expenses" q={sp.q} placeholder="Search expense ID, payee, description or reference" hasFilters={filtered}>
        <input type="hidden" name="view" value={view} />
        <FilterSelect name="category" value={sp.category} all="All categories" options={cats.map((c) => ({ value: c.id, label: c.name }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <FilterSelect name="campaign" value={sp.campaign} all="All campaigns" options={campaigns.map((c) => ({ value: c.id, label: c.name }))} />
        <FilterSelect name="submitter" value={sp.submitter} all="Anyone" options={users.map((u) => ({ value: u.id, label: `Submitted by ${u.name}` }))} />
        <RangeSelect sp={sp} prefix="Spent" all="Any date" />
      </FilterBar>
      {rows.length > 0 && (
        <p className="mb-3 text-sm text-slate-600">{total} expense{total === 1 ? "" : "s"} · approved <span className="font-medium text-navy-900">{fmtMoney(approvedTotal)}</span>{pendingAmount > 0 && <> · awaiting approval <span className="font-medium text-amber-800">{fmtMoney(pendingAmount)}</span></>}</p>
      )}
      {rows.length === 0 ? <EmptyState title={filtered ? "No expenses match these filters" : view === "SUBMITTED" ? "Nothing is waiting for approval." : "No expenses recorded"} description={filtered || view === "SUBMITTED" ? undefined : "Add operating expenses with their bills; another admin approves them."} /> : (
        <Table>
          <THead><tr><Th>Expense</Th><Th>Date</Th><Th>Category</Th><Th>Payee / description</Th><Th>Allocated to</Th><Th className="text-right">Amount</Th><Th>Submitted by</Th><Th>Status</Th></tr></THead>
          <TBody>
            {rows.map((e) => (
              <Tr key={e.id}>
                <Td><Link href={`/finance/expenses/${e.id}`} className="font-mono text-xs font-medium text-navy-700 hover:underline">{e.code}</Link></Td>
                <Td className="whitespace-nowrap text-xs">{fmtDate(e.expenseDate, true)}</Td>
                <Td className="text-xs">{e.category.name}</Td>
                <Td className="max-w-xs text-xs"><span className="font-medium text-slate-800">{e.payee}</span><p className="truncate text-slate-500">{e.description}</p></Td>
                <Td className="text-xs">{e.project?.name ?? e.campaign?.name ?? <span className="text-slate-400">Overhead</span>}{e.project && e.campaign && <p className="text-slate-500">{e.campaign.name}</p>}</Td>
                <Td className="text-right tabular-nums">{fmtMoney(e.amount)}</Td>
                <Td className="text-xs">{e.submittedBy?.name ?? "—"}</Td>
                <Td><StatusBadge value={e.status} label={EXPENSE_STATUS_LABEL[e.status]} />{e.decidedBy && <p className="mt-0.5 text-xs text-slate-500">{e.decidedBy.name}</p>}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination base="/finance/expenses" sp={sp} total={total} page={page} />
    </>
  );
}
