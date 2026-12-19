import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { ALLOCATION_LABEL, PLATFORM_LABEL, costPer, getCampaign, istDate, rate } from "@/lib/services/campaigns";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { ConfirmAction } from "@/components/confirm-action";
import { fmtDate, fmtDateTime, fmtINR, fmtNum, toInputDate, humanize } from "@/lib/format";
import { archiveCampaignAction } from "../actions";
import { SpendPanel } from "./spend-panel";

export const metadata = { title: "Campaign" };
const pct = (v: number | null) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);

export default async function CampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("marketing");
  const { id } = await params;
  const c = await getCampaign(id).catch(() => null);
  if (!c) notFound();
  const m = c.metrics;
  const canEdit = can(user.role, "marketing", "edit") && !c.isArchived;
  const budget = c.allocatedBudget ?? c.approvedBudget;
  const used = budget != null && Number(budget) > 0 ? Math.min(100, (m.spend / Number(budget)) * 100) : null;
  const lastSpend = c.spend.reduce<Date | null>((a, s) => (!a || s.updatedAt > a ? s.updatedAt : a), null);

  return (
    <>
      <PageHeader
        title={c.name}
        crumbs={[["Marketing & Campaigns", "/marketing"], [c.code]]}
        description={<span className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{c.code}</span><StatusBadge value={c.status} /><Badge tone="blue">{PLATFORM_LABEL[c.platform]}</Badge>{c.isArchived && <Badge tone="red">Archived</Badge>}</span>}
        actions={<>
          {canEdit && <LinkButton href={`/marketing/${id}/edit`} variant="secondary"><Pencil className="h-4 w-4" />Edit</LinkButton>}
          {can(user.role, "marketing", "delete") && (
            <ConfirmAction action={archiveCampaignAction} fields={{ id, archived: String(!c.isArchived) }} size="md" danger={!c.isArchived}
              label={c.isArchived ? "Restore" : "Archive"} title={c.isArchived ? "Restore campaign?" : "Archive campaign?"}
              message={c.isArchived ? "The campaign will appear in active lists again." : "Archived campaigns are hidden from lists and cannot be edited. Spend and leads are kept. A live campaign must be paused or completed first."}
              confirmLabel={c.isArchived ? "Restore" : "Archive"} />
          )}
          {can(user.role, "leads", "create") && !c.isArchived && <LinkButton href={`/leads/new?campaign=${id}`} variant="accent"><Plus className="h-4 w-4" />Add lead</LinkButton>}
        </>}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        {[
          ["Spend to date", fmtINR(m.spend)],
          ["Remaining budget", c.remaining == null ? "—" : fmtINR(c.remaining)],
          ["Leads", fmtNum(m.leads)],
          ["Qualified", fmtNum(m.qualified)],
          ["Site visits", fmtNum(m.visits)],
          ["Cost per lead", costPer(m.spend, m.leads) == null ? "—" : fmtINR(costPer(m.spend, m.leads))],
          ["Cost per qualified", costPer(m.spend, m.qualified) == null ? "—" : fmtINR(costPer(m.spend, m.qualified))],
          ["Conversion", pct(rate(m.bookings, m.leads))],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-slate-200 bg-white p-3 shadow-card">
            <p className="text-xs text-slate-500">{k}</p>
            <p className={`mt-1 text-lg font-semibold tabular-nums ${k === "Remaining budget" && c.remaining != null && c.remaining < 0 ? "text-red-600" : "text-navy-950"}`}>{v}</p>
          </div>
        ))}
      </div>
      {c.remaining != null && c.remaining < 0 && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">Spend exceeds the {c.allocatedBudget ? "allocated" : "approved"} budget by {fmtINR(-c.remaining)}.</div>}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Projects & spend allocation" bodyClass="p-0">
            <p className="px-5 pt-4 text-xs text-slate-500">Method: <span className="font-medium text-navy-800">{ALLOCATION_LABEL[c.allocationMethod]}</span>. Leads are counted by the project each customer enquired about.</p>
            {c.projectRows.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">No projects linked. All spend is reported at campaign level.</p> : (
              <Table className="mt-3 rounded-none border-0 shadow-none">
                <THead><tr><Th>Project</Th><Th className="text-right">Share</Th><Th className="text-right">Attributed spend</Th><Th className="text-right">Leads</Th><Th className="text-right">Qualified</Th><Th className="text-right">CPL</Th></tr></THead>
                <TBody>
                  {c.projectRows.map((p) => (
                    <Tr key={p.id}>
                      <Td><Link href={`/projects/${p.id}`} className="font-medium text-navy-800 hover:underline">{p.name}</Link><p className="text-xs text-slate-500">{p.locality}, {p.city}</p></Td>
                      <Td className="text-right tabular-nums">{p.share == null ? "Shared" : pct(p.share)}</Td>
                      <Td className="text-right tabular-nums">{p.spend == null ? "—" : fmtINR(p.spend)}</Td>
                      <Td className="text-right tabular-nums"><Link href={`/leads?campaign=${id}&project=${p.id}`} className="hover:underline">{fmtNum(p.leads)}</Link></Td>
                      <Td className="text-right tabular-nums">{fmtNum(p.qualified)}</Td>
                      <Td className="text-right tabular-nums">{p.cpl == null ? "—" : fmtINR(p.cpl)}</Td>
                    </Tr>
                  ))}
                  <Tr className="bg-slate-50">
                    <Td className="text-xs text-slate-500">Unallocated / shared spend{c.otherLeads ? ` · ${c.otherLeads} lead(s) for other or no project` : ""}</Td>
                    <Td /><Td className="text-right tabular-nums text-slate-600">{fmtINR(c.unallocatedSpend)}</Td><Td className="text-right tabular-nums text-slate-600">{c.otherLeads ? fmtNum(c.otherLeads) : ""}</Td><Td /><Td />
                  </Tr>
                </TBody>
              </Table>
            )}
          </Card>
          <Card title="Daily spend" action={<span className="text-xs text-slate-500">{lastSpend ? `Last updated ${fmtDateTime(lastSpend)}` : ""}</span>}>
            <SpendPanel campaignId={id} canEdit={canEdit} today={toInputDate(istDate())}
              rows={c.spend.map((s) => ({
                id: s.id, date: toInputDate(s.spendDate), dateLabel: fmtDate(s.spendDate, true), amount: s.amount.toString(), amountLabel: fmtINR(s.amount),
                impressions: s.impressions, reach: s.reach, clicks: s.clicks, source: s.source, notes: s.notes, by: s.recordedBy?.name ?? "System", updated: fmtDateTime(s.updatedAt),
              }))} />
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Details">
            <DescList items={[
              ["Owner", c.owner?.name],
              ["Placement", c.placement],
              ["Objective", c.objective],
              ["Period", `${fmtDate(c.startDate, true)} → ${c.endDate ? fmtDate(c.endDate, true) : "open"}`],
              ["Approved budget", fmtINR(c.approvedBudget)],
              ["Allocated budget", fmtINR(c.allocatedBudget)],
              ["Meta campaign", c.externalId ? `${c.externalId}${c.externalName ? ` "${c.externalName}"` : ""}${c.externalStatus ? ` · ${humanize(c.externalStatus)}` : ""}${c.externalSyncedAt ? ` · synced ${fmtDateTime(c.externalSyncedAt)}` : " · not synced yet"}` : "Not linked"],
              ["Created", `${fmtDateTime(c.createdAt)}${c.createdBy ? ` by ${c.createdBy.name}` : ""}`],
            ]} />
            {used != null && (
              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Budget used</span><span className="tabular-nums">{used.toFixed(0)}%</span></div>
                <div className="h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${used >= 100 ? "bg-red-500" : used >= 85 ? "bg-amber-500" : "bg-navy-600"}`} style={{ width: `${used}%` }} /></div>
              </div>
            )}
            {c.notes && <p className="mt-4 whitespace-pre-wrap border-t border-slate-100 pt-3 text-sm text-slate-700">{c.notes}</p>}
          </Card>
          <Card title="Leads from this campaign" action={<Link href={`/leads?campaign=${id}`} className="text-xs text-navy-700 hover:underline">View all</Link>}>
            <ul className="space-y-2 text-sm">
              {([["All leads", m.leads, ""], ["Qualified", m.qualified, "&stage=qualified"], ["Site visit completed", m.visits, "&stage=visited"], ["Booked", m.bookings, "&stage=booked"]] as const).map(([k, v, q]) => (
                <li key={k} className="flex justify-between"><Link href={`/leads?campaign=${id}${q}`} className="text-navy-700 hover:underline">{k}</Link><span className="tabular-nums">{fmtNum(v)}</span></li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
