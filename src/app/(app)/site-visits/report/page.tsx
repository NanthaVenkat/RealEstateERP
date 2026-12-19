import Link from "next/link";
import { CalendarCheck, CalendarClock, CalendarX, Handshake, ListTodo, Repeat } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { visitReport } from "@/lib/services/site-visits";
import { PageHeader } from "@/components/page-header";
import { RangeFilter } from "@/components/range-filter";
import { KpiCard } from "@/components/kpi-card";
import { Card } from "@/components/ui/card";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { CountBarChart } from "@/components/charts/charts";
import { ChartTable } from "@/components/charts/chart-table";
import { EmptyState } from "@/components/empty-state";
import { VisitsSubnav } from "../subnav";

export const metadata = { title: "Site visit report" };
type SP = Record<string, string | undefined>;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

export default async function VisitReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePage("siteVisits");
  const sp = await searchParams;
  const r = await visitReport(sp.range ?? "last30", sp.from, sp.to);
  const t = r.total;
  const q = new URLSearchParams({ ...(sp.range ? { range: sp.range } : {}) }).toString();
  const list = (extra: string) => `/site-visits?view=all${extra}${sp.range && sp.range !== "custom" ? `&range=${sp.range}` : ""}`;
  return (
    <>
      <PageHeader title="Site visits" description="Scheduled versus completed visits, project-wise and coordinator-wise, visit-to-booking conversion and pending post-visit follow-ups. Periods use the visit's scheduled date." />
      <VisitsSubnav active="/site-visits/report" />
      <RangeFilter base="/site-visits/report" preset={r.range.preset} from={sp.from} to={sp.to} label={r.range.label} />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Visits scheduled" value={t.scheduled} sub={`excl. ${r.rescheduled} rescheduled`} icon={<CalendarClock className="h-4 w-4" />} href={list("")} />
        <KpiCard label="Completed" value={t.completed} sub={`${pct(t.completed, t.scheduled)} of scheduled`} icon={<CalendarCheck className="h-4 w-4" />} tone="green" href={`/site-visits?view=completed${q ? `&${q}` : ""}`} />
        <KpiCard label="Cancelled / no-show" value={t.cancelled + t.noShow} sub={`${t.noShow} no-show`} icon={<CalendarX className="h-4 w-4" />} tone="slate" href={`/site-visits?view=cancelled${q ? `&${q}` : ""}`} />
        <KpiCard label="Still scheduled" value={t.open} icon={<Repeat className="h-4 w-4" />} tone="amber" href={`/site-visits?view=upcoming`} />
        <KpiCard label="Visit → booking" value={pct(r.conversion.bookedLeads, r.conversion.visitedLeads)} sub={`${r.conversion.bookedLeads} of ${r.conversion.visitedLeads} visited leads booked`} icon={<Handshake className="h-4 w-4" />} tone="accent" />
        <KpiCard label="Pending post-visit follow-ups" value={r.pendingPost} sub={r.overduePost ? `${r.overduePost} overdue` : "none overdue"} icon={<ListTodo className="h-4 w-4" />} tone={r.overduePost ? "amber" : "navy"} href="/follow-ups?view=all" />
      </div>
      {r.completedNoFollowUp > 0 && <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{r.completedNoFollowUp} completed visit(s) have no follow-up recorded.</p>}
      {t.scheduled === 0 ? <EmptyState title="No visits in this period" /> : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 [&>*]:min-w-0">
          <Card title="Completed visits by project">
            {t.completed === 0 ? <p className="py-6 text-center text-sm text-slate-500">No completed visits in this period yet.</p> : (
              <CountBarChart data={r.projects.map((p) => ({ id: p.id, name: p.label, completed: p.completed }))} labelKey="name" valueKey="completed" valueLabel="Completed visits" hrefPrefix="/site-visits?view=completed&project=" hrefKey="id" />
            )}
            <ChartTable head={["Project", "Scheduled", "Completed", "Cancelled", "No show", "Still scheduled", "Booked after visit"]}
              rows={r.projects.map((p) => [p.label, p.scheduled, p.completed, p.cancelled, p.noShow, p.open, p.booked])} />
          </Card>
          <Card title="Coordinator-wise visits" bodyClass="p-0">
            <Table className="rounded-none border-0 shadow-none">
              <THead><tr><Th>Coordinator</Th><Th className="text-right">Scheduled</Th><Th className="text-right">Completed</Th><Th className="text-right">Completion</Th><Th className="text-right">No show</Th><Th className="text-right">Booked</Th></tr></THead>
              <TBody>
                {r.coordinators.map((c) => (
                  <Tr key={c.id ?? "none"}>
                    <Td><Link href={list(`&coordinator=${c.id ?? "none"}`)} className="text-navy-700 hover:underline">{c.label}</Link></Td>
                    <Td className="text-right tabular-nums">{c.scheduled}</Td><Td className="text-right tabular-nums">{c.completed}</Td>
                    <Td className="text-right tabular-nums">{pct(c.completed, c.scheduled - c.open)}</Td><Td className="text-right tabular-nums">{c.noShow}</Td><Td className="text-right tabular-nums">{c.booked}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Card>
          <Card title="Interest after completed visits">
            {t.completed === 0 ? <p className="py-6 text-center text-sm text-slate-500">Interest is recorded when a visit is completed.</p> : <CountBarChart data={r.interest.map((i) => ({ key: i.key, name: i.label, count: i.count }))} labelKey="name" valueKey="count" valueLabel="Visits" hrefPrefix="/site-visits?view=completed&interest=" hrefKey="key" />}
            <ChartTable head={["Interest", "Visits"]} rows={r.interest.map((i) => [i.label, i.count])} />
          </Card>
        </div>
      )}
    </>
  );
}
