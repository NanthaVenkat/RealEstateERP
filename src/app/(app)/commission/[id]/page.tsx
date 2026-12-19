import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getRule } from "@/lib/services/commission";
import { commissionValue } from "@/lib/services/commission-format";
import { plain } from "@/lib/serialize";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { Alert, Field, Input, Textarea } from "@/components/ui/form";
import { StatusBadge } from "@/components/ui/badge";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { DocumentsPanel } from "@/components/documents-panel";
import { ConfirmAction } from "@/components/confirm-action";
import { fmtDate, fmtDateTime, humanize } from "@/lib/format";
import { RuleForm } from "../rule-form";
import { endRuleAction, reviseRuleAction } from "../actions";

export default async function RuleDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ revise?: string }> }) {
  const user = await requirePage("commission");
  const { id } = await params;
  const sp = await searchParams;
  const r = await getRule(id).catch(() => null);
  if (!r) notFound();
  const canEdit = can(user.role, "commission", "edit") && r.status === "ACTIVE";
  return (
    <>
      <PageHeader title={`${r.code} · ${r.project.name}`} crumbs={[["Commission", "/commission"], [r.code]]}
        description={<span className="flex items-center gap-2"><StatusBadge value={r.status} /><span>Version {r.version}</span></span>}
        actions={canEdit && <>
          <Link href={`/commission/${id}?revise=1#revise`} className="inline-flex h-9 items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-navy-800 hover:bg-slate-50">Revise terms</Link>
          <ConfirmAction action={endRuleAction} fields={{ id }} size="md" danger label="End rule" title="End this commission rule?" confirmLabel="End rule"
            message="Bookings after the end date will have no applicable commission until a new rule is created. Terms stay on record.">
            <Field label="Last effective date" name="endDate"><Input id="endDate" name="endDate" type="date" required /></Field>
            <Field label="Reason" name="reason"><Textarea id="reason" name="reason" rows={2} required /></Field>
          </ConfirmAction>
        </>} />
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Terms">
            <DescList items={[
              ["Project", <Link key="p" href={`/projects/${r.project.id}`} className="text-navy-700 hover:underline">{r.project.name} ({r.project.code})</Link>],
              ["Developer", r.project.developer.companyName],
              ["Applicable unit type", r.applicablePropertyType ? humanize(r.applicablePropertyType) : "All units"],
              ["Commission", <span key="c" className="font-semibold">{commissionValue(r)}</span>],
              ["Trigger", `${humanize(r.trigger)}${r.triggerNotes ? ` — ${r.triggerNotes}` : ""}`],
              ["Payment due", r.paymentDueDays != null ? `${r.paymentDueDays} days` : "—"],
              ["Effective from", fmtDate(r.effectiveFrom, true)],
              ["Effective to", r.effectiveTo ? fmtDate(r.effectiveTo, true) : "Open-ended"],
              ["Applicable category", r.applicableCategory],
              ["Payment terms", r.paymentTerms],
              ["Revision reason", r.revisionReason],
              ["Created", `${fmtDateTime(r.createdAt)}${r.createdBy ? ` by ${r.createdBy.name}` : ""}`],
            ]} />
            {r.notes && <p className="mt-4 text-sm text-slate-600">{r.notes}</p>}
          </Card>
          {canEdit && sp.revise && (
            <div id="revise">
              <h2 className="mb-2 text-sm font-semibold text-navy-900">Revise terms (creates version {r.version + 1})</h2>
              <RuleForm mode="revise" action={reviseRuleAction} revising={plain(r)} cancelHref={`/commission/${id}`} />
            </div>
          )}
          <DocumentsPanel ownerType="commission" ownerId={id} path={`/commission/${id}`} canEdit={can(user.role, "commission", "edit")} title="Agreement & approvals" kinds={["AGREEMENT", "APPROVAL", "OTHER"]}
            docs={r.documents.map((x) => ({ id: x.id, kind: x.kind, fileName: x.fileName, sizeBytes: x.sizeBytes, uploadedAt: fmtDateTime(x.uploadedAt), uploadedBy: x.uploadedBy?.name ?? null }))} />
        </div>
        <Card title="Version history" bodyClass="p-0" className="h-fit">
          <Table className="rounded-none border-0 shadow-none">
            <THead><tr><Th>Ver.</Th><Th>Terms</Th><Th>Period</Th></tr></THead>
            <TBody>
              {r.history.map((h) => (
                <Tr key={h.id} className={h.id === r.id ? "bg-accent-50/50" : ""}>
                  <Td><Link href={`/commission/${h.id}`} className="font-mono text-xs text-navy-800 hover:underline">v{h.version}</Link><div className="mt-1"><StatusBadge value={h.status} /></div></Td>
                  <Td className="text-xs">{commissionValue(h)}<p className="text-slate-500">{humanize(h.trigger)}</p></Td>
                  <Td className="whitespace-nowrap text-xs">{fmtDate(h.effectiveFrom, true)}<br />→ {h.effectiveTo ? fmtDate(h.effectiveTo, true) : "open"}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </Card>
      </div>
    </>
  );
}
