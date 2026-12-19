import Link from "next/link";
import { FilePlus2 } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { INVOICE_VIEWS, listInvoices } from "@/lib/services/receivables";
import { projectOptions } from "@/lib/services/projects";
import { developerOptions } from "@/lib/services/developers";
import { INVOICE_STATUS_LABEL } from "@/lib/finance-vocab";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect, RangeSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDate, fmtMoney } from "@/lib/format";
import { ViewTabs } from "../../follow-ups/subnav";
import { CommissionSubnav } from "../subnav";

export const metadata = { title: "Commission invoices" };
type SP = Record<string, string | undefined>;

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("commission");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const view = INVOICE_VIEWS.some(([v]) => v === sp.view) ? sp.view! : "open";
  const [{ rows, total, counts, sums }, projects, developers] = await Promise.all([listInvoices({ ...sp, view, skip, take }), projectOptions(), developerOptions()]);
  const filtered = ["q", "project", "developer", "range"].some((k) => sp[k]);
  return (
    <>
      <PageHeader title="Commission" description="Commission invoices raised on developers. Amounts are fixed once issued; cancel and re-issue to correct one."
        actions={<>
          {can(user.role, "commission", "export") && <ExportLink report="invoices" sp={{ ...sp, view }} />}
          {can(user.role, "commission", "create") && <LinkButton href="/commission/invoices/new" variant="accent"><FilePlus2 className="h-4 w-4" />Raise invoice</LinkButton>}
        </>} />
      <CommissionSubnav active="/commission/invoices" />
      <ViewTabs base="/commission/invoices" sp={sp} views={INVOICE_VIEWS} counts={counts} active={view} tone={{ overdue: counts.overdue ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600" }} />
      <FilterBar base="/commission/invoices" q={sp.q} placeholder="Search invoice number, ID or booking ID" hasFilters={filtered}>
        <input type="hidden" name="view" value={view} />
        <FilterSelect name="developer" value={sp.developer} all="All developers" options={developers.map((d) => ({ value: d.id, label: d.companyName }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <RangeSelect sp={sp} prefix="Invoiced" all="Any invoice date" />
      </FilterBar>
      {rows.length > 0 && (
        <p className="mb-3 text-sm text-slate-600">{total} invoice{total === 1 ? "" : "s"} · billed <span className="font-medium text-navy-900">{fmtMoney(sums.total)}</span> · received <span className="font-medium text-navy-900">{fmtMoney(sums.received)}</span>{view !== "CANCELLED" && <> · outstanding <span className="font-medium text-navy-900">{fmtMoney(Math.round((sums.total - sums.received) * 100) / 100)}</span></>}</p>
      )}
      {rows.length === 0 ? <EmptyState title={filtered ? "No invoices match these filters" : view === "overdue" ? "No overdue invoices." : "No invoices in this view"} description={view === "open" && !filtered ? "Raise an invoice once commission on a confirmed booking is earned." : undefined} /> : (
        <Table>
          <THead><tr><Th>Invoice</Th><Th>Date</Th><Th>Developer / project</Th><Th className="text-right">Total</Th><Th className="text-right">Received</Th><Th className="text-right">Outstanding</Th><Th>Due</Th><Th>Status</Th></tr></THead>
          <TBody>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td><Link href={`/commission/invoices/${r.id}`} className="font-mono text-xs font-medium text-navy-700 hover:underline">{r.invoiceNumber}</Link><p className="text-xs text-slate-500">{r.code} · {r._count.lines} booking{r._count.lines === 1 ? "" : "s"}</p></Td>
                <Td className="whitespace-nowrap text-xs">{fmtDate(r.invoiceDate, true)}</Td>
                <Td className="text-xs">{r.developer.companyName}<p className="text-slate-500">{r.project.name}</p></Td>
                <Td className="text-right tabular-nums">{fmtMoney(r.totalAmount)}</Td>
                <Td className="text-right tabular-nums">{fmtMoney(r.amountReceived)}</Td>
                <Td className="text-right font-medium tabular-nums">{fmtMoney(r.outstanding)}</Td>
                <Td className="whitespace-nowrap text-xs">{fmtDate(r.dueDate, true)}{r.outstanding > 0 && r.daysOverdue > 0 && <p><Badge tone="red">{r.daysOverdue} days overdue</Badge></p>}</Td>
                <Td><StatusBadge value={r.status} label={INVOICE_STATUS_LABEL[r.status]} /></Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination base="/commission/invoices" sp={sp} total={total} page={page} />
    </>
  );
}
