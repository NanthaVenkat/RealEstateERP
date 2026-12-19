import Link from "next/link";
import { Handshake, CalendarCheck, ListTodo, AlertTriangle, BadgePercent, Boxes, Building2, CalendarClock, CheckCircle2, Hand, Home, Inbox, MapPinned, Megaphone, PhoneCall, Radio, ShieldCheck, Tag, Target, UserX, Users, Wallet, XCircle } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { getDashboard, type DashFilters } from "@/lib/services/dashboard";
import { developerOptions } from "@/lib/services/developers";
import { projectCities, projectOptions } from "@/lib/services/projects";
import { PRESETS } from "@/lib/date-range";
import { KpiCard } from "@/components/kpi-card";
import { Card } from "@/components/ui/card";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { CountBarChart, StatusStackChart } from "@/components/charts/charts";
import { ChartTable } from "@/components/charts/chart-table";
import { STATUS_SERIES } from "@/lib/status-colors";
import { fmtINR, fmtINRCompact, fmtNum, humanize } from "@/lib/format";
import { campaignOptions, PLATFORM_LABEL } from "@/lib/services/campaigns";
import { userOptions } from "@/lib/services/users";
import { LEAD_SOURCES, LEAD_STATUSES, SOURCE_LABEL, STATUS_LABEL } from "@/lib/lead-vocab";
import { StatusBadge } from "@/components/ui/badge";
import { AGEING_BUCKETS } from "@/lib/finance-vocab";

export const metadata = { title: "Dashboard" };


