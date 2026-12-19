import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { monthlyFinancials } from "@/lib/services/finance";
import { commissionSummary } from "@/lib/services/receivables";
import { projectOptions } from "@/lib/services/projects";
import { developerOptions } from "@/lib/services/developers";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { Card } from "@/components/ui/card";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { FilterSelect } from "@/components/filter-bar";
import { ReportExport } from "@/components/export-link";
import { MonthColumnChart } from "@/components/charts/charts";
import { ChartTable } from "@/components/charts/chart-table";
import { fmtINRCompact, fmtMoney } from "@/lib/format";
import { FinanceSubnav } from "./subnav";

export const metadata = { title: "Finance & Expenses" };
type SP = Record<string, string | undefined>;

/** "2026-12" → custom range covering that calendar month, for drill-down links. */
function monthRange(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `range=custom&from=${ym}-01&to=${ym}-${String(last).padStart(2, "0")}`;
}

export default async function FinancePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("finance");
  const sp = await searchParams;
  const dims = { developer: sp.developer, project: sp.project };
  const [r, rec, projects, developers] = await Promise.all([monthlyFinancials(sp.fromMonth, sp.toMonth, dims), commissionSummary(dims), projectOptions(), developerOptions()]);
  const t = r.totals;
  const dim = [sp.project && `project=${sp.project}`, sp.developer && `developer=${sp.developer}`].filter(Boolean).join("&");
  const withDim = (q: string) => (dim ? `${q}&${dim}` : q);
  const whole = `range=custom&from=${r.from}-01&to=${monthRange(r.to).split("to=")[1]}`;
  const filtered = !!(sp.fromMonth || sp.toMonth || sp.project || sp.developer);
  return (
    <>
      <PageHeader title="Finance & Expenses" description="Monthly financial report. Booking value, expected, invoiced and received commission are tracked separately and never added together."
        actions={can(user.role, "reports", "export") && <ReportExport report="monthly-financial" sp={sp} />} />
      <FinanceSubnav active="/finance" />
      <form action="/finance" className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-card">
        <label className="text-xs text-slate-600">From<input type="month" name="fromMonth" defaultValue={r.from} className="mt-1 block h-9 rounded-md border border-slate-300 px-2 text-sm" /></label>
        <label className="text-xs text-slate-600">To<input type="month" name="toMonth" defaultValue={r.to} className="mt-1 block h-9 rounded-md border border-slate-300 px-2 text-sm" /></label>
        <FilterSelect name="developer" value={sp.developer} all="All developers" options={developers.map((d) => ({ value: d.id, label: d.companyName }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <button className="h-9 rounded-md bg-navy-800 px-4 text-sm font-medium text-white hover:bg-navy-900">Apply</button>
        {filtered && <Link href="/finance" className="h-9 px-2 text-sm leading-9 text-slate-500 hover:text-navy-700">Reset</Link>}
      </form>
      <p className="mb-3 text-sm text-slate-600">{r.rows[0].label} to {r.rows[r.rows.length - 1].label}{(sp.project || sp.developer) && " · operating expenses include only those allocated to the selected project(s)"}</p>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <KpiCard label="Sales value (confirmed)" value={fmtINRCompact(t.saleValue)} sub={`${t.bookings} booking${t.bookings === 1 ? "" : "s"}`} href={`/bookings?view=active&${withDim(whole)}`} />
        <KpiCard label="Commission expected" value={fmtINRCompact(t.expected)} href={`/bookings?view=active&${withDim(whole)}`} />
        <KpiCard label="Commission invoiced" value={fmtINRCompact(t.invoiced)} href={`/commission/invoices?view=all&${withDim(whole)}`} />
        <KpiCard label="Commission received" value={fmtINRCompact(t.received)} tone="green" href={`/commission/receipts?${withDim(whole)}`} />
        <KpiCard label="Outstanding now" value={fmtINRCompact(rec.totals.outstanding)} tone="accent" sub={`${fmtINRCompact(rec.totals.outstanding - rec.totals.ageing.notDue)} overdue`} href={`/commission/receivables${dim ? `?${dim}` : ""}`} />
        <KpiCard label="Ad spend + expenses" value={fmtINRCompact(t.adSpend + t.opex)} sub={`Ads ${fmtINRCompact(t.adSpend)} · opex ${fmtINRCompact(t.opex)}`} href={`/finance/expenses?view=APPROVED&${whole}`} />
        <KpiCard label="Net income (cash)" value={<span className={t.net < 0 ? "text-red-700" : ""}>{fmtINRCompact(t.net)}</span>} sub="Received − ad spend − opex" />
      </div>
      <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Card title="Commission received by month" className="lg:col-span-2">
          {t.received === 0 ? <p className="py-10 text-center text-sm text-slate-500">No commission received in this period.</p> : (
            <>
              <MonthColumnChart data={r.rows.map((x) => ({ label: x.label, received: x.received, href: `/commission/receipts?${withDim(monthRange(x.month))}` }))} valueKey="received" valueLabel="Received" />
              <ChartTable head={["Month", "Received"]} rows={r.rows.map((x) => [x.label, fmtMoney(x.received)])} />
            </>
          )}
        </Card>
        <Card title="How net income is calculated">
          <p className="text-sm text-slate-600">Net income here is on a <b>cash basis</b>: commission actually received, less advertising spend and approved operating expenses in the same month.</p>
          <p className="mt-2 text-sm text-slate-600">Revenue recognition (on booking, on invoice or on receipt) and GST treatment are open decisions for BBIT Finance. Expected and invoiced commission are shown beside it so any basis can be read off this report.</p>
          <p className="mt-2 text-xs text-slate-500">Outstanding at month end = invoice totals issued by then, less receipts by then; later cancellations and reversals apply from their own date.</p>
        </Card>
      </div>
      <Card title="Monthly financial report" bodyClass="p-0">
        <Table>
          <THead><tr>
            <Th>Month</Th><Th className="text-right">Bookings</Th><Th className="text-right">Sales value</Th><Th className="text-right">Expected</Th><Th className="text-right">Invoiced</Th><Th className="text-right">Received</Th>
            <Th className="text-right">Ad spend</Th><Th className="text-right">Opex</Th><Th className="text-right">Net income</Th><Th className="text-right">Outstanding at month end</Th>
          </tr></THead>
          <TBody>
            {[...r.rows].reverse().map((x) => {
              const q = withDim(monthRange(x.month));
              return (
                <Tr key={x.month}>
                  <Td className="whitespace-nowrap font-medium">{x.label}</Td>
                  <Td className="text-right tabular-nums"><Link href={`/bookings?view=active&${q}`} className="hover:underline">{x.bookings}</Link></Td>
                  <Td className="text-right tabular-nums">{fmtMoney(x.saleValue)}</Td>
                  <Td className="text-right tabular-nums">{fmtMoney(x.expected)}</Td>
                  <Td className="text-right tabular-nums"><Link href={`/commission/invoices?view=all&${q}`} className="hover:underline">{fmtMoney(x.invoiced)}</Link></Td>
                  <Td className="text-right tabular-nums"><Link href={`/commission/receipts?${q}`} className="hover:underline">{fmtMoney(x.received)}</Link></Td>
                  <Td className="text-right tabular-nums"><Link href={`/reports/ad-spend?${monthRange(x.month)}`} className="hover:underline">{fmtMoney(x.adSpend)}</Link></Td>
                  <Td className="text-right tabular-nums"><Link href={`/finance/expenses?view=APPROVED&${monthRange(x.month)}${sp.project ? `&project=${sp.project}` : ""}`} className="hover:underline">{fmtMoney(x.opex)}</Link></Td>
                  <Td className={`text-right font-medium tabular-nums ${x.net < 0 ? "text-red-700" : ""}`}>{fmtMoney(x.net)}</Td>
                  <Td className="text-right tabular-nums">{fmtMoney(x.outstandingEnd)}</Td>
                </Tr>
              );
            })}
            <Tr className="bg-slate-50 font-medium">
              <Td>Total</Td><Td className="text-right tabular-nums">{t.bookings}</Td><Td className="text-right tabular-nums">{fmtMoney(t.saleValue)}</Td><Td className="text-right tabular-nums">{fmtMoney(t.expected)}</Td>
              <Td className="text-right tabular-nums">{fmtMoney(t.invoiced)}</Td><Td className="text-right tabular-nums">{fmtMoney(t.received)}</Td><Td className="text-right tabular-nums">{fmtMoney(t.adSpend)}</Td>
              <Td className="text-right tabular-nums">{fmtMoney(t.opex)}</Td><Td className={`text-right tabular-nums ${t.net < 0 ? "text-red-700" : ""}`}>{fmtMoney(t.net)}</Td><Td />
            </Tr>
          </TBody>
        </Table>
      </Card>
      <p className="mt-2 text-xs text-slate-500">Invoiced excludes tax; received includes tax billed. <Link href="/finance/budgets" className="text-navy-700 hover:underline">Budget vs actual →</Link></p>
    </>
  );
}
