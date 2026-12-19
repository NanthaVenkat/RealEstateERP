import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageCircle, Pencil, Phone, UserRound } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getLead } from "@/lib/services/leads";
import { projectOptions } from "@/lib/services/projects";
import { userOptions } from "@/lib/services/users";
import { CLOSED_STATUSES, PRIORITY_LABEL, PURPOSE_LABEL, SOURCE_LABEL, STATUS_LABEL, TIMELINE_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { fmtDateTime, fmtINR, fmtMoney, humanize } from "@/lib/format";
import { BOOKING_STATUS_LABEL, SALE_STATUSES } from "@/lib/finance-vocab";
import { fmtMobile } from "@/lib/phone";
import { Timeline } from "../timeline";
import { ActivityForm, AssignForm, StatusForm } from "./lead-panels";
import { FollowUpCard, MatchingCard, VisitsCard } from "./crm-cards";
import { WhatsAppComposer } from "@/components/crm/whatsapp-composer";
import { listTemplates, templateVars } from "@/lib/services/communications";
import { matchProjects, requirementFromLead } from "@/lib/services/matching";
import { prisma } from "@/lib/db";
import type { TemplateVars } from "@/lib/lead-vocab";

export const metadata = { title: "Lead" };

export default async function LeadDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("leads");
  const { id } = await params;
  const l = await getLead(id).catch(() => null);
  if (!l) notFound();
  const liveSale = l.bookings.find((b) => SALE_STATUSES.includes(b.status));
  const canEdit = can(user.role, "leads", "edit");
  const canMatch = can(user.role, "matching", "view");
  const [projects, users, templates, baseVars] = await Promise.all([
    projectOptions(), userOptions(), canEdit ? listTemplates({ activeOnly: true }) : Promise.resolve([]), templateVars(id, user.name, null),
  ]);
  // Matching preview: only when the lead states something to match on.
  const hasReq = !!(l.propertyType || l.budgetMax || l.budgetMin || l.preferredArea || l.preferredCity || l.bhk || l.plotSize);
  let top = null;
  if (canMatch && hasReq) {
    const { req } = await requirementFromLead(id);
    const anchor = l.project ? await prisma.project.findUnique({ where: { id: l.project.id }, select: { name: true, latitude: true, longitude: true } }) : null;
    const r = await matchProjects(req, anchor?.latitude != null && anchor.longitude != null ? { lat: anchor.latitude, lng: anchor.longitude, label: anchor.name } : null).catch(() => null);
    top = r ? r.matches.map((m) => ({ project: m.project, category: m.category, distanceKm: m.distanceKm, priceFrom: m.priceFrom, matchingUnits: m.matchingUnits, stale: m.stale })) : null;
  }
  // Placeholder values per project the customer is engaged with (enquiry, shared, visited).
  const relatedIds = [...new Set([l.projectId, ...l.suggestions.map((x) => x.projectId), ...l.siteVisits.map((v) => v.projectId)].filter((x): x is string => !!x))];
  const related = relatedIds.length ? await prisma.project.findMany({ where: { id: { in: relatedIds } }, select: { id: true, name: true, locality: true, city: true, developer: { select: { companyName: true, displayName: true } } } }) : [];
  const projectVars: Record<string, TemplateVars> = Object.fromEntries(related.map((p) => {
    const visit = l.siteVisits.find((v) => v.projectId === p.id && v.status === "SCHEDULED");
    return [p.id, { project_name: p.name, project_location: `${p.locality}, ${p.city}`, developer_name: p.developer.displayName || p.developer.companyName, ...(visit ? { visit_date: fmtDateTime(visit.scheduledAt) } : {}) }];
  }));
  const { project_name: _pn, project_location: _pl, developer_name: _dn, ...leadVars } = baseVars;
  void _pn; void _pl; void _dn;
  const pending = l.followUps.find((f) => f.status === "PENDING") ?? null;
  const userOpts = users.map((u) => ({ id: u.id, name: u.name }));
  const relatedOpts = related.map((p) => ({ id: p.id, name: p.name }));
  const budget = l.budgetMin || l.budgetMax ? `${l.budgetMin ? fmtINR(l.budgetMin) : "…"} – ${l.budgetMax ? fmtINR(l.budgetMax) : "…"}` : null;
  const wa = l.customer.mobile.replace("+", "");
  const legacy = l.legacyData as Record<string, string> | null;

  return (
    <>
      <PageHeader
        title={l.customer.name}
        crumbs={[["Leads (CRM)", "/leads"], [l.code]]}
        description={<span className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{l.code}</span><StatusBadge value={l.status} label={STATUS_LABEL[l.status]} />{l.priority && <StatusBadge value={l.priority} label={PRIORITY_LABEL[l.priority]} />}<span className="text-xs">{l.project?.name ?? "No project yet"} · {l.assignee ? `Owner: ${l.assignee.name}` : "Unassigned"}</span></span>}
        actions={<>
          <LinkButton href={`/leads/customers/${l.customer.id}`} variant="secondary"><UserRound className="h-4 w-4" />Customer profile</LinkButton>
          {canEdit && <LinkButton href={`/leads/${id}/edit`} variant="secondary"><Pencil className="h-4 w-4" />Edit enquiry</LinkButton>}
        </>}
      />
      {l.duplicatesA.length > 0 && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Possible duplicate under review: {l.duplicatesA.map((d) => d.reason).join(" ")} <Link href="/leads/duplicates" className="underline">Review</Link>
        </div>
      )}
      {CLOSED_STATUSES.includes(l.status) && l.closeReason && <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">Closed as {STATUS_LABEL[l.status]}: {l.closeReason}</div>}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {canEdit && <Card title="Log interaction"><ActivityForm leadId={id} status={l.status} projects={projects.map((p) => ({ id: p.id, name: p.name }))} defaultProjectId={l.projectId} users={userOpts} assigneeId={l.assigneeId} pending={pending ? { code: pending.code, due: fmtDateTime(pending.dueAt) } : null} /></Card>}
          {canEdit && (
            <Card title="Send WhatsApp (manual)">
              <WhatsAppComposer leadId={id} waNumber={wa} templates={templates.map((t) => ({ id: t.id, name: t.name, category: t.category, language: t.language, body: t.body }))}
                baseVars={leadVars} projectVars={projectVars} projects={relatedOpts} defaultProjectId={l.projectId} users={userOpts} defaultAssigneeId={l.assigneeId} pendingCode={pending?.code ?? null} />
            </Card>
          )}
          <Card title={`Case history (${l.activities.length})`}><Timeline items={l.activities} /></Card>
        </div>
        <div className="space-y-4">
          <Card title="Customer">
            <p className="text-sm font-medium text-navy-900"><Link href={`/leads/customers/${l.customer.id}`} className="hover:underline">{l.customer.name}</Link> <span className="font-mono text-xs text-slate-500">{l.customer.code}</span></p>
            <div className="mt-2 flex flex-wrap gap-2">
              <a href={`tel:${l.customer.mobile}`} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-navy-800 hover:bg-slate-50"><Phone className="h-3.5 w-3.5" />{fmtMobile(l.customer.mobile)}</a>
              <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-emerald-700 hover:bg-slate-50"><MessageCircle className="h-3.5 w-3.5" />WhatsApp</a>
            </div>
            <dl className="mt-3 space-y-1 text-xs text-slate-600">
              {l.customer.altMobile && <div>Alt: {fmtMobile(l.customer.altMobile)}</div>}
              {l.customer.email && <div>{l.customer.email}</div>}
              {l.customer.city && <div>{l.customer.city}</div>}
            </dl>
            {l.customer.leads.length > 0 && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <p className="mb-1 text-xs font-medium text-slate-500">Other enquiries ({l.customer.leads.length})</p>
                <ul className="space-y-1 text-xs">
                  {l.customer.leads.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-2"><Link href={`/leads/${o.id}`} className="text-navy-700 hover:underline">{o.code} · {o.project?.name ?? "No project"}</Link><StatusBadge value={o.status} label={STATUS_LABEL[o.status]} /></li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
          <FollowUpCard leadId={id} status={l.status} followUps={l.followUps} users={userOpts} assigneeId={l.assigneeId} canEdit={can(user.role, "followups", "edit") && canEdit} />
          <VisitsCard leadId={id} status={l.status} visits={l.siteVisits} projects={projects.map((p) => ({ id: p.id, name: p.name }))} users={userOpts} assigneeId={l.assigneeId}
            defaultProjectId={l.projectId} canCreate={can(user.role, "siteVisits", "create")} canEdit={can(user.role, "siteVisits", "edit")} />
          <Card title={`Bookings (${l.bookings.length})`} action={can(user.role, "bookings", "create") && !["DROPPED", "NOT_INTERESTED", "INVALID"].includes(l.status) && (
            <LinkButton href={`/bookings/new?lead=${id}`} size="sm" variant="accent">Record booking</LinkButton>
          )}>
            {l.bookings.length === 0 ? <p className="text-sm text-slate-500">No booking yet. Record one when the customer books a unit; it counts as a sale once the developer confirms it.</p> : (
              <ul className="space-y-2 text-sm">
                {l.bookings.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-2">
                    <Link href={`/bookings/${b.id}`} className="font-mono text-xs font-medium text-navy-700 hover:underline">{b.code}</Link>
                    <StatusBadge value={b.status} label={BOOKING_STATUS_LABEL[b.status]} />
                    <span className="text-xs text-slate-600">{b.project.name} · {b.unit.unitNumber} · {fmtMoney(b.saleValue)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <MatchingCard leadId={id} suggestions={l.suggestions} top={top} canEdit={canEdit} canMatch={canMatch} />
          {canEdit && (
            <Card title="Status & owner">
              <p className="mb-1 text-xs text-slate-500">Status since {fmtDateTime(l.statusChangedAt)}</p>
              {liveSale ? (
                <p className="text-sm text-slate-600">Booked through <Link href={`/bookings/${liveSale.id}`} className="font-medium text-navy-700 hover:underline">{liveSale.code}</Link>. The status follows the booking; cancel the booking to change it.</p>
              ) : <StatusForm leadId={id} status={l.status} />}
              <div className="my-4 border-t border-slate-100" />
              <p className="mb-1 text-xs text-slate-500">{l.assignee ? `Owned by ${l.assignee.name} since ${fmtDateTime(l.assignedAt)}` : "No owner yet"}</p>
              <AssignForm leadId={id} assigneeId={l.assigneeId} users={users} />
              {l.assignments.length > 0 && (
                <details className="mt-3 text-xs">
                  <summary className="cursor-pointer text-slate-500">Ownership history ({l.assignments.length})</summary>
                  <ul className="mt-2 space-y-1 text-slate-600">
                    {l.assignments.map((a) => <li key={a.id}>{fmtDateTime(a.at)}: {a.fromUser?.name ?? "Unassigned"} → {a.toUser?.name ?? "Unassigned"} <span className="text-slate-400">by {a.by?.name ?? "System"}</span>{a.note && <span> · {a.note}</span>}</li>)}
                  </ul>
                </details>
              )}
            </Card>
          )}
          <Card title="Requirement">
            <DescList items={[
              ["Property type", l.propertyType ? humanize(l.propertyType) : null],
              ["Budget", budget],
              ["Preferred area", [l.preferredArea, l.preferredCity].filter(Boolean).join(", ") || null],
              ["BHK", l.bhk != null ? `${l.bhk} BHK` : null],
              ["Plot size / area", l.plotSize],
              ["Facing", l.facing],
              ["Purpose", l.purpose ? PURPOSE_LABEL[l.purpose] : null],
              ["Timeline", l.timeline ? TIMELINE_LABEL[l.timeline] : null],
              ["Preferences", l.preferences],
            ]} />
          </Card>
          <Card title="Enquiry">
            <DescList items={[
              ["Received", fmtDateTime(l.receivedAt)],
              ["Source", SOURCE_LABEL[l.source]],
              ["Campaign", l.campaign ? <Link key="c" href={`/marketing/${l.campaign.id}`} className="text-navy-700 hover:underline">{l.campaign.name}</Link> : null],
              ["Project", l.project ? <Link key="p" href={`/projects/${l.project.id}`} className="text-navy-700 hover:underline">{l.project.name}</Link> : null],
              ["Developer", l.developer ? <Link key="d" href={`/developers/${l.developer.id}`} className="text-navy-700 hover:underline">{l.developer.companyName}</Link> : null],
              ["Last activity", l.lastActivityAt ? fmtDateTime(l.lastActivityAt) : null],
              ["Created", `${fmtDateTime(l.createdAt)}${l.createdBy ? ` by ${l.createdBy.name}` : ""}`],
              ["Imported", l.importBatch ? <Link key="i" href={`/leads/import/${l.importBatch.id}`} className="text-navy-700 hover:underline">{l.importBatch.code}</Link> : null],
            ]} />
            {legacy && (
              <details className="mt-3 text-xs">
                <summary className="cursor-pointer text-slate-500">Original workbook row {legacy.row}</summary>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">{Object.entries(legacy).filter(([k]) => k !== "row").map(([k, v]) => <div key={k} className="contents"><dt className="text-slate-400">{k}</dt><dd className="break-words text-slate-700">{v}</dd></div>)}</dl>
              </details>
            )}
          </Card>
        </div>
      </div>
      {!canEdit && <p className="mt-4"><Badge>Read only</Badge></p>}
    </>
  );
}