export default async function Dashboard({ searchParams }: { searchParams: Promise<DashFilters> }) {
  await requirePage("dashboard");
  const f = await searchParams;
  const [d, developers, projects, cities, campaigns, users] = await Promise.all([getDashboard(f), developerOptions(), projectOptions(f.developer), projectCities(), campaignOptions(), userOptions()]);

  // Carry dimension filters into drill-down links.
  const dims = (extra: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams();
    if (f.developer) q.set("developer", f.developer);
    if (f.project) q.set("project", f.project);
    if (f.city) q.set("city", f.city);
    for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `?${s}` : "";
  };
  const unitDims = (status?: string) => {
    const q = new URLSearchParams(dims().slice(1));
    if (f.ptype) q.set("type", f.ptype);
    if (status) q.set("status", status);
    const s = q.toString();
    return `/inventory${s ? `?${s}` : ""}`;
  };
  // Lead drill-downs carry every dashboard filter, including the period (by received date).
  const leadQ = (extra: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams();
    const map: Record<string, string | undefined> = { developer: f.developer, project: f.project, city: f.city, ptype: f.ptype, campaign: f.campaign, source: f.source, assignee: f.owner, status: f.lstatus, range: d.range.preset, from: f.from, to: f.to, ...extra };
    for (const [k, v] of Object.entries(map)) if (v) q.set(k, v);
    return `/leads?${q.toString()}`;
  };
  const L = d.leads, M = d.marketing, C = d.crm, S = d.sales, F = d.finance;
  // Booking drill-downs carry the dimension filters and the period (by booking date).
  const bookQ = (view: string, extra: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams({ view });
    const map: Record<string, string | undefined> = { developer: f.developer, project: f.project, city: f.city, ptype: f.ptype, owner: f.owner, range: d.range.preset, from: f.from, to: f.to, ...extra };
    for (const [k, v] of Object.entries(map)) if (v) q.set(k, v);
    return `/bookings?${q}`;
  };
  const finQ = (path: string, extra: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams();
    const map: Record<string, string | undefined> = { developer: f.developer, project: f.project, range: d.range.preset, from: f.from, to: f.to, ...extra };
    for (const [k, v] of Object.entries(map)) if (v) q.set(k, v);
    const qs = q.toString();
    return `${path}${qs ? `?${qs}` : ""}`;
  };
  const fuQ = (view: string) => `/follow-ups?view=${view}${f.owner ? `&assignee=${f.owner}` : ""}${f.project ? `&project=${f.project}` : ""}`;
  const svQ = (view: string) => `/site-visits?view=${view}${f.owner ? `&coordinator=${f.owner}` : ""}${f.project ? `&project=${f.project}` : ""}`;
  const pct = (v: number | null) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
  const funnel = [
    { key: "", label: "Leads received", count: L.total },
    { key: "contacted", label: "Contacted", count: L.stages.contacted },
    { key: "qualified", label: "Qualified", count: L.stages.qualified },
    { key: "visitScheduled", label: "Visit scheduled", count: L.stages.visitScheduled },
    { key: "visited", label: "Site visit done", count: L.stages.visited },
    { key: "booked", label: "Booked", count: L.stages.booked },
  ];
  const sel = "h-9 rounded-md border border-slate-300 bg-white px-2 pr-8 text-sm focus:border-navy-500 focus:outline-none";

  return (
    <>
      <div className="mb-5 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-navy-950">Management dashboard</h1>
          <p className="text-sm text-slate-500">Organisation-wide · {d.settings.organisationName}</p>
        </div>
        <p className="text-xs text-slate-500">Period: <span className="font-medium text-navy-800">{d.range.label}</span></p>
      </div>

      <form method="get" className="mb-6 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-card">
        <select name="range" defaultValue={d.range.preset} className={sel} aria-label="Date range">{PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <input type="date" name="from" defaultValue={f.from} aria-label="From (custom range)" className={sel} />
        <input type="date" name="to" defaultValue={f.to} aria-label="To (custom range)" className={sel} />
        <select name="developer" defaultValue={f.developer ?? ""} className={sel} aria-label="Developer"><option value="">All developers</option>{developers.map((x) => <option key={x.id} value={x.id}>{x.companyName}</option>)}</select>
        <select name="project" defaultValue={f.project ?? ""} className={sel} aria-label="Project"><option value="">All projects</option>{projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select name="city" defaultValue={f.city ?? ""} className={sel} aria-label="Location"><option value="">All locations</option>{cities.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        <select name="ptype" defaultValue={f.ptype ?? ""} className={sel} aria-label="Property type"><option value="">All property types</option><option value="APARTMENT">Apartments</option><option value="PLOT">Plots</option><option value="VILLA">Villas</option></select>
        <select name="campaign" defaultValue={f.campaign ?? ""} className={sel} aria-label="Campaign"><option value="">All campaigns</option>{campaigns.map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}</select>
        <select name="source" defaultValue={f.source ?? ""} className={sel} aria-label="Lead source"><option value="">All sources</option>{LEAD_SOURCES.map((x) => <option key={x} value={x}>{SOURCE_LABEL[x]}</option>)}</select>
        <select name="owner" defaultValue={f.owner ?? ""} className={sel} aria-label="Employee"><option value="">All employees</option><option value="none">Unassigned</option>{users.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select name="lstatus" defaultValue={f.lstatus ?? ""} className={sel} aria-label="Lead status"><option value="">All lead statuses</option><option value="open">Open leads</option><option value="closed">Closed leads</option>{LEAD_STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}</select>
        <button className="h-9 rounded-md bg-navy-800 px-4 text-sm font-medium text-white hover:bg-navy-900">Apply</button>
        <Link href="/" className="h-9 rounded-md px-3 text-sm leading-9 text-slate-600 hover:bg-slate-100">Reset</Link>
        <p className="w-full text-[11px] text-slate-400">Lead KPIs count enquiries received in the period. Campaign, source, employee and lead-status filters apply to the marketing and lead sections.</p>
      </form>

      <section className="mb-6">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Business overview</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <KpiCard label="Real estate developers" value={fmtNum(d.portfolio.devTotal)} href={`/developers${dims()}`} icon={<Building2 className="h-4 w-4" />} />
          <KpiCard label="Active developers" value={fmtNum(d.portfolio.devActive)} href={`/developers${dims({ status: "ACTIVE" })}`} icon={<CheckCircle2 className="h-4 w-4" />} tone="green" />
          <KpiCard label="Total projects" value={fmtNum(d.portfolio.projTotal)} href={`/projects${dims()}`} icon={<MapPinned className="h-4 w-4" />} />
          <KpiCard label="Active projects" value={fmtNum(d.portfolio.projActive)} href={`/projects${dims({ status: "ACTIVE" })}`} icon={<CheckCircle2 className="h-4 w-4" />} tone="green" />
          <KpiCard label="Available units" value={fmtNum(d.units.AVAILABLE)} sub={`of ${fmtNum(d.units.TOTAL)} units`} href={unitDims("AVAILABLE")} icon={<Home className="h-4 w-4" />} tone="navy" />
          <KpiCard label="Booked units" value={fmtNum(d.units.BOOKED)} href={unitDims("BOOKED")} icon={<Tag className="h-4 w-4" />} tone="accent" />
          <KpiCard label="Sold units" value={fmtNum(d.units.SOLD)} href={unitDims("SOLD")} icon={<BadgePercent className="h-4 w-4" />} tone="purple" />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          <KpiCard label="Units on hold / blocked" value={fmtNum(d.units.ON_HOLD)} href={unitDims("ON_HOLD")} icon={<Hand className="h-4 w-4" />} tone="amber" />
          <KpiCard label="Withdrawn / not for sale" value={fmtNum(d.units.WITHDRAWN)} href={unitDims("WITHDRAWN")} icon={<XCircle className="h-4 w-4" />} tone="slate" />
          <KpiCard label={`Projects not verified in ${d.settings.verificationStaleDays} days`} value={fmtNum(d.portfolio.projStale)} href={`/projects${dims({ stale: "1" })}`} icon={<ShieldCheck className="h-4 w-4" />} tone={d.portfolio.projStale ? "amber" : "green"} />
          <KpiCard label="Projects without commission rule" value={fmtNum(d.portfolio.noRule)} href="/commission" icon={<AlertTriangle className="h-4 w-4" />} tone={d.portfolio.noRule ? "amber" : "green"}
            sub={d.portfolio.expiring ? <Link href={`/developers?expiring=1`} className="text-accent-700 hover:underline">{d.portfolio.expiring} agreement(s) expiring soon</Link> : "No agreements expiring soon"} />
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Sales overview · bookings dated in {d.range.label.toLowerCase()}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <KpiCard label="Confirmed sales" value={fmtNum(S.confirmed)} icon={<Handshake className="h-4 w-4" />} tone="accent" href={bookQ("active")} sub="Confirmed + registered bookings" />
          <KpiCard label="Sales value" value={fmtINRCompact(S.saleValue)} href={bookQ("active")} />
          <KpiCard label="Expected commission" value={fmtINRCompact(S.expected)} icon={<BadgePercent className="h-4 w-4" />} href={bookQ("active")} />
          <KpiCard label="Conversion rate" value={pct(S.conversion)} sub={`${fmtNum(S.confirmed)} sales / ${fmtNum(L.total)} leads received`} href={leadQ({ status: "BOOKED" })} />
          <KpiCard label="Awaiting confirmation" value={fmtNum(S.initiated)} tone={S.initiated ? "amber" : "slate"} href={bookQ("INITIATED")} />
          <KpiCard label="Cancelled bookings" value={fmtNum(S.cancelled)} tone="slate" href={bookQ("CANCELLED")} sub="Kept in history, not counted" />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <Card title="Sales value by project">
            {S.perProject.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No confirmed sales in this period.</p> : (
              <>
                <CountBarChart data={S.perProject.slice(0, 10)} labelKey="name" valueKey="value" valueLabel="Sales value" money hrefPrefix={bookQ("active", { project: undefined }) + "&project="} hrefKey="id" />
                <ChartTable head={["Project", "Sales", "Sales value"]} rows={S.perProject.map((x) => [x.name, x.count, fmtINR(x.value)])} />
              </>
            )}
          </Card>
          <Card title="Sales value by developer">
            {S.perDeveloper.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No confirmed sales in this period.</p> : (
              <>
                <CountBarChart data={S.perDeveloper.slice(0, 10)} labelKey="name" valueKey="value" valueLabel="Sales value" money hrefPrefix={bookQ("active", { developer: undefined }) + "&developer="} hrefKey="id" />
                <ChartTable head={["Developer", "Sales", "Sales value"]} rows={S.perDeveloper.map((x) => [x.name, x.count, fmtINR(x.value)])} />
              </>
            )}
          </Card>
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Financial overview · {d.range.label.toLowerCase()} · outstanding as of today</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <KpiCard label="Commission expected" value={fmtINRCompact(F.expected)} href={bookQ("active")} />
          <KpiCard label="Commission invoiced" value={fmtINRCompact(F.invoiced)} href={finQ("/commission/invoices", { view: "all" })} />
          <KpiCard label="Commission received" value={fmtINRCompact(F.received)} tone="green" href={finQ("/commission/receipts")} />
          <KpiCard label="Outstanding" value={fmtINRCompact(F.outstanding)} tone="accent" icon={<Wallet className="h-4 w-4" />} sub={F.overdue > 0 ? `${fmtINRCompact(F.overdue)} overdue` : "Nothing overdue"} href={finQ("/commission/receivables", { range: undefined, from: undefined, to: undefined })} />
          <KpiCard label="Earned, not invoiced" value={fmtINRCompact(F.toInvoice)} tone={F.toInvoice > 0 ? "amber" : "slate"} href={finQ("/commission/invoices/new", { range: undefined, from: undefined, to: undefined, developer: undefined })} />
          <KpiCard label="Ad spend" value={fmtINRCompact(F.adSpend)} href={finQ("/reports/ad-spend")} />
          <KpiCard label="Operating expenses" value={fmtINRCompact(F.opex)} href={finQ("/finance/expenses", { view: "APPROVED", developer: undefined })} sub="Approved only" />
          <KpiCard label="Net income (cash)" value={<span className={F.net < 0 ? "text-red-700" : ""}>{fmtINRCompact(F.net)}</span>} href="/finance" sub="Received − ads − opex" />
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {AGEING_BUCKETS.map((b) => (
            <Link key={b.key} href={`/commission/invoices?view=${b.key === "notDue" ? "open" : "overdue"}${f.developer ? `&developer=${f.developer}` : ""}${f.project ? `&project=${f.project}` : ""}`}
              className={`rounded-full border px-3 py-1 ${b.key !== "notDue" && F.ageing[b.key] > 0 ? "border-red-200 bg-red-50 text-red-800" : "border-slate-200 bg-white text-slate-600"} hover:border-navy-300`}>
              {b.label}: <span className="font-medium tabular-nums">{fmtINR(F.ageing[b.key])}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Lead management · {d.range.label}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <KpiCard label="Leads received" value={fmtNum(L.total)} sub={`${fmtNum(L.today)} today`} href={leadQ()} icon={<Inbox className="h-4 w-4" />} />
          <KpiCard label="Fresh (not yet called)" value={fmtNum(L.byStatus.NEW + L.byStatus.CALLING_PENDING)} href={leadQ({ status: "CALLING_PENDING" })} icon={<PhoneCall className="h-4 w-4" />} tone="amber" />
          <KpiCard label="Unassigned open leads" value={fmtNum(L.unassigned)} href={leadQ({ assignee: "none", status: "open" })} icon={<UserX className="h-4 w-4" />} tone={L.unassigned ? "amber" : "green"} />
          <KpiCard label="Contacted" value={fmtNum(L.stages.contacted)} href={leadQ({ stage: "contacted" })} icon={<PhoneCall className="h-4 w-4" />} />
          <KpiCard label="Qualified" value={fmtNum(L.stages.qualified)} href={leadQ({ stage: "qualified" })} icon={<Target className="h-4 w-4" />} tone="green" />
          <KpiCard label="Booked / converted" value={fmtNum(L.stages.booked)} sub={`Conversion ${pct(L.conversion)}`} href={leadQ({ stage: "booked" })} icon={<Tag className="h-4 w-4" />} tone="accent" />
          <KpiCard label="Dropped / not interested" value={fmtNum(L.dropped)} href={leadQ({ status: "closed" })} icon={<XCircle className="h-4 w-4" />} tone="slate" />
        </div>
        <div className="mt-3 grid gap-4 xl:grid-cols-3">
          <Card title="Lead funnel">
            {L.total === 0 ? <p className="py-8 text-center text-sm text-slate-500">No leads received in this period.</p> : (
              <>
                <CountBarChart data={funnel} labelKey="label" valueKey="count" valueLabel="Leads" hrefPrefix={leadQ({ stage: undefined }) + "&stage="} hrefKey="key" />
                <ChartTable head={["Stage", "Leads", "% of received"]} rows={funnel.map((x) => [x.label, x.count, pct(L.total ? x.count / L.total : null)])} />
              </>
            )}
          </Card>
          <Card title="Leads by source">
            {L.bySource.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No leads in this period.</p> : (
              <>
                <CountBarChart data={L.bySource.map((x) => ({ ...x, label: SOURCE_LABEL[x.source] }))} labelKey="label" valueKey="count" valueLabel="Leads" hrefPrefix={leadQ({ source: undefined }) + "&source="} hrefKey="source" />
                <ChartTable head={["Source", "Leads"]} rows={L.bySource.map((x) => [SOURCE_LABEL[x.source], x.count])} />
              </>
            )}
          </Card>
          <Card title="Current lead status">
            {L.total === 0 ? <p className="py-8 text-center text-sm text-slate-500">No leads in this period.</p> : (
              <ul className="space-y-1.5 text-sm">
                {LEAD_STATUSES.filter((x) => L.byStatus[x] > 0).map((x) => (
                  <li key={x} className="flex items-center justify-between gap-2"><Link href={leadQ({ status: x })} className="hover:underline"><StatusBadge value={x} label={STATUS_LABEL[x]} /></Link><span className="tabular-nums text-navy-950">{fmtNum(L.byStatus[x])}</span></li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <Card title="Team performance" className="mt-4" bodyClass="p-0" action={<span className="text-xs text-slate-500">Open leads now · everything else in the period</span>}>
          {L.team.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">No lead activity by employees yet.</p> : (
            <Table className="rounded-none border-0 shadow-none">
              <THead><tr><Th>Employee</Th><Th className="text-right">Open leads owned</Th><Th className="text-right">Leads received</Th><Th className="text-right">Interactions logged</Th><Th className="text-right">Calls</Th><Th className="text-right">Connected</Th><Th className="text-right">Follow-ups done</Th><Th className="text-right">Visits completed</Th><Th className="text-right">Qualified</Th><Th className="text-right">Confirmed sales</Th><Th className="text-right">Sales value</Th></tr></THead>
              <TBody>
                {L.team.map((u) => (
                  <Tr key={u.id}>
                    <Td><Link href={leadQ({ assignee: u.id, status: "open", range: "all" })} className="font-medium text-navy-800 hover:underline">{u.name}</Link></Td>
                    <Td className="text-right tabular-nums">{fmtNum(u.open)}</Td><Td className="text-right tabular-nums">{fmtNum(u.received)}</Td><Td className="text-right tabular-nums">{fmtNum(u.activities)}</Td>
                    <Td className="text-right tabular-nums">{fmtNum(u.calls)}</Td><Td className="text-right tabular-nums">{fmtNum(u.connected)}</Td>
                    <Td className="text-right tabular-nums"><Link href={`/follow-ups?view=completed&assignee=${u.id}`} className="hover:underline">{fmtNum(u.followUps)}</Link></Td>
                    <Td className="text-right tabular-nums"><Link href={`/site-visits?view=completed&coordinator=${u.id}`} className="hover:underline">{fmtNum(u.visits)}</Link></Td>
                    <Td className="text-right tabular-nums">{fmtNum(u.qualified)}</Td>
                    <Td className="text-right tabular-nums"><Link href={bookQ("active", { owner: u.id })} className="hover:underline">{fmtNum(u.booked)}</Link></Td>
                    <Td className="text-right tabular-nums">{u.salesValue ? fmtINRCompact(u.salesValue) : "—"}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Follow-ups & site visits · queues as of now, outcomes in {d.range.label.toLowerCase()}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <KpiCard label="Follow-ups due today" value={fmtNum(C.followUps.dueToday)} href={fuQ("today")} icon={<CalendarClock className="h-4 w-4" />} tone="amber" />
          <KpiCard label="Overdue follow-ups" value={fmtNum(C.followUps.overdue)} href={fuQ("overdue")} icon={<AlertTriangle className="h-4 w-4" />} tone={C.followUps.overdue ? "accent" : "green"} />
          <KpiCard label="Unassigned follow-ups" value={fmtNum(C.followUps.unassigned)} href="/follow-ups?view=unassigned" icon={<UserX className="h-4 w-4" />} tone={C.followUps.unassigned ? "amber" : "green"} />
          <KpiCard label="Follow-ups completed" value={fmtNum(C.followUps.completed)} sub={`${fmtNum(C.followUps.missed)} missed`} href={fuQ("completed")} icon={<CheckCircle2 className="h-4 w-4" />} tone="green" />
          <KpiCard label="Site visits scheduled" value={fmtNum(C.visits.scheduled)} sub={`${fmtNum(C.visits.upcoming)} upcoming now`} href={svQ("upcoming")} icon={<CalendarCheck className="h-4 w-4" />} tone="purple" />
          <KpiCard label="Site visits completed" value={fmtNum(C.visits.completed)} sub={`${fmtNum(C.visits.cancelled + C.visits.noShow)} cancelled / no-show`} href={svQ("completed")} icon={<CalendarCheck className="h-4 w-4" />} tone="green" />
          <KpiCard label="Visit → booking" value={pct(C.visits.conversion)} sub={`${fmtNum(C.visits.bookedAfterVisit)} of ${fmtNum(C.visits.visitedLeads)} visited leads`} href="/site-visits/report" icon={<Tag className="h-4 w-4" />} tone="accent" />
          <KpiCard label="Pending post-visit follow-ups" value={fmtNum(C.visits.pendingPost)} sub={C.visits.awaiting ? `${fmtNum(C.visits.awaiting)} visits await an outcome` : undefined} href={svQ("overdue")} icon={<ListTodo className="h-4 w-4" />} tone={C.visits.awaiting ? "amber" : "navy"} />
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Marketing · {d.range.label}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <KpiCard label="Live campaigns" value={fmtNum(M.live)} sub={`${M.paused} paused · ${M.ended} ended`} href="/marketing?status=LIVE" icon={<Radio className="h-4 w-4" />} tone="green" />
          <KpiCard label="Approved budget (running)" value={fmtINRCompact(M.approved)} sub="Live, paused, scheduled" href="/marketing" icon={<Wallet className="h-4 w-4" />} />
          <KpiCard label="Remaining budget" value={fmtINRCompact(M.remaining)} sub="Allocated − spend to date" href="/marketing" icon={<Wallet className="h-4 w-4" />} tone={M.remaining < 0 ? "amber" : "navy"} />
          <KpiCard label="Ad spend in period" value={fmtINRCompact(M.spend)} href="/marketing" icon={<Megaphone className="h-4 w-4" />} tone="accent" />
          <KpiCard label="Campaign leads" value={fmtNum(M.leads)} sub={`${fmtNum(M.qualified)} qualified`} href={leadQ({ campaign: f.campaign ?? "any" })} icon={<Users className="h-4 w-4" />} />
          <KpiCard label="Cost per lead" value={M.cpl == null ? "—" : fmtINR(M.cpl)} sub={M.cpql == null ? "No qualified leads yet" : `${fmtINR(M.cpql)} per qualified`} icon={<Target className="h-4 w-4" />} tone="purple" />
          <KpiCard label="Cost per site visit" value={M.cpv == null ? "—" : fmtINR(M.cpv)} sub={`Conversion ${pct(M.conversion)}`} icon={<Target className="h-4 w-4" />} tone="slate" />
        </div>
        <Card title="Campaign performance" className="mt-4" bodyClass="p-0" action={<Link href="/marketing" className="text-xs text-navy-700 hover:underline">All campaigns</Link>}>
          {M.perCampaign.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">No campaign spend or leads in this period.</p> : (
            <Table className="rounded-none border-0 shadow-none">
              <THead><tr><Th>Campaign</Th><Th>Platform</Th><Th>Status</Th><Th className="text-right">Spend</Th><Th className="text-right">Leads</Th><Th className="text-right">Qualified</Th><Th className="text-right">Visits</Th><Th className="text-right">CPL</Th><Th className="text-right">Cost / qualified</Th></tr></THead>
              <TBody>
                {M.perCampaign.map((c) => (
                  <Tr key={c.id}>
                    <Td><Link href={`/marketing/${c.id}`} className="font-medium text-navy-800 hover:underline">{c.name}</Link><p className="font-mono text-xs text-slate-500">{c.code}</p></Td>
                    <Td className="text-xs">{PLATFORM_LABEL[c.platform]}</Td><Td><StatusBadge value={c.status} /></Td>
                    <Td className="text-right tabular-nums">{fmtINR(c.spend)}</Td><Td className="text-right tabular-nums"><Link href={leadQ({ campaign: c.id })} className="hover:underline">{fmtNum(c.leads)}</Link></Td>
                    <Td className="text-right tabular-nums">{fmtNum(c.qualified)}</Td><Td className="text-right tabular-nums">{fmtNum(c.visits)}</Td>
                    <Td className="text-right tabular-nums">{c.cpl == null ? "—" : fmtINR(c.cpl)}</Td><Td className="text-right tabular-nums">{c.cpql == null ? "—" : fmtINR(c.cpql)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Portfolio activity in period · {d.range.label}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <KpiCard label="Developers onboarded" value={fmtNum(d.period.newDevs)} icon={<Building2 className="h-4 w-4" />} />
          <KpiCard label="Projects registered" value={fmtNum(d.period.newProjects)} icon={<MapPinned className="h-4 w-4" />} />
          <KpiCard label="Units added" value={fmtNum(d.period.newUnits)} icon={<Boxes className="h-4 w-4" />} />
          <KpiCard label="Units put on hold" value={fmtNum(d.period.moves.ON_HOLD)} icon={<Hand className="h-4 w-4" />} tone="amber" />
          <KpiCard label="Units marked booked" value={fmtNum(d.period.moves.BOOKED)} icon={<Tag className="h-4 w-4" />} tone="accent" />
          <KpiCard label="Units marked sold" value={fmtNum(d.period.moves.SOLD)} icon={<BadgePercent className="h-4 w-4" />} tone="purple" />
        </div>
        <p className="mt-2 text-[11px] text-slate-400">Unit status changes are counted from the unit status history. Sales figures come from the Bookings & Sales register.</p>
      </section>

      <div className="mb-6 grid gap-4 xl:grid-cols-3">
        <Card title="Inventory status by project" className="xl:col-span-2" action={<Link href={unitDims()} className="text-xs text-navy-700 hover:underline">All units</Link>}>
          {d.inventoryByProject.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No units in the register for these filters.</p> : (
            <>
              <StatusStackChart data={d.inventoryByProject} labelKey="name" hrefPrefix="/inventory?project=" hrefKey="id" />
              <ChartTable head={["Project", ...STATUS_SERIES.map((s) => s.label), "Total"]}
                rows={d.inventoryByProject.map((r) => [r.name, ...STATUS_SERIES.map((s) => r[s.key]), r.total])} />
            </>
          )}
        </Card>
        <Card title="Inventory by property type">
          {d.inventoryByType.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No units yet.</p> : (
            <>
              <StatusStackChart data={d.inventoryByType.map((r) => ({ ...r, label: humanize(r.type) }))} labelKey="label" hrefPrefix="/inventory?type=" hrefKey="type" />
              <ChartTable head={["Type", ...STATUS_SERIES.map((s) => s.label), "Total"]} rows={d.inventoryByType.map((r) => [humanize(r.type), ...STATUS_SERIES.map((s) => r[s.key]), r.total])} />
            </>
          )}
        </Card>
        <Card title="Projects by city">
          {d.projByCity.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No projects yet.</p> : (
            <>
              <CountBarChart data={d.projByCity} labelKey="city" valueKey="count" valueLabel="Projects" hrefPrefix="/projects?city=" hrefKey="city" />
              <ChartTable head={["City", "Projects"]} rows={d.projByCity.map((r) => [r.city, r.count])} />
            </>
          )}
        </Card>
        <Card title="Developers by onboarding status">
          {d.devByStatus.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No developers yet.</p> : (
            <>
              <CountBarChart data={d.devByStatus.map((r) => ({ ...r, label: humanize(r.status) }))} labelKey="label" valueKey="count" valueLabel="Developers" hrefPrefix="/developers?status=" hrefKey="status" />
              <ChartTable head={["Status", "Developers"]} rows={d.devByStatus.map((r) => [humanize(r.status), r.count])} />
            </>
          )}
        </Card>
        <Card title="Inventory mix">
          {d.units.TOTAL === 0 ? <p className="py-8 text-center text-sm text-slate-500">No units yet.</p> : (
            <ul className="space-y-3">
              {STATUS_SERIES.map((s) => {
                const n = d.units[s.key];
                const pct = (n / d.units.TOTAL) * 100;
                return (
                  <li key={s.key}>
                    <Link href={unitDims(s.key)} className="group block">
                      <div className="mb-1 flex justify-between text-xs"><span className="flex items-center gap-1.5 text-slate-700"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.label}</span><span className="tabular-nums text-navy-950">{fmtNum(n)} · {pct.toFixed(1)}%</span></div>
                      <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full group-hover:opacity-80" style={{ width: `${pct}%`, background: s.color }} /></div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

    </>
  );
}

