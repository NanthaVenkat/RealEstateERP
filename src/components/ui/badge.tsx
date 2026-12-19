import { cn } from "@/lib/cn";
import { humanize } from "@/lib/format";

const tones = {
  gray: "bg-slate-100 text-slate-700 ring-slate-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  blue: "bg-navy-50 text-navy-700 ring-navy-200",
  orange: "bg-accent-50 text-accent-700 ring-accent-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  purple: "bg-violet-50 text-violet-700 ring-violet-200",
};
export type Tone = keyof typeof tones;

const STATUS_TONE: Record<string, Tone> = {
  ACTIVE: "green", AVAILABLE: "green", VERIFIED: "green", LIVE_FOR_CRM: "green",
  PROSPECT: "blue", UNDER_DISCUSSION: "blue", UPCOMING: "blue", APPROVED_FOR_MARKETING: "blue",
  AGREEMENT_PENDING: "amber", ON_HOLD: "amber", NEEDS_REVIEW: "amber", TEMPORARILY_HIDDEN: "amber", UNVERIFIED: "gray",
  BOOKED: "orange", SOLD: "purple", COMPLETED: "purple", SUPERSEDED: "gray", ENDED: "gray",
  INACTIVE: "gray", WITHDRAWN: "gray", INTERNAL: "gray", SUSPENDED: "red",
  SUPER_ADMIN: "orange", ADMIN: "blue",
  // Campaigns
  PUBLISHED: "green", DISCARDED: "gray",
  DRAFT: "gray", SCHEDULED: "blue", LIVE: "green", PAUSED: "amber", CANCELLED: "gray",
  // Leads
  NEW: "blue", CALLING_PENDING: "amber", CONNECTED: "blue", QUALIFIED: "green", OPTIONS_SHARED: "green", FOLLOW_UP: "amber",
  SITE_VISIT_SCHEDULED: "purple", SITE_VISIT_COMPLETED: "purple", NEGOTIATION: "orange", DROPPED: "gray", NOT_INTERESTED: "gray", RNR: "amber", INVALID: "red",
  HOT: "red", WARM: "amber", COLD: "blue",
  // Review & import
  OPEN: "amber", NOT_DUPLICATE: "green", CONFIRMED_DUPLICATE: "red", PREVIEW: "amber", COMMITTED: "green",
  // Follow-ups, visits, matching
  PENDING: "amber", MISSED: "red", RESCHEDULED: "gray", NO_SHOW: "red", HIGH: "green", MEDIUM: "amber", LOW: "gray",
  EXACT: "green",
  // Bookings, invoices, expenses
  INITIATED: "amber", CONFIRMED: "green", REGISTERED: "purple", ISSUED: "blue", PARTIALLY_PAID: "amber", PAID: "green", OVERDUE: "red", REVERSED: "gray",
  // Integrations & automation
  RUNNING: "blue", SUCCESS: "green", PARTIAL: "amber", FAILED: "red", PROCESSED: "green", IGNORED: "gray", RECEIVED: "amber", SKIPPED: "gray",
  CAMPAIGN_PAUSED: "amber", ADSET_PAUSED: "amber", ARCHIVED: "gray", DELETED: "gray", IN_PROCESS: "blue", WITH_ISSUES: "red", NOT_FOUND: "red",
  SUBMITTED: "amber", APPROVED: "green", REJECTED: "red", CLOSE: "blue", NEARBY: "purple", AWAITING: "gray", INTERESTED: "green", NEEDS_INFO: "amber", VISIT_REQUESTED: "purple",
};

export function Badge({ tone = "gray", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap", tones[tone], className)}>
      {children}
    </span>
  );
}
export function StatusBadge({ value, label }: { value: string; label?: string }) {
  return <Badge tone={STATUS_TONE[value] ?? "gray"}>{label ?? humanize(value)}</Badge>;
}
