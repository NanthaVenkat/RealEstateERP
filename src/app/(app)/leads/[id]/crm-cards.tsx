import Link from "next/link";
import { AlertTriangle, CalendarCheck, MapPin, Target } from "lucide-react";
import type { FollowUp, LeadStatus, MatchType, ProjectSuggestion, SiteVisit, SuggestionResponse } from "@prisma/client";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { FollowUpControls, ScheduleFollowUpForm, ScheduleVisitForm, SuggestionResponseForm, VisitControls, type Opt } from "@/components/crm/forms";
import { CHANNEL_LABEL, CLOSED_STATUSES, FOLLOW_UP_STATUS_LABEL, INTEREST_LABEL, MATCH_LABEL, RESPONSE_LABEL, SHARE_CHANNEL_LABEL, VISIT_STATUS_LABEL } from "@/lib/lead-vocab";
import { fmtDate, fmtDateTime, fmtINRCompact, istDayStart } from "@/lib/format";

type FU = FollowUp & { assignee: { id: string; name: string } | null; closedBy: { name: string } | null };
type V = SiteVisit & { project: { id: string; name: string }; unit: { id: string; unitNumber: string } | null; coordinator: { id: string; name: string } | null };
type S = ProjectSuggestion & { project: { id: string; name: string; locality: string; city: string }; sharedBy: { name: string } | null; respondedBy: { name: string } | null };

export function dueLabel(dueAt: Date, now = new Date()) {
  const today = istDayStart(now).getTime();
  const day = istDayStart(dueAt).getTime();
  if (day < today) return { text: `Overdue by ${Math.round((today - day) / 86400_000)} day(s)`, tone: "red" as const };
  if (day === today) return { text: dueAt < now ? "Due today (time passed)" : "Due today", tone: "amber" as const };
  return { text: `In ${Math.round((day - today) / 86400_000)} day(s)`, tone: "blue" as const };
}

