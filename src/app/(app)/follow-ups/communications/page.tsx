import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { listCommunications, listTemplates } from "@/lib/services/communications";
import { userOptions } from "@/lib/services/users";
import { resolveRange } from "@/lib/date-range";
import { ACTIVITY_LABEL, COMMUNICATION_TYPES, MESSAGE_OUTCOME_LABEL, OUTCOME_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { RangeFilter, selectClass } from "@/components/range-filter";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { fmtDateTime } from "@/lib/format";
import { FollowUpsSubnav } from "../subnav";

export const metadata = { title: "Communication log" };
type SP = Record<string, string | undefined>;

export default async function CommunicationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePage("followups");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const preset = sp.range ?? "last30";
  const [{ rows, total, byType }, users, templates] = await Promise.all([
    listCommunications({ ...sp, preset, skip, take }), userOptions(), listTemplates(),
  ]);
  const range = resolveRange(preset, sp.from, sp.to);
  return (
    <>
      <PageHeader title="Follow-ups" description="Manual communication log: every call, WhatsApp message, email and meeting recorded against a customer. Entries are permanent." />
      <FollowUpsSubnav active="/follow-ups/communications" />
      <RangeFilter base="/follow-ups/communications" preset={range.preset} from={sp.from} to={sp.to} label={range.label}>
        <input name="q" defaultValue={sp.q} placeholder="Search customer, lead ID, text" className={`${selectClass} w-56`} aria-label="Search" />
        <select name="type" defaultValue={sp.type ?? ""} className={selectClass} aria-label="Type"><option value="">All types</option>{COMMUNICATION_TYPES.map((t) => <option key={t} value={t}>{ACTIVITY_LABEL[t]}</option>)}</select>
        <select name="author" defaultValue={sp.author ?? ""} className={selectClass} aria-label="Recorded by"><option value="">Anyone</option><option value="me">Me</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <select name="template" defaultValue={sp.template ?? ""} className={selectClass} aria-label="Template"><option value="">Any template</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
      </RangeFilter>
      <div className="mb-3 flex flex-wrap gap-2 text-xs">
        {COMMUNICATION_TYPES.map((t) => <Badge key={t} tone={byType[t] ? "blue" : "gray"}>{ACTIVITY_LABEL[t]}: {byType[t] ?? 0}</Badge>)}
      </div>
      {rows.length === 0 ? <EmptyState title="No communication recorded for these filters" /> : (
        <Table>
          <THead><tr><Th>When</Th><Th>Type</Th><Th>Customer</Th><Th>Details</Th><Th>Recorded by</Th></tr></THead>
          <TBody>
            {rows.map((a) => (
              <Tr key={a.id}>
                <Td className="whitespace-nowrap text-xs">{fmtDateTime(a.occurredAt)}</Td>
                <Td><div className="flex flex-col items-start gap-1"><Badge tone={a.type.startsWith("WHATSAPP") ? "green" : "blue"}>{ACTIVITY_LABEL[a.type]}</Badge>
                  {a.callOutcome && <span className="text-xs text-slate-500">{OUTCOME_LABEL[a.callOutcome]}</span>}
                  {a.messageOutcome && <span className="text-xs text-slate-500">{MESSAGE_OUTCOME_LABEL[a.messageOutcome]}</span>}</div></Td>
                <Td><Link href={`/leads/${a.lead.id}`} className="font-medium text-navy-700 hover:underline">{a.lead.customer.name}</Link><div className="font-mono text-xs text-slate-400">{a.lead.code}</div></Td>
                <Td className="max-w-md text-xs">
                  {a.templateName && <p className="font-medium text-slate-700">Template: {a.templateName}</p>}
                  {a.project && <p className="text-slate-500">Project: {a.project.name}</p>}
                  {a.body && <p className="line-clamp-3 whitespace-pre-wrap text-slate-700">{a.body}</p>}
                  {a.customerResponse && <p className="text-slate-500">Response: {a.customerResponse}</p>}
                </Td>
                <Td className="text-xs">{a.author?.name ?? "System"}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination base="/follow-ups/communications" sp={sp} total={total} page={page} />
    </>
  );
}
