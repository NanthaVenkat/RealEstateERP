import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { listReceipts } from "@/lib/services/receivables";
import { projectOptions } from "@/lib/services/projects";
import { developerOptions } from "@/lib/services/developers";
import { PAYMENT_MODES, PAYMENT_MODE_LABEL } from "@/lib/finance-vocab";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect, RangeSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDate, fmtMoney } from "@/lib/format";
import { CommissionSubnav } from "../subnav";

export const metadata = { title: "Commission receipts" };
type SP = Record<string, string | undefined>;

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("commission");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [{ rows, total, sum }, projects, developers] = await Promise.all([listReceipts({ ...sp, skip, take }), projectOptions(), developerOptions()]);
  const filtered = ["q", "project", "developer", "range", "mode", "reversed"].some((k) => sp[k]);
  return (
    <>
      <PageHeader title="Commission" description="Money received from developers against commission invoices. Record receipts on the invoice; a wrong entry is reversed, never edited."
        actions={can(user.role, "commission", "export") && <ExportLink report="receipts" sp={sp} />} />
      <CommissionSubnav active="/commission/receipts" />
      <FilterBar base="/commission/receipts" q={sp.q} placeholder="Search receipt ID, UTR / cheque reference or invoice number" hasFilters={filtered}>
        <FilterSelect name="developer" value={sp.developer} all="All developers" options={developers.map((d) => ({ value: d.id, label: d.companyName }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <FilterSelect name="mode" value={sp.mode} all="All modes" options={PAYMENT_MODES.map((m) => ({ value: m, label: PAYMENT_MODE_LABEL[m] }))} />
        <RangeSelect sp={sp} prefix="Received" all="Any date" />
        <FilterSelect name="reversed" value={sp.reversed} all="Hide reversed" options={[{ value: "1", label: "Include reversed" }]} />
      </FilterBar>
      {rows.length > 0 && <p className="mb-3 text-sm text-slate-600">{total} receipt{total === 1 ? "" : "s"} · received <span className="font-medium text-navy-900">{fmtMoney(sum)}</span>{sp.reversed === "1" && <span className="text-xs text-slate-500"> (reversed receipts excluded from the total)</span>}</p>}
      {rows.length === 0 ? <EmptyState title={filtered ? "No receipts match these filters" : "No receipts recorded yet"} description={filtered ? undefined : "Open an invoice and use Record receipt when the developer pays."} /> : (
        <Table>
          <THead><tr><Th>Receipt</Th><Th>Received</Th><Th>Invoice</Th><Th>Developer / project</Th><Th>Mode / reference</Th><Th className="text-right">Amount</Th><Th>Recorded by</Th></tr></THead>
          <TBody>
            {rows.map((r) => (
              <Tr key={r.id} className={r.reversedAt ? "opacity-60" : ""}>
                <Td className="font-mono text-xs">{r.code}{r.reversedAt && <p><Badge tone="gray">Reversed</Badge></p>}</Td>
                <Td className="whitespace-nowrap text-xs">{fmtDate(r.receivedDate, true)}</Td>
                <Td><Link href={`/commission/invoices/${r.invoice.id}`} className="font-mono text-xs font-medium text-navy-700 hover:underline">{r.invoice.invoiceNumber}</Link></Td>
                <Td className="text-xs">{r.invoice.developer.companyName}<p className="text-slate-500">{r.invoice.project.name}</p></Td>
                <Td className="text-xs">{PAYMENT_MODE_LABEL[r.mode]}<p className="text-slate-500">{r.reference ?? "—"}</p></Td>
                <Td className={`text-right tabular-nums ${r.reversedAt ? "line-through" : ""}`}>{fmtMoney(r.amount)}</Td>
                <Td className="text-xs">{r.createdBy?.name ?? "—"}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination base="/commission/receipts" sp={sp} total={total} page={page} />
    </>
  );
}
