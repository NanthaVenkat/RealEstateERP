import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageCircle, Phone, Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getCustomer } from "@/lib/services/leads";
import { CLOSED_STATUSES, PRIORITY_LABEL, RESPONSE_LABEL, SOURCE_LABEL, STATUS_LABEL, VISIT_STATUS_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { fmtDateTime } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { Timeline } from "../../timeline";
import { EditCustomer } from "./customer-form";

export const metadata = { title: "Customer" };

export default async function CustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("leads");
  const { id } = await params;
  const c = await getCustomer(id).catch(() => null);
  if (!c) notFound();
  const open = c.leads.filter((l) => !CLOSED_STATUSES.includes(l.status));
  const owners = [...new Set(open.map((l) => l.assignee?.name).filter(Boolean))];
  type Rel = { id: string; name: string; notes: string[] };
  const rel = new Map<string, Rel>();
  const add = (p: { id: string; name: string } | null, note: string) => { if (!p) return; const x = rel.get(p.id) ?? { id: p.id, name: p.name, notes: [] }; x.notes.push(note); rel.set(p.id, x); };
  for (const l of c.leads) {
    add(l.project, `Enquired (${l.code})`);
    for (const s of l.suggestions) add(s.project, `Shared: ${RESPONSE_LABEL[s.response]}`);
    for (const v of l.siteVisits) add(v.project, `Visit ${v.code}: ${VISIT_STATUS_LABEL[v.status]}`);
  }
  const related = [...rel.values()];
  return (
    <>
      <PageHeader title={c.name} crumbs={[["Leads (CRM)", "/leads"], ["Customers", "/leads/customers"], [c.code]]}
        description={<span className="flex flex-wrap items-center gap-3 text-xs"><span className="font-mono">{c.code}</span><span>{c.leads.length} enquiries · {open.length} open</span>{owners.length > 0 && <span>Owner: {owners.join(", ")}</span>}</span>}
        actions={<>
          {can(user.role, "leads", "edit") && <EditCustomer c={c} />}
          {can(user.role, "leads", "create") && <LinkButton href={`/leads/new?customer=${c.id}`} variant="accent"><Plus className="h-4 w-4" />New enquiry</LinkButton>}
        </>} />
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title={`Enquiries (${c.leads.length})`} bodyClass="p-0">
            <Table className="rounded-none border-0 shadow-none">
              <THead><tr><Th>Lead</Th><Th>Project</Th><Th>Source</Th><Th>Owner</Th><Th>Status</Th><Th>Next follow-up</Th><Th>Received</Th></tr></THead>
              <TBody>
                {c.leads.map((l) => (
                  <Tr key={l.id}>
                    <Td><Link href={`/leads/${l.id}`} className="font-mono text-xs font-medium text-navy-800 hover:underline">{l.code}</Link>{l.priority && <div><StatusBadge value={l.priority} label={PRIORITY_LABEL[l.priority]} /></div>}</Td>
                    <Td>{l.project ? <Link href={`/projects/${l.project.id}`} className="hover:underline">{l.project.name}</Link> : <span className="text-slate-400">No project</span>}</Td>
                    <Td className="text-xs">{SOURCE_LABEL[l.source]}{l.campaign && <p className="text-slate-500">{l.campaign.name}</p>}</Td>
                    <Td className="text-xs">{l.assignee?.name ?? "Unassigned"}</Td>
                    <Td><StatusBadge value={l.status} label={STATUS_LABEL[l.status]} /></Td>
                    <Td className="text-xs">{l.followUps[0] ? <><p>{fmtDateTime(l.followUps[0].dueAt)}</p><p className="text-slate-500">{l.followUps[0].action} · {l.followUps[0].assignee?.name ?? "Unassigned"}</p></> : CLOSED_STATUSES.includes(l.status) ? "—" : <span className="text-amber-700">None scheduled</span>}</Td>
                    <Td className="text-xs text-slate-500">{fmtDateTime(l.receivedAt)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Card>
          <Card title="Complete case history" action={<span className="text-xs text-slate-500">All enquiries, newest first</span>}><Timeline items={c.activities} showLead /></Card>
        </div>
        <Card title="Profile" className="h-fit">
          <div className="flex flex-wrap gap-2">
            <a href={`tel:${c.mobile}`} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-navy-800 hover:bg-slate-50"><Phone className="h-3.5 w-3.5" />{fmtMobile(c.mobile)}</a>
            <a href={`https://wa.me/${c.mobile.replace("+", "")}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-emerald-700 hover:bg-slate-50"><MessageCircle className="h-3.5 w-3.5" />WhatsApp</a>
          </div>
          <dl className="mt-3 space-y-2 text-sm">
            <div><dt className="text-xs text-slate-500">Alternate number</dt><dd>{c.altMobile ? fmtMobile(c.altMobile) : "—"}</dd></div>
            <div><dt className="text-xs text-slate-500">Email</dt><dd className="break-words">{c.email ?? "—"}</dd></div>
            <div><dt className="text-xs text-slate-500">City</dt><dd>{c.city ?? "—"}</dd></div>
            <div><dt className="text-xs text-slate-500">Related projects</dt><dd>{related.length ? (
              <ul className="mt-1 space-y-1.5">{related.map((p) => <li key={p.id}><Link href={`/projects/${p.id}`} className="text-navy-700 hover:underline">{p.name}</Link><p className="text-xs text-slate-500">{[...new Set(p.notes)].join(" · ")}</p></li>)}</ul>
            ) : "—"}</dd></div>
            <div><dt className="text-xs text-slate-500">Customer since</dt><dd>{fmtDateTime(c.createdAt)}{c.createdBy ? ` by ${c.createdBy.name}` : ""}</dd></div>
          </dl>
        </Card>
      </div>
    </>
  );
}
