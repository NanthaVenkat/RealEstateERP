import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { listAutomationRuns, listRules, RULES } from "@/lib/services/automation";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Pagination, pageParams } from "@/components/pagination";
import { FilterSelect } from "@/components/filter-bar";
import { EmptyState } from "@/components/empty-state";
import { fmtDateTime } from "@/lib/format";
import { SettingsSubnav } from "../subnav";
import { RuleForm, RunAllButton } from "./rule-form";

export const metadata = { title: "Automation" };
type SP = Record<string, string | undefined>;

export default async function AutomationPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("settings");
  const canEdit = can(user.role, "settings", "edit");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [rules, runs, users] = await Promise.all([
    listRules(),
    listAutomationRuns(sp.rule || undefined, skip, take),
    prisma.user.findMany({ where: { isActive: true, isSystem: false }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }),
  ]);
  const title = new Map(RULES.map((r) => [r.key, r.title]));
  const groups = ["Leads", "Alerts", "Meta Ads"] as const;
  return (
    <>
      <PageHeader title="Settings" description="Your account and system preferences. All dates and times are shown in India Standard Time (IST)." />
      <SettingsSubnav active="/settings/automation" />
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-slate-600">
          Rules run inside the ERP every 15 minutes and act as <b>BBIT Automation</b>, so every change shows in lead history and the audit log.
          Alerts appear in each recipient&apos;s bell and on the <Link href="/notifications" className="text-navy-700 hover:underline">notifications</Link> page, once per item.
          No messages are sent to customers.
        </p>
        {canEdit && <RunAllButton />}
      </div>
      {groups.map((g) => (
        <section key={g} className="mb-6">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">{g}</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {rules.filter((r) => r.group === g).map((r) => (
              <Card key={r.key} title={<span className="flex items-center gap-2">{r.title} <Badge tone={r.enabled ? "green" : "gray"}>{r.enabled ? "On" : "Off"}</Badge></span>}>
                <p className="mb-3 text-sm text-slate-600">{r.description}</p>
                {r.enabledAt && (r.key === "AUTO_ASSIGN" || r.key === "FIRST_FOLLOW_UP") && <p className="mb-3 text-xs text-slate-500">Acts on leads captured since {fmtDateTime(r.enabledAt)}.</p>}
                <RuleForm rule={{ key: r.key, title: r.title, enabled: r.enabled, params: r.params }} users={users} canEdit={canEdit} />
                <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">
                  {r.lastRun ? <>Last run {fmtDateTime(r.lastRun.startedAt)} · <StatusBadge value={r.lastRun.status} /> {r.lastRun.summary ?? r.lastRun.error}</> : "Not run yet."}
                </p>
              </Card>
            ))}
          </div>
        </section>
      ))}
      <Card title="Run history" bodyClass="p-0">
        <div className="p-4 pb-0">
          <form method="get" action="/settings/automation" className="flex flex-wrap items-center gap-2">
            <FilterSelect name="rule" value={sp.rule} all="All rules" options={RULES.map((r) => ({ value: r.key, label: r.title }))} />
            <button className="h-9 rounded-md bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800">Apply</button>
          </form>
        </div>
        {runs.rows.length === 0 ? <div className="p-4"><EmptyState title="No runs yet" description="Runs appear here once a rule is switched on or run by hand." /></div> : (
          <Table>
            <THead><Tr><Th>Started</Th><Th>Rule</Th><Th>How</Th><Th>Status</Th><Th className="text-right">Checked</Th><Th className="text-right">Actions</Th><Th>Result</Th></Tr></THead>
            <TBody>
              {runs.rows.map((x) => (
                <Tr key={x.id}>
                  <Td className="whitespace-nowrap">{fmtDateTime(x.startedAt)}</Td>
                  <Td>{title.get(x.rule) ?? x.rule}</Td>
                  <Td className="text-xs text-slate-500">{x.trigger === "MANUAL" ? `By hand${x.startedBy ? ` (${x.startedBy.name})` : ""}` : x.trigger === "WEBHOOK" ? "New lead" : "Scheduled"}</Td>
                  <Td><StatusBadge value={x.status} /></Td>
                  <Td className="text-right tabular-nums">{x.checked}</Td>
                  <Td className="text-right tabular-nums">{x.actions}</Td>
                  <Td className="max-w-md text-xs text-slate-600">{x.error ? <span className="text-red-700">{x.error}</span> : x.summary}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        <div className="p-4"><Pagination base="/settings/automation" sp={sp} total={runs.total} page={page} /></div>
      </Card>
    </>
  );
}
