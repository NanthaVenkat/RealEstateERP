import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { campaignReturn, leadCohorts, speedToLead } from "@/lib/services/analytics";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { KpiCard } from "@/components/kpi-card";
import { MonthColumnChart, CountBarChart } from "@/components/charts/charts";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/empty-state";
import { fmtINR } from "@/lib/format";

export const metadata = { title: "Analytics overview" };

const pct = (v: number | null) => (v == null ? "—" : v === 0 ? "0%" : `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`);
const mins = (m: number | null) => (m == null ? "—" : m < 60 ? `${m} min` : m < 2880 ? `${(m / 60).toFixed(1)} h` : `${Math.round(m / 1440)} days`);

export default async function AnalyticsPage() {
  await requirePage("reports");
  const [coh, speed, ret] = await Promise.all([leadCohorts(undefined, undefined, {}), speedToLead("last30", undefined, undefined, {}), campaignReturn("last90", undefined, undefined, {})]);
  const L = coh.rows.reduce((a, x) => a + x.leads, 0);
  const sold = coh.rows.reduce((a, x) => a + x.sold, 0);
  const spend = ret.rows.reduce((a, x) => a + x.spend, 0);
  const expected = ret.rows.reduce((a, x) => a + x.expected, 0);
  const cohortChart = coh.rows.map((r) => ({ label: r.label, leads: r.leads, href: `/reports/lead-cohorts?fromMonth=${r.month}&toMonth=${r.month}` }));
  const owners = speed.rows.filter((r) => r.medianMinutes != null).sort((a, b) => (a.medianMinutes ?? 0) - (b.medianMinutes ?? 0)).map((r) => ({ name: r.name, id: r.id ?? "none", minutes: r.medianMinutes ?? 0 }));
  const top = [...ret.rows].sort((a, b) => b.spend - a.spend).slice(0, 8);
  return (
    <>
      <PageHeader title="Analytics overview" crumbs={[["Reports & Analytics", "/reports"], ["Analytics overview"]]}
        description="How quickly enquiries are answered, how each month's leads convert over time, and what advertising returns. Every figure opens the full report." />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Median first response, last 30 days" value={mins(speed.overall.medianMinutes)} sub={`${speed.overall.responded} of ${speed.overall.leads} leads responded`} href="/reports/speed-to-lead" />
        <KpiCard label="Answered within 1 hour" value={pct(speed.overall.within1h)} sub={`Within 24 hours: ${pct(speed.overall.within24h)}`} href="/reports/speed-to-lead" />
        <KpiCard label="Lead → sale, last 12 months" value={pct(L ? sold / L : null)} sub={`${sold} sold from ${L} leads`} href="/reports/lead-cohorts" />
        <KpiCard label="Commission ÷ ad spend, 90 days" value={spend > 0 ? pct(expected / spend) : "—"} sub={`${fmtINR(expected)} expected on ${fmtINR(spend)} spend`} href="/reports/campaign-return" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Leads received per month" action={<Link href="/reports/lead-cohorts" className="text-xs text-navy-700 hover:underline">Cohort report</Link>}>
          {L ? <MonthColumnChart data={cohortChart} valueKey="leads" valueLabel="Leads" money={false} /> : <EmptyState title="No leads in the last 12 months" />}
          {L > 0 && (
            <Table>
              <THead><Tr><Th>Month</Th><Th className="text-right">Leads</Th><Th className="text-right">Contacted</Th><Th className="text-right">Visited</Th><Th className="text-right">Sold</Th></Tr></THead>
              <TBody>
                {coh.rows.filter((r) => r.leads > 0).slice(-6).reverse().map((r) => (
                  <Tr key={r.month}><Td className="whitespace-nowrap">{r.label}</Td><Td className="text-right tabular-nums">{r.leads}</Td><Td className="text-right tabular-nums">{pct(r.contactedPct)}</Td><Td className="text-right tabular-nums">{pct(r.visitedPct)}</Td><Td className="whitespace-nowrap text-right tabular-nums">{r.sold} ({pct(r.soldPct)})</Td></Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
        <Card title="Median minutes to first response, by owner (last 30 days)" action={<Link href="/reports/speed-to-lead" className="text-xs text-navy-700 hover:underline">Speed-to-lead report</Link>}>
          {owners.length ? <CountBarChart data={owners} labelKey="name" valueKey="minutes" valueLabel="Median minutes" hrefPrefix="/leads?range=last30&assignee=" hrefKey="id" /> : <EmptyState title="No responses recorded yet" description="Calls, WhatsApp messages, emails and meetings logged on new leads appear here." />}
          {speed.overall.notYet > 0 && <p className="mt-2 text-xs text-slate-500">{speed.overall.notYet} lead(s) from the last 30 days have no response recorded yet.</p>}
        </Card>
      </div>
      <Card title="Campaign return, last 90 days" className="mt-6" bodyClass="p-0" action={<Link href="/reports/campaign-return" className="text-xs text-navy-700 hover:underline">Full report</Link>}>
        {top.length === 0 ? <div className="p-4"><EmptyState title="No campaign spend or leads in the last 90 days" /></div> : (
          <Table>
            <THead><Tr><Th>Campaign</Th><Th className="text-right">Spend</Th><Th className="text-right">Leads</Th><Th className="text-right">Sales</Th><Th className="text-right">Expected commission</Th><Th className="text-right">Commission ÷ spend</Th></Tr></THead>
            <TBody>
              {top.map((r) => (
                <Tr key={r.id}>
                  <Td><Link href={`/marketing/${r.id}`} className="text-navy-700 hover:underline">{r.name}</Link></Td>
                  <Td className="text-right tabular-nums">{fmtINR(r.spend)}</Td><Td className="text-right tabular-nums">{r.leads}</Td><Td className="text-right tabular-nums">{r.sales}</Td>
                  <Td className="text-right tabular-nums">{fmtINR(r.expected)}</Td><Td className="text-right tabular-nums">{pct(r.returnRatio)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        <p className="px-4 pb-4 pt-2 text-xs text-slate-500">Attribution is the campaign recorded on each lead. Expected commission is not cash, and recent periods understate it because leads are still progressing.</p>
      </Card>
    </>
  );
}