export function FollowUpCard({ leadId, status, followUps, users, assigneeId, canEdit }: { leadId: string; status: LeadStatus; followUps: FU[]; users: Opt[]; assigneeId: string | null; canEdit: boolean }) {
  const pending = followUps.find((f) => f.status === "PENDING");
  const closed = followUps.filter((f) => f.status !== "PENDING");
  const isClosed = CLOSED_STATUSES.includes(status);
  return (
    <Card title="Next follow-up" action={<Link href="/follow-ups" className="text-xs text-navy-700 hover:underline">Worklist</Link>}>
      {pending ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs text-slate-500">{pending.code}</span><Badge tone={dueLabel(pending.dueAt).tone}>{dueLabel(pending.dueAt).text}</Badge>{pending.postponeCount > 0 && <Badge>Postponed ×{pending.postponeCount}</Badge>}</div>
          <p className="text-sm font-medium text-navy-900">{pending.action}</p>
          <p className="text-xs text-slate-500">{CHANNEL_LABEL[pending.channel]} · {fmtDateTime(pending.dueAt)} · {pending.assignee?.name ?? "Unassigned"}</p>
          {canEdit && <FollowUpControls id={pending.id} code={pending.code} users={users} defaultAssigneeId={pending.assigneeId ?? assigneeId} />}
        </div>
      ) : isClosed ? (
        <p className="text-sm text-slate-500">Lead is closed; no follow-up needed.</p>
      ) : (
        <div className="space-y-3">
          <p className="flex items-center gap-1.5 text-sm text-amber-800"><AlertTriangle className="h-4 w-4" />No next follow-up scheduled.</p>
          {canEdit && <ScheduleFollowUpForm leadId={leadId} users={users} defaultAssigneeId={assigneeId} />}
        </div>
      )}
      {closed.length > 0 && (
        <details className="mt-3 border-t border-slate-100 pt-2 text-xs">
          <summary className="cursor-pointer text-slate-500">Earlier follow-ups ({closed.length})</summary>
          <ul className="mt-2 space-y-2">
            {closed.map((f) => (
              <li key={f.id}>
                <div className="flex flex-wrap items-center gap-1.5"><span className="font-mono text-slate-500">{f.code}</span><StatusBadge value={f.status} label={FOLLOW_UP_STATUS_LABEL[f.status]} /><span className="text-slate-500">due {fmtDateTime(f.dueAt)}</span></div>
                <p className="text-slate-700">{f.action}</p>
                {f.outcome && <p className="text-slate-500">→ {f.outcome}{f.closedBy ? ` (${f.closedBy.name}, ${fmtDateTime(f.closedAt)})` : ""}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}

export function VisitsCard({ leadId, status, visits, projects, users, assigneeId, defaultProjectId, canCreate, canEdit }: {
  leadId: string; status: LeadStatus; visits: V[]; projects: Opt[]; users: Opt[]; assigneeId: string | null; defaultProjectId: string | null; canCreate: boolean; canEdit: boolean;
}) {
  const now = new Date();
  const isClosed = CLOSED_STATUSES.includes(status);
  return (
    <Card title={`Site visits (${visits.length})`} action={<Link href="/site-visits" className="text-xs text-navy-700 hover:underline">All visits</Link>}>
      {visits.length === 0 && <p className="mb-3 text-sm text-slate-500">No visits yet.</p>}
      <ul className="space-y-3">
        {visits.map((v) => (
          <li key={v.id} className="rounded-md border border-slate-200 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/site-visits/${v.id}`} className="font-mono text-xs text-navy-700 hover:underline">{v.code}</Link>
              <StatusBadge value={v.status} label={VISIT_STATUS_LABEL[v.status]} />
              {v.interestLevel && <StatusBadge value={v.interestLevel} label={`Interest: ${INTEREST_LABEL[v.interestLevel]}`} />}
            </div>
            <p className="mt-1 text-sm font-medium text-navy-900"><CalendarCheck className="mr-1 inline h-3.5 w-3.5 text-slate-400" />{v.project.name}{v.unit ? ` · ${v.unit.unitNumber}` : ""}</p>
            <p className="text-xs text-slate-500">{fmtDateTime(v.status === "COMPLETED" ? v.visitedAt : v.scheduledAt)} · {v.coordinator?.name ?? "No coordinator"}</p>
            {v.feedback && <p className="mt-1 text-xs text-slate-700">“{v.feedback}”</p>}
            {v.closeReason && <p className="mt-1 text-xs text-slate-500">{v.closeReason}</p>}
            {canEdit && v.status === "SCHEDULED" && <div className="mt-2"><VisitControls id={v.id} code={v.code} users={users} defaultAssigneeId={assigneeId} started={v.scheduledAt <= now} /></div>}
          </li>
        ))}
      </ul>
      {canCreate && !isClosed && (
        <details className="mt-3 border-t border-slate-100 pt-3" open={visits.length === 0}>
          <summary className="cursor-pointer text-sm font-medium text-navy-800">Schedule a site visit</summary>
          <div className="mt-3"><ScheduleVisitForm leadId={leadId} projects={projects} users={users} defaultProjectId={defaultProjectId} defaultCoordinatorId={null} /></div>
        </details>
      )}
    </Card>
  );
}

type Top = { project: { id: string; name: string; locality: string }; category: MatchType | null; distanceKm: number | null; priceFrom: number | null; matchingUnits: number; stale: boolean };
const RESP_TONE: Record<SuggestionResponse, "gray" | "green" | "amber" | "purple"> = { AWAITING: "gray", INTERESTED: "green", NEEDS_INFO: "amber", VISIT_REQUESTED: "purple", NOT_INTERESTED: "gray" };

export function MatchingCard({ leadId, suggestions, top, canEdit, canMatch }: { leadId: string; suggestions: S[]; top: Top[] | null; canEdit: boolean; canMatch: boolean }) {
  const shared = new Set(suggestions.map((s) => s.projectId));
  const fresh = top?.filter((m) => !shared.has(m.project.id)).slice(0, 3) ?? [];
  return (
    <Card title="Projects for this customer" action={canMatch && <Link href={`/matching?lead=${leadId}`} className={buttonClass("secondary", "sm")}><Target className="h-3.5 w-3.5" />Find matches</Link>}>
      {suggestions.length > 0 && (
        <ul className="mb-3 space-y-3">
          {suggestions.map((s) => (
            <li key={s.id} className="rounded-md border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/projects/${s.project.id}`} className="text-sm font-medium text-navy-800 hover:underline">{s.project.name}</Link>
                <StatusBadge value={s.matchType} label={MATCH_LABEL[s.matchType]} />
                <Badge tone={RESP_TONE[s.response]}>{RESPONSE_LABEL[s.response]}</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                <MapPin className="mr-0.5 inline h-3 w-3" />{s.project.locality}{s.distanceKm != null ? ` · ~${s.distanceKm} km` : ""}{s.priceFrom ? ` · from ${fmtINRCompact(Number(s.priceFrom))}` : ""}
                {" · "}shared {fmtDate(s.sharedAt)} via {SHARE_CHANNEL_LABEL[s.channel]}{s.shareCount > 1 ? ` (×${s.shareCount})` : ""}{s.sharedBy ? ` by ${s.sharedBy.name}` : ""}
              </p>
              {s.responseNote && <p className="mt-1 text-xs text-slate-700">“{s.responseNote}”</p>}
              {canEdit && <div className="mt-2"><SuggestionResponseForm id={s.id} /></div>}
            </li>
          ))}
        </ul>
      )}
      {top === null ? (
        <p className="text-sm text-slate-500">Add a requirement (type, budget, area) to see matching projects.</p>
      ) : fresh.length ? (
        <div>
          <p className="mb-1 text-xs font-medium text-slate-500">Suggested next (not yet shared)</p>
          <ul className="space-y-1.5 text-sm">
            {fresh.map((m) => (
              <li key={m.project.id} className="flex flex-wrap items-center gap-2">
                <Link href={`/projects/${m.project.id}`} className="text-navy-700 hover:underline">{m.project.name}</Link>
                {m.category && <StatusBadge value={m.category} label={MATCH_LABEL[m.category]} />}
                <span className="text-xs text-slate-500">{m.project.locality}{m.distanceKm != null ? ` · ~${m.distanceKm} km` : ""}{m.priceFrom ? ` · from ${fmtINRCompact(m.priceFrom)}` : ""}{m.stale ? " · inventory not recently verified" : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        suggestions.length === 0 && <p className="text-sm text-slate-500">No live project matches this requirement yet. Try widening it on the matching page.</p>
      )}
    </Card>
  );
}
