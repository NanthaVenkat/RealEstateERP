import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Phone } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getVisit } from "@/lib/services/site-visits";
import { userOptions } from "@/lib/services/users";
import { FOLLOW_UP_STATUS_LABEL, INTEREST_LABEL, STATUS_LABEL, VISIT_STATUS_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { VisitControls } from "@/components/crm/forms";
import { DocumentsPanel } from "@/components/documents-panel";
import { fmtDateTime } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { Timeline } from "../../leads/timeline";

export const metadata = { title: "Site visit" };

export default async function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("siteVisits");
  const { id } = await params;
  const v = await getVisit(id).catch(() => null);
  if (!v) notFound();
  const users = await userOptions();
  const canEdit = can(user.role, "siteVisits", "edit");
  return (
    <>
      <PageHeader
        title={`${v.code} · ${v.project.name}`}
        crumbs={[["Site visits", "/site-visits"], [v.code]]}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge value={v.status} label={VISIT_STATUS_LABEL[v.status]} />{v.interestLevel && <StatusBadge value={v.interestLevel} label={`Interest: ${INTEREST_LABEL[v.interestLevel]}`} />}<span className="text-xs">{fmtDateTime(v.scheduledAt)}</span></span>}
      />
      {v.rescheduledTo && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Rescheduled to <Link href={`/site-visits/${v.rescheduledTo.id}`} className="font-medium underline">{v.rescheduledTo.code}</Link> on {fmtDateTime(v.rescheduledTo.scheduledAt)} ({VISIT_STATUS_LABEL[v.rescheduledTo.status].toLowerCase()}).
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {canEdit && v.status === "SCHEDULED" && (
            <Card title="Record what happened">
              <VisitControls id={v.id} code={v.code} users={users} defaultAssigneeId={v.lead.assigneeId} started={v.scheduledAt <= new Date()} follow />
            </Card>
          )}
          {v.status === "COMPLETED" && (
            <Card title="Visit outcome">
              <DescList items={[
                ["Visited at", fmtDateTime(v.visitedAt)],
                ["Interest level", v.interestLevel ? INTEREST_LABEL[v.interestLevel] : null],
                ["Customer response", v.feedback],
                ["Objections", v.objections],
                ["Preferred unit", v.preferredUnit],
                ["Evidence note", v.evidenceNote],
                ["Recorded by", v.closedBy ? `${v.closedBy.name}, ${fmtDateTime(v.closedAt)}` : null],
              ]} />
            </Card>
          )}
          {(v.status === "CANCELLED" || v.status === "NO_SHOW" || v.status === "RESCHEDULED") && (
            <Card title={VISIT_STATUS_LABEL[v.status]}><p className="text-sm text-slate-700">{v.closeReason}</p><p className="mt-1 text-xs text-slate-500">{v.closedBy?.name ?? "System"} · {fmtDateTime(v.closedAt)}</p></Card>
          )}
          <Card title={`Follow-ups from this visit (${v.followUps.length})`}>
            {v.followUps.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : (
              <ul className="space-y-2 text-sm">
                {v.followUps.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs text-slate-500">{f.code}</span><StatusBadge value={f.status} label={FOLLOW_UP_STATUS_LABEL[f.status]} /><span>{f.action}</span><span className="text-xs text-slate-500">{fmtDateTime(f.dueAt)} · {f.assignee?.name ?? "Unassigned"}</span></li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs"><Link href={`/leads/${v.lead.id}`} className="text-navy-700 hover:underline">Manage on the lead page →</Link></p>
          </Card>
          <Card title="Visit history"><Timeline items={v.activities.map((a) => ({ ...a, project: null }))} /></Card>
        </div>
        <div className="space-y-4">
          <Card title="Customer">
            <p className="text-sm font-medium text-navy-900"><Link href={`/leads/${v.lead.id}`} className="hover:underline">{v.lead.customer.name}</Link> <span className="font-mono text-xs text-slate-500">{v.lead.code}</span></p>
            <p className="mt-1"><StatusBadge value={v.lead.status} label={STATUS_LABEL[v.lead.status]} /></p>
            <a href={`tel:${v.lead.customer.mobile}`} className="mt-2 inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-navy-800 hover:bg-slate-50"><Phone className="h-3.5 w-3.5" />{fmtMobile(v.lead.customer.mobile)}</a>
          </Card>
          <Card title="Visit">
            <DescList items={[
              ["Project", <Link key="p" href={`/projects/${v.project.id}`} className="text-navy-700 hover:underline">{v.project.name}</Link>],
              ["Developer", v.project.developer.companyName],
              ["Location", <span key="l">{v.project.locality}, {v.project.city} <a href={v.project.mapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-navy-700 hover:underline"><ExternalLink className="h-3 w-3" />Map</a></span>],
              ["Unit / plot", v.unit ? `${v.unit.unitNumber} (${v.unit.status.toLowerCase().replace("_", " ")})` : null],
              ["Scheduled", fmtDateTime(v.scheduledAt)],
              ["Coordinator", v.coordinator?.name ?? null],
              ["Notes", v.notes],
              ["Rescheduled from", v.rescheduledFrom ? <Link key="r" href={`/site-visits/${v.rescheduledFrom.id}`} className="text-navy-700 hover:underline">{v.rescheduledFrom.code} ({fmtDateTime(v.rescheduledFrom.scheduledAt)})</Link> : null],
              ["Created", `${fmtDateTime(v.createdAt)}${v.createdBy ? ` by ${v.createdBy.name}` : ""}`],
            ]} />
          </Card>
          <DocumentsPanel ownerType="siteVisit" ownerId={v.id} path={`/site-visits/${v.id}`} title="Evidence"
            docs={v.documents.map((d) => ({ id: d.id, kind: d.kind, fileName: d.fileName, sizeBytes: d.sizeBytes, uploadedAt: fmtDateTime(d.uploadedAt), uploadedBy: d.uploadedBy?.name ?? null }))}
            kinds={["VISIT_EVIDENCE", "IMAGE", "OTHER"]} canEdit={canEdit} />
        </div>
      </div>
    </>
  );
}
