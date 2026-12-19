import Link from "next/link";
import { Badge, StatusBadge, type Tone } from "@/components/ui/badge";
import { ACTIVITY_LABEL, MESSAGE_OUTCOME_LABEL, OUTCOME_LABEL, STATUS_LABEL } from "@/lib/lead-vocab";
import { fmtDateTime } from "@/lib/format";
import type { ActivityType, CallOutcome, LeadStatus, ActivitySource, MessageOutcome } from "@prisma/client";

export type TimelineItem = {
  id: string; type: ActivityType; occurredAt: Date; createdAt: Date; callOutcome: CallOutcome | null; body: string | null; customerResponse: string | null; templateName: string | null;
  statusFrom: LeadStatus | null; statusTo: LeadStatus | null; messageOutcome?: MessageOutcome | null; siteVisitId?: string | null; bookingId?: string | null; source: ActivitySource; author: { name: string } | null; project: { id: string; name: string } | null; lead?: { id: string; code: string };
};
const TONE: Partial<Record<ActivityType, Tone>> = {
  CALL_OUTBOUND: "blue", CALL_INBOUND: "blue", WHATSAPP_SENT: "green", WHATSAPP_RECEIVED: "green", STATUS_CHANGE: "orange", ASSIGNMENT: "purple",
  PROJECT_SHARED: "amber", BROCHURE_SENT: "amber", PRICE_SHARED: "amber", NEGOTIATION: "orange", LEGACY_NOTE: "gray", LEAD_CREATED: "gray",
  FOLLOW_UP_SCHEDULED: "blue", FOLLOW_UP_COMPLETED: "green", FOLLOW_UP_POSTPONED: "amber", FOLLOW_UP_MISSED: "red", FOLLOW_UP_CANCELLED: "gray",
  SITE_VISIT_SCHEDULED: "purple", SITE_VISIT_COMPLETED: "purple", SITE_VISIT_RESCHEDULED: "amber", SITE_VISIT_CANCELLED: "gray", SITE_VISIT_NO_SHOW: "red",
  PROJECT_RESPONSE: "amber",
  BOOKING_CREATED: "orange", BOOKING_CONFIRMED: "green", BOOKING_REGISTERED: "green", BOOKING_CANCELLED: "red",
};
const DOT: Partial<Record<Tone, string>> = { blue: "bg-navy-500", green: "bg-emerald-500", orange: "bg-accent-500", purple: "bg-violet-500", amber: "bg-amber-500", gray: "bg-slate-400", red: "bg-red-500" };

export function Timeline({ items, showLead }: { items: TimelineItem[]; showLead?: boolean }) {
  if (!items.length) return <p className="text-sm text-slate-500">No history yet.</p>;
  return (
    <ol className="relative space-y-4 border-l border-slate-200 pl-4">
      {items.map((a) => {
        const tone = TONE[a.type] ?? "gray";
        const late = a.createdAt.getTime() - a.occurredAt.getTime() > 30 * 60_000 && a.source === "USER";
        return (
          <li key={a.id} className="relative">
            <span className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-white ${DOT[tone]}`} />
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <Badge tone={tone}>{ACTIVITY_LABEL[a.type]}</Badge>
              {a.callOutcome && <Badge tone={a.callOutcome === "CONNECTED" ? "green" : "gray"}>{OUTCOME_LABEL[a.callOutcome]}</Badge>}
              {a.messageOutcome && <Badge tone={a.messageOutcome === "FAILED" ? "red" : "green"}>{MESSAGE_OUTCOME_LABEL[a.messageOutcome]}</Badge>}
              {a.siteVisitId && <Link href={`/site-visits/${a.siteVisitId}`} className="text-navy-700 hover:underline">Visit</Link>}
              {a.bookingId && <Link href={`/bookings/${a.bookingId}`} className="text-navy-700 hover:underline">Booking</Link>}
              <span>{fmtDateTime(a.occurredAt)}</span>
              {showLead && a.lead && <Link href={`/leads/${a.lead.id}`} className="font-mono text-navy-700 hover:underline">{a.lead.code}</Link>}
            </div>
            {a.type === "STATUS_CHANGE" && a.statusTo && (
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">{a.statusFrom && <><StatusBadge value={a.statusFrom} label={STATUS_LABEL[a.statusFrom]} /><span className="text-slate-400">→</span></>}<StatusBadge value={a.statusTo} label={STATUS_LABEL[a.statusTo]} /></p>
            )}
            {a.project && <p className="mt-1 text-sm">Project: <Link href={`/projects/${a.project.id}`} className="text-navy-700 hover:underline">{a.project.name}</Link></p>}
            {a.templateName && <p className="mt-1 text-sm">Template: {a.templateName}</p>}
            {a.body && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{a.body}</p>}
            {a.customerResponse && <p className="mt-1 text-sm"><span className="text-slate-500">Customer response:</span> {a.customerResponse}</p>}
            <p className="text-xs text-slate-400">
              {a.source === "LEGACY_IMPORT" ? "Legacy workbook" : a.author?.name ?? "System"}
              {late && ` · recorded ${fmtDateTime(a.createdAt)}`}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
