import Link from "next/link";
import { FilePlus2 } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { commissionSummary } from "@/lib/services/receivables";
import { projectOptions } from "@/lib/services/projects";
import { developerOptions } from "@/lib/services/developers";
import { AGEING_BUCKETS } from "@/lib/finance-vocab";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { KpiCard } from "@/components/kpi-card";
import { Card } from "@/components/ui/card";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ReportExport } from "@/components/export-link";
import { CountBarChart } from "@/components/charts/charts";
import { ChartTable } from "@/components/charts/chart-table";
import { fmtINRCompact, fmtMoney } from "@/lib/format";
import { CommissionSubnav } from "../subnav";

export const metadata = { title: "Commission receivables" };
type SP = Record<string, string | undefined>;

export default async function ReceivablesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("commission");
  const sp = await searchParams;
  const [s, projects, developers] = await Promise.all([commissionSummary({ project: sp.project, developer: sp.developer }), projectOptions(), developerOptions()]);
  const t = s.totals;
  const overdue = Math.round((t.outstanding - t.ageing.notDue) * 100) / 100;
  const q = (o: Record<string, string>) => `?${new URLSearchParams({ ...(sp.project ? { project: sp.project } : {}), ...(sp.developer ? { developer: sp.developer } : {}), ...o })}`;
  const ageing = AGEING_BUCKETS.map((b) => ({ key: b.key, label: b.label, value: t.ageing[b.key], view: b.key === "notDue" ? "open" : "overdue" }));
  return (
    <>
      <PageHeader title="Commission" description="What BBIT is owed, as of today: expected on confirmed sales, earned once the trigger is reached, invoiced to developers, received, and outstanding."
        actions={<>
          {can(user.role, "reports", "export") && <ReportExport report="commission-receivables" sp={sp} />}
          {can(user.role, "commission", "create") && <LinkButton href="/commission/invoices/new" variant="accent"><FilePlus2 className="h-4 w-4" />Raise invoice</LinkButton>}
        </>} />
      <CommissionSubnav active="/commission/receivables" />
      <FilterBar base="/commission/receivables" placeholder="" hasFilters={!!(sp.project || sp.developer)}>
        <FilterSelect name="developer" value={sp.developer} all="All developers" options={developers.map((d) => ({ value: d.id, label: d.companyName }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
      </FilterBar>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Expected commission" value={fmtINRCompact(t.expected)} sub={`${t.bookings} confirmed sale${t.bookings === 1 ? "" : "s"}`} href={`/bookings${q({ view: "active" })}`} />
        <KpiCard label="Earned (trigger reached)" value={fmtINRCompact(t.earned)} sub="Can be invoiced" href={`/bookings${q({ view: "active" })}`} />
        <KpiCard label="Earned, not invoiced" value={fmtINRCompact(t.toInvoice)} tone={t.toInvoice > 0 ? "amber" : "slate"} sub="Raise invoices for these" href={`/commission/invoices/new${q({})}`} />
        <KpiCard label="Invoiced (excl. tax)" value={fmtINRCompact(t.invoiced)} sub={`${fmtINRCompact(t.invoiceTotal)} incl. tax`} href={`/commission/invoices${q({ view: "all" })}`} />
        <KpiCard label="Received" value={fmtINRCompact(t.received)} tone="green" href={`/commission/receipts${q({})}`} />
        <KpiCard label="Outstanding" value={fmtINRCompact(t.outstanding)} tone={overdue > 0 ? "accent" : "navy"} sub={overdue > 0 ? `${fmtINRCompact(overdue)} overdue` : "Nothing overdue"} href={`/commission/invoices${q({ view: overdue > 0 ? "overdue" : "open" })}`} />
      </div>
      {s.rows.length === 0 ? (
        <EmptyState title="No commission yet" description="Expected commission appears here when a booking is confirmed under a project's commission rule." />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <Card title="Outstanding by age">
              {t.outstanding <= 0 ? <p className="py-8 text-center text-sm text-slate-500">No outstanding invoices.</p> : (
                <>
                  <CountBarChart data={ageing} labelKey="label" valueKey="value" valueLabel="Outstanding" money hrefPrefix="/commission/invoices?view=" hrefKey="view" />
                  <ChartTable head={["Age", "Outstanding"]} rows={ageing.map((a) => [a.label, fmtMoney(a.value)])} />
                </>
              )}
            </Card>
            <Card title="Developer-wise pending" bodyClass="p-0">
              {s.developers.length === 0 ? <p className="p-6 text-center text-sm text-slate-500">Nothing pending from any developer.</p> : (
                <Table>
                  <THead><tr><Th>Developer</Th><Th className="text-right">Outstanding</Th><Th className="text-right">Overdue</Th><Th className="text-right">Not invoiced</Th></tr></THead>
                  <TBody>
                    {s.developers.map((d) => (
                      <Tr key={d.id}>
                        <Td><Link href={`/commission/receivables?developer=${d.id}`} className="font-medium text-navy-700 hover:underline">{d.name}</Link></Td>
                        <Td className="text-right tabular-nums"><Link href={`/commission/invoices?view=open&developer=${d.id}`} className="hover:underline">{fmtMoney(d.outstanding)}</Link></Td>
                        <Td className={`text-right tabular-nums ${d.overdue > 0 ? "text-red-700" : ""}`}><Link href={`/commission/invoices?view=overdue&developer=${d.id}`} className="hover:underline">{fmtMoney(d.overdue)}</Link></Td>
                        <Td className="text-right tabular-nums">{fmtMoney(d.toInvoice)}</Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              )}
            </Card>
          </div>
          <Card title="Project-wise position" bodyClass="p-0">
            <Table>
              <THead><tr><Th>Project</Th><Th>Current rule</Th><Th className="text-right">Sales</Th><Th className="text-right">Expected</Th><Th className="text-right">Earned</Th><Th className="text-right">Invoiced</Th><Th className="text-right">Not invoiced</Th><Th className="text-right">Received</Th><Th className="text-right">Outstanding</Th></tr></THead>
              <TBody>
                {s.rows.map((r) => (
                  <Tr key={r.projectId}>
                    <Td><Link href={`/bookings?view=active&project=${r.projectId}`} className="font-medium text-navy-700 hover:underline">{r.project}</Link><p className="text-xs text-slate-500">{r.developer}</p></Td>
                    <Td className="text-xs">{r.rule}</Td>
                    <Td className="text-right tabular-nums">{r.bookings}<p className="text-xs text-slate-500">{fmtINRCompact(r.saleValue)}</p></Td>
                    <Td className="text-right tabular-nums">{fmtMoney(r.expected)}</Td>
                    <Td className="text-right tabular-nums">{fmtMoney(r.earned)}</Td>
                    <Td className="text-right tabular-nums"><Link href={`/commission/invoices?view=all&project=${r.projectId}`} className="hover:underline">{fmtMoney(r.invoiced)}</Link></Td>
                    <Td className={`text-right tabular-nums ${r.toInvoice > 0 ? "text-amber-700" : ""}`}>{r.toInvoice > 0 && can(user.role, "commission", "create") ? <Link href={`/commission/invoices/new?project=${r.projectId}`} className="hover:underline">{fmtMoney(r.toInvoice)}</Link> : fmtMoney(r.toInvoice)}</Td>
                    <Td className="text-right tabular-nums"><Link href={`/commission/receipts?project=${r.projectId}`} className="hover:underline">{fmtMoney(r.received)}</Link></Td>
                    <Td className="text-right font-medium tabular-nums"><Link href={`/commission/invoices?view=open&project=${r.projectId}`} className="hover:underline">{fmtMoney(r.outstanding)}</Link></Td>
                  </Tr>
                ))}
                <Tr className="bg-slate-50 font-medium">
                  <Td>Total</Td><Td /><Td className="text-right tabular-nums">{t.bookings}</Td><Td className="text-right tabular-nums">{fmtMoney(t.expected)}</Td><Td className="text-right tabular-nums">{fmtMoney(t.earned)}</Td>
                  <Td className="text-right tabular-nums">{fmtMoney(t.invoiced)}</Td><Td className="text-right tabular-nums">{fmtMoney(t.toInvoice)}</Td><Td className="text-right tabular-nums">{fmtMoney(t.received)}</Td><Td className="text-right tabular-nums">{fmtMoney(t.outstanding)}</Td>
                </Tr>
              </TBody>
            </Table>
          </Card>
          <p className="mt-2 text-xs text-slate-500">Invoiced is commission excluding tax. Received and outstanding include tax billed on the invoice. Ageing counts days past each invoice&apos;s due date.</p>
        </>
      )}
    </>
  );
}
