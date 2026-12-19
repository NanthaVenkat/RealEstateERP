import Link from "next/link";
import { Megaphone, Plus, Radio, Target, Users, Wallet } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { CAMPAIGN_PLATFORMS, CAMPAIGN_STATUSES, PLATFORM_LABEL, costPer, listCampaigns } from "@/lib/services/campaigns";
import { getDashboard } from "@/lib/services/dashboard";
import { projectOptions } from "@/lib/services/projects";
import { userOptions } from "@/lib/services/users";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { KpiCard } from "@/components/kpi-card";
import { fmtDate, fmtINR, fmtINRCompact, fmtNum, humanize } from "@/lib/format";

export const metadata = { title: "Marketing & Campaigns" };
type SP = Record<string, string | undefined>;

export default async function MarketingPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("marketing");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [{ rows, total }, projects, users, d] = await Promise.all([listCampaigns({ ...sp, skip, take }), projectOptions(), userOptions(), getDashboard({ range: "all", project: sp.project })]);
  const m = d.marketing;
  const filtered = !!(sp.q || sp.status || sp.platform || sp.project || sp.owner || sp.archived);
  return (
    <>
      <PageHeader title="Marketing & Campaigns" description="Campaigns, budgets, actual spend and the leads they generate."
        actions={<>
          {can(user.role, "marketing", "export") && <ExportLink report="campaigns" sp={sp} />}
          <LinkButton href="/marketing/meta" variant="secondary">Meta Ads</LinkButton>
          {can(user.role, "marketing", "create") && <LinkButton href="/marketing/new" variant="accent"><Plus className="h-4 w-4" />New campaign</LinkButton>}
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Live campaigns" value={fmtNum(m.live)} sub={`${m.paused} paused · ${m.ended} ended`} href="/marketing?status=LIVE" icon={<Radio className="h-4 w-4" />} tone="green" />
        <KpiCard label="Approved budget (running)" value={fmtINRCompact(m.approved)} sub="Live, paused and scheduled" icon={<Wallet className="h-4 w-4" />} />
        <KpiCard label="Remaining budget" value={fmtINRCompact(m.remaining)} sub="Allocated − spend to date" icon={<Wallet className="h-4 w-4" />} tone={m.remaining < 0 ? "amber" : "navy"} />
        <KpiCard label="Total spend" value={fmtINRCompact(m.spend)} sub="All time" icon={<Megaphone className="h-4 w-4" />} tone="accent" />
        <KpiCard label="Campaign leads" value={fmtNum(m.leads)} sub={`${fmtNum(m.qualified)} qualified`} href="/leads?campaign=any" icon={<Users className="h-4 w-4" />} />
        <KpiCard label="Cost per lead" value={m.cpl == null ? "—" : fmtINR(m.cpl)} sub={m.cpql == null ? "No qualified leads yet" : `${fmtINR(m.cpql)} per qualified lead`} icon={<Target className="h-4 w-4" />} tone="purple" />
      </div>
      <FilterBar base="/marketing" q={sp.q} placeholder="Search campaign name, ID or ad platform ID" hasFilters={filtered}>
        <FilterSelect name="status" value={sp.status} all="All statuses" options={CAMPAIGN_STATUSES.map((s) => ({ value: s, label: humanize(s) }))} />
        <FilterSelect name="platform" value={sp.platform} all="All platforms" options={CAMPAIGN_PLATFORMS.map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <FilterSelect name="owner" value={sp.owner} all="All owners" options={users.map((u) => ({ value: u.id, label: u.name }))} />
        <FilterSelect name="archived" value={sp.archived} all="Current" options={[{ value: "1", label: "Archived" }]} />
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title={filtered ? "No campaigns match these filters" : "No campaigns yet"} description={filtered ? undefined : "Register a Facebook or Instagram campaign, link the projects it promotes and record its spend."}
          action={!filtered && can(user.role, "marketing", "create") && <LinkButton href="/marketing/new" variant="accent">New campaign</LinkButton>} />
      ) : (
        <Table>
          <THead><tr><Th>Campaign</Th><Th>Platform</Th><Th>Projects</Th><Th>Period</Th><Th className="text-right">Budget</Th><Th className="text-right">Spend</Th><Th className="text-right">Leads</Th><Th className="text-right">CPL</Th><Th>Status</Th></tr></THead>
          <TBody>
            {rows.map((c) => {
              const budget = c.allocatedBudget ?? c.approvedBudget;
              const over = budget != null && c.metrics.spend > Number(budget);
              const cpl = costPer(c.metrics.spend, c.metrics.leads);
              return (
                <Tr key={c.id}>
                  <Td><Link href={`/marketing/${c.id}`} className="font-medium text-navy-800 hover:underline">{c.name}</Link><p className="font-mono text-xs text-slate-500">{c.code}{c.owner && <span className="font-sans"> · {c.owner.name}</span>}</p></Td>
                  <Td>{PLATFORM_LABEL[c.platform]}</Td>
                  <Td className="max-w-[220px] text-xs">{c.projects.length === 0 ? <span className="text-slate-400">—</span> : c.projects.map((p) => p.project.name).join(", ")}</Td>
                  <Td className="whitespace-nowrap text-xs">{fmtDate(c.startDate, true)} → {c.endDate ? fmtDate(c.endDate, true) : "open"}</Td>
                  <Td className="text-right tabular-nums">{fmtINR(budget)}</Td>
                  <Td className={`text-right tabular-nums ${over ? "font-medium text-red-600" : ""}`}>{fmtINR(c.metrics.spend)}</Td>
                  <Td className="text-right tabular-nums"><Link href={`/leads?campaign=${c.id}`} className="hover:underline">{fmtNum(c.metrics.leads)}</Link></Td>
                  <Td className="text-right tabular-nums">{cpl == null ? "—" : fmtINR(cpl)}</Td>
                  <Td><StatusBadge value={c.status} /></Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination base="/marketing" sp={sp} total={total} page={page} />
    </>
  );
}
