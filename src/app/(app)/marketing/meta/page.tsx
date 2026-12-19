import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { loadMeta } from "@/lib/services/integrations";
import { listMetaCampaigns, listSyncRuns, type MetaCampaign } from "@/lib/services/meta-ads";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/form";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Pagination, pageParams } from "@/components/pagination";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { LinkButton } from "@/components/ui/button";
import { fmtDate, fmtDateTime, fmtINR, humanize, istToday, toInputDate } from "@/lib/format";
import { LinkForm, SyncForm, UnlinkButton } from "./meta-forms";

export const metadata = { title: "Meta Ads" };
type SP = Record<string, string | undefined>;

export default async function MetaAdsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("marketing");
  const canEdit = can(user.role, "marketing", "edit");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const m = await loadMeta();
  const enabled = !!m.row?.enabled;
  const [linked, runs, failedLeads, erpCampaigns] = await Promise.all([
    prisma.campaign.findMany({ where: { externalId: { not: null } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, externalId: true, externalName: true, externalStatus: true, externalSyncedAt: true, isArchived: true } }),
    listSyncRuns(undefined, skip, take),
    prisma.webhookEvent.count({ where: { provider: "META", kind: "leadgen", status: "FAILED" } }),
    prisma.campaign.findMany({ where: { isArchived: false }, orderBy: { code: "desc" }, select: { id: true, code: true, name: true, externalId: true } }),
  ]);
  const since = new Date(istToday().getTime() - 29 * 86_400_000);
  const synced30 = await prisma.campaignSpend.aggregate({ where: { source: "SYNC", spendDate: { gte: since } }, _sum: { amount: true } });
  const lastSpend = await prisma.syncRun.findFirst({ where: { kind: "META_SPEND" }, orderBy: { startedAt: "desc" } });

  let metaCampaigns: (MetaCampaign & { erp: { id: string; code: string; name: string } | null })[] | null = null;
  let metaError: string | null = null;
  if (enabled) {
    try { metaCampaigns = await listMetaCampaigns(); } catch (e) { metaError = e instanceof Error ? e.message : "Could not read campaigns from Meta."; }
  }
  const today = istToday();
  const from = new Date(today.getTime() - ((m.config.syncDays ?? 7) - 1) * 86_400_000);
  const options = erpCampaigns.map((c) => ({ id: c.id, label: `${c.code} · ${c.name}${c.externalId ? " (linked)" : ""}` }));

  return (
    <>
      <PageHeader title="Meta Ads" crumbs={[["Marketing & Campaigns", "/marketing"], ["Meta Ads"]]}
        description="Spend and performance synced from the Meta ad account, campaign links and Lead Ads capture."
        actions={<LinkButton href={failedLeads ? "/marketing/meta/leads?view=FAILED" : "/marketing/meta/leads"} variant="secondary">Lead Ads{failedLeads ? ` (${failedLeads} need attention)` : ""}</LinkButton>} />
      {!enabled && (
        <div className="mb-5">
          <Alert kind="info">
            The Meta Ads integration is switched off{m.row ? "" : " and not set up"}, so nothing is synced. Spend can still be entered or imported on each campaign.{" "}
            {can(user.role, "settings", "edit") ? <Link href="/settings/integrations" className="font-medium underline">Set it up in Settings → Integrations</Link> : "A Super Admin can set it up in Settings → Integrations."}
          </Alert>
        </div>
      )}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Integration" value={enabled ? "On" : "Off"} sub={m.row?.accountName ?? (m.config.adAccountId ? `act_${m.config.adAccountId}` : "Not configured")} href={can(user.role, "settings", "view") ? "/settings/integrations" : undefined} />
        <KpiCard label="Linked campaigns" value={String(linked.filter((c) => !c.isArchived).length)} sub="ERP campaigns synced from Meta" href="#links" />
        <KpiCard label="Synced spend, last 30 days" value={fmtINR(Number(synced30._sum.amount ?? 0))} sub="From Meta; replaces manual entries" href="/reports/ad-spend?range=last30" />
        <KpiCard label="Last spend sync" value={lastSpend ? humanize(lastSpend.status) : "Never"} sub={lastSpend ? fmtDateTime(lastSpend.startedAt) : enabled ? "Runs daily" : "—"} href="#history" />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card title="Campaign links" className="scroll-mt-4" bodyClass="p-0">
            <div id="links" />
            {metaError && <div className="p-4"><Alert>{metaError}</Alert></div>}
            {metaCampaigns ? (
              metaCampaigns.length === 0 ? <div className="p-4"><EmptyState title="No campaigns in the ad account" /></div> : (
                <Table>
                  <THead><Tr><Th>Meta campaign</Th><Th>Delivery</Th><Th>Linked ERP campaign</Th></Tr></THead>
                  <TBody>
                    {metaCampaigns.map((c) => (
                      <Tr key={c.id}>
                        <Td><p className="font-medium text-navy-900">{c.name}</p><p className="text-xs text-slate-500">{c.id}{c.objective ? ` · ${humanize(c.objective)}` : ""}{c.start_time ? ` · from ${fmtDate(c.start_time)}` : ""}</p></Td>
                        <Td>{c.effective_status ? <StatusBadge value={c.effective_status} label={humanize(c.effective_status)} /> : "—"}</Td>
                        <Td>{canEdit ? <LinkForm externalId={c.id} current={c.erp?.id ?? null} options={options} /> : c.erp ? <Link href={`/marketing/${c.erp.id}`} className="text-navy-700 hover:underline">{c.erp.code}</Link> : "—"}</Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              )
            ) : !metaError && (
              <p className="p-4 text-sm text-slate-600">Meta campaigns are listed here when the integration is on. You can also enter a Meta campaign ID on a campaign&apos;s edit page.</p>
            )}
            {linked.length > 0 && (
              <div className="border-t border-slate-100 p-4">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Linked in the ERP</p>
                <ul className="space-y-1.5 text-sm">
                  {linked.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-2">
                      <Link href={`/marketing/${c.id}`} className="font-medium text-navy-700 hover:underline">{c.code}</Link> {c.name}
                      <span className="text-xs text-slate-500">→ Meta {c.externalId}{c.externalName ? ` "${c.externalName}"` : ""}</span>
                      {c.externalStatus && <StatusBadge value={c.externalStatus} label={humanize(c.externalStatus)} />}
                      {c.isArchived && <Badge>Archived</Badge>}
                      <span className="text-xs text-slate-400">{c.externalSyncedAt ? `synced ${fmtDateTime(c.externalSyncedAt)}` : "not synced yet"}</span>
                      {canEdit && !c.isArchived && <UnlinkButton campaignId={c.id} code={c.code} />}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
          <Card title="Sync history" bodyClass="p-0">
            <div id="history" />
            {runs.rows.length === 0 ? <div className="p-4"><EmptyState title="No syncs yet" /></div> : (
              <Table>
                <THead><Tr><Th>Started</Th><Th>What</Th><Th>How</Th><Th>Status</Th><Th>Period</Th><Th className="text-right">Read</Th><Th className="text-right">Stored</Th><Th>Notes</Th></Tr></THead>
                <TBody>
                  {runs.rows.map((r) => (
                    <Tr key={r.id}>
                      <Td className="whitespace-nowrap">{fmtDateTime(r.startedAt)}</Td>
                      <Td>{r.kind === "META_SPEND" ? "Spend" : "Leads"}</Td>
                      <Td className="text-xs text-slate-500">{r.trigger === "MANUAL" ? `By hand${r.startedBy && r.startedBy.name !== "BBIT Automation" ? ` (${r.startedBy.name})` : ""}` : "Scheduled"}</Td>
                      <Td><StatusBadge value={r.status} /></Td>
                      <Td className="whitespace-nowrap text-xs">{r.rangeFrom ? `${fmtDate(r.rangeFrom, true)} – ${fmtDate(r.rangeTo, true)}` : "—"}</Td>
                      <Td className="text-right tabular-nums">{r.rowsRead}</Td>
                      <Td className="text-right tabular-nums">{r.rowsWritten}</Td>
                      <Td className="max-w-sm text-xs text-slate-600">{r.error ? <span className="text-red-700">{r.error}</span> : r.summary && typeof r.summary === "object" && "note" in r.summary ? String((r.summary as { note: string }).note) : ""}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
            <div className="p-4"><Pagination base="/marketing/meta" sp={sp} total={runs.total} page={page} /></div>
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Sync spend now">
            {enabled && canEdit ? <SyncForm from={toInputDate(from)} to={toInputDate(today)} /> : <p className="text-sm text-slate-600">{enabled ? "You can view syncs but not start them." : "Available when the integration is on."}</p>}
            <p className="mt-3 text-xs text-slate-500">
              The daily sync re-reads the last {m.config.syncDays} day(s) after {String(m.config.syncHourIst).padStart(2, "0")}:00 IST. Each day Meta reports replaces that day&apos;s manual or imported
              figure in every report; manual entries are kept as history. Days with no delivery are stored as ₹0.
            </p>
          </Card>
          <Card title="Which numbers come from where">
            <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700">
              <li><b>Spend, impressions, reach, clicks</b>: Meta (synced) or manual/import.</li>
              <li><b>Leads, qualified, visits, bookings</b>: always counted from ERP lead records, so CPL matches the CRM.</li>
              <li><b>Meta-reported leads</b> are stored per day for comparison only.</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
