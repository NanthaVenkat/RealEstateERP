/** Lead / CRM vocabulary shared by server services and client forms (no server-only imports). */
import type {
  ActivityType, CallOutcome, FollowUpChannel, FollowUpStatus, InterestLevel, LeadPriority, LeadSource, LeadStatus, MatchType, MessageOutcome,
  PropertyType, PurchasePurpose, PurchaseTimeline, ShareChannel, SiteVisitStatus, SuggestionResponse, TemplateCategory,
} from "@prisma/client";

export const LEAD_STATUSES: LeadStatus[] = [
  "NEW", "CALLING_PENDING", "CONNECTED", "QUALIFIED", "OPTIONS_SHARED", "FOLLOW_UP", "SITE_VISIT_SCHEDULED",
  "SITE_VISIT_COMPLETED", "NEGOTIATION", "BOOKED", "DROPPED", "NOT_INTERESTED", "RNR", "INVALID",
];
export const STATUS_LABEL: Record<LeadStatus, string> = {
  NEW: "New", CALLING_PENDING: "Calling Pending", CONNECTED: "Connected", QUALIFIED: "Qualified", OPTIONS_SHARED: "Options Shared",
  FOLLOW_UP: "Follow-up", SITE_VISIT_SCHEDULED: "Site Visit Scheduled", SITE_VISIT_COMPLETED: "Site Visit Completed",
  NEGOTIATION: "Negotiation", BOOKED: "Booked / Converted", DROPPED: "Dropped", NOT_INTERESTED: "Not Interested", RNR: "RNR (Ringing, No Response)", INVALID: "Invalid / Duplicate",
};
/** Closed statuses end the enquiry. Rejecting one project never closes a lead automatically. */
export const CLOSED_STATUSES: LeadStatus[] = ["BOOKED", "DROPPED", "NOT_INTERESTED", "INVALID"];
export const REASON_REQUIRED: LeadStatus[] = ["DROPPED", "NOT_INTERESTED", "INVALID"];

export const LEAD_SOURCES: LeadSource[] = ["FACEBOOK", "INSTAGRAM", "GOOGLE", "WEBSITE", "WHATSAPP", "PHONE_INBOUND", "WALK_IN", "REFERRAL", "DEVELOPER", "PROPERTY_PORTAL", "LEGACY_IMPORT", "OTHER"];
export const SOURCE_LABEL: Record<LeadSource, string> = {
  FACEBOOK: "Facebook", INSTAGRAM: "Instagram", GOOGLE: "Google", WEBSITE: "Website", WHATSAPP: "WhatsApp", PHONE_INBOUND: "Inbound call",
  WALK_IN: "Walk-in", REFERRAL: "Referral", DEVELOPER: "Developer", PROPERTY_PORTAL: "Property portal", LEGACY_IMPORT: "Legacy workbook", OTHER: "Other",
};
export const PRIORITIES: LeadPriority[] = ["HOT", "WARM", "COLD"];
export const TIMELINES: PurchaseTimeline[] = ["IMMEDIATE", "WITHIN_3_MONTHS", "WITHIN_6_MONTHS", "WITHIN_12_MONTHS", "EXPLORING"];
export const PURPOSES: PurchasePurpose[] = ["SELF_USE", "INVESTMENT", "BOTH"];
export const PROPERTY_TYPES: PropertyType[] = ["APARTMENT", "PLOT", "VILLA"];

/** Activity types a user can log. System types (created, status change, assignment, legacy) are written by the app. */
export const USER_ACTIVITY_TYPES: ActivityType[] = [
  "CALL_OUTBOUND", "CALL_INBOUND", "WHATSAPP_SENT", "WHATSAPP_RECEIVED", "EMAIL", "MEETING", "NOTE", "PROJECT_SHARED", "BROCHURE_SENT", "PRICE_SHARED", "NEGOTIATION",
];
export const ACTIVITY_LABEL: Record<ActivityType, string> = {
  LEAD_CREATED: "Lead created", CALL_OUTBOUND: "Outbound call", CALL_INBOUND: "Inbound call", WHATSAPP_SENT: "WhatsApp sent", WHATSAPP_RECEIVED: "WhatsApp received",
  EMAIL: "Email", MEETING: "Meeting", NOTE: "Note", PROJECT_SHARED: "Project shared", BROCHURE_SENT: "Brochure sent", PRICE_SHARED: "Price shared",
  NEGOTIATION: "Negotiation", STATUS_CHANGE: "Status change", ASSIGNMENT: "Assignment", LEGACY_NOTE: "Legacy remark",
  FOLLOW_UP_SCHEDULED: "Follow-up scheduled", FOLLOW_UP_COMPLETED: "Follow-up completed", FOLLOW_UP_POSTPONED: "Follow-up postponed",
  FOLLOW_UP_MISSED: "Follow-up missed", FOLLOW_UP_CANCELLED: "Follow-up cancelled", SITE_VISIT_SCHEDULED: "Site visit scheduled",
  SITE_VISIT_COMPLETED: "Site visit completed", SITE_VISIT_RESCHEDULED: "Site visit rescheduled", SITE_VISIT_CANCELLED: "Site visit cancelled",
  SITE_VISIT_NO_SHOW: "Site visit no-show", PROJECT_RESPONSE: "Customer response to project",
  BOOKING_CREATED: "Booking initiated", BOOKING_CONFIRMED: "Booking confirmed", BOOKING_REGISTERED: "Booking registered", BOOKING_CANCELLED: "Booking cancelled",
};
export const FOLLOW_UP_ACTIVITY_TYPES: ActivityType[] = ["FOLLOW_UP_SCHEDULED", "FOLLOW_UP_COMPLETED", "FOLLOW_UP_POSTPONED", "FOLLOW_UP_MISSED", "FOLLOW_UP_CANCELLED"];
export const VISIT_ACTIVITY_TYPES: ActivityType[] = ["SITE_VISIT_SCHEDULED", "SITE_VISIT_COMPLETED", "SITE_VISIT_RESCHEDULED", "SITE_VISIT_CANCELLED", "SITE_VISIT_NO_SHOW"];
/** Customer communications shown in the communication log. */
export const COMMUNICATION_TYPES: ActivityType[] = ["CALL_OUTBOUND", "CALL_INBOUND", "WHATSAPP_SENT", "WHATSAPP_RECEIVED", "EMAIL", "MEETING"];
export const CONTACTED_STATUSES: LeadStatus[] = ["CONNECTED", "QUALIFIED", "OPTIONS_SHARED", "FOLLOW_UP", "SITE_VISIT_SCHEDULED", "SITE_VISIT_COMPLETED", "NEGOTIATION", "BOOKED"];
export const QUALIFIED_STATUSES: LeadStatus[] = ["QUALIFIED", "OPTIONS_SHARED", "SITE_VISIT_SCHEDULED", "SITE_VISIT_COMPLETED", "NEGOTIATION", "BOOKED"];
export const CALL_OUTCOMES: CallOutcome[] = ["CONNECTED", "NO_ANSWER", "BUSY", "SWITCHED_OFF", "NOT_REACHABLE", "WRONG_NUMBER", "CALL_BACK_LATER"];

export const CALL_TYPES: ActivityType[] = ["CALL_OUTBOUND", "CALL_INBOUND"];
export const PROJECT_ACTIVITY_TYPES: ActivityType[] = ["PROJECT_SHARED", "BROCHURE_SENT", "PRICE_SHARED"];
export const PRIORITY_LABEL: Record<LeadPriority, string> = { HOT: "Hot", WARM: "Warm", COLD: "Cold" };
export const TIMELINE_LABEL: Record<PurchaseTimeline, string> = { IMMEDIATE: "Immediate", WITHIN_3_MONTHS: "Within 3 months", WITHIN_6_MONTHS: "Within 6 months", WITHIN_12_MONTHS: "Within 12 months", EXPLORING: "Just exploring" };
export const PURPOSE_LABEL: Record<PurchasePurpose, string> = { SELF_USE: "Self use", INVESTMENT: "Investment", BOTH: "Self use + investment" };
export const OUTCOME_LABEL: Record<CallOutcome, string> = { CONNECTED: "Connected", NO_ANSWER: "No answer (RNR)", BUSY: "Busy", SWITCHED_OFF: "Switched off", NOT_REACHABLE: "Not reachable", WRONG_NUMBER: "Wrong number", CALL_BACK_LATER: "Asked to call back" };

/** <input type="datetime-local"> value read as IST → UTC instant. */
export function istLocalToDate(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return null;
  const d = new Date(`${s.slice(0, 16)}:00+05:30`);
  return isNaN(+d) ? null : d;
}
/** UTC instant → value for <input type="datetime-local"> in IST. */
export function toIstLocal(d: Date | null | undefined) {
  if (!d) return "";
  return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 16);
}

// ───────── Phase 2 ─────────
export const FOLLOW_UP_STATUSES: FollowUpStatus[] = ["PENDING", "COMPLETED", "MISSED", "CANCELLED"];
export const FOLLOW_UP_STATUS_LABEL: Record<FollowUpStatus, string> = { PENDING: "Pending", COMPLETED: "Completed", MISSED: "Missed", CANCELLED: "Cancelled" };
export const FOLLOW_UP_CHANNELS: FollowUpChannel[] = ["CALL", "WHATSAPP", "MEETING", "EMAIL", "SITE_VISIT", "OTHER"];
export const CHANNEL_LABEL: Record<FollowUpChannel, string> = { CALL: "Call", WHATSAPP: "WhatsApp", MEETING: "Meeting", EMAIL: "Email", SITE_VISIT: "Site visit", OTHER: "Other" };

export const VISIT_STATUSES: SiteVisitStatus[] = ["SCHEDULED", "COMPLETED", "RESCHEDULED", "CANCELLED", "NO_SHOW"];
export const VISIT_STATUS_LABEL: Record<SiteVisitStatus, string> = { SCHEDULED: "Scheduled", COMPLETED: "Completed", RESCHEDULED: "Rescheduled", CANCELLED: "Cancelled", NO_SHOW: "No show" };
export const INTEREST_LEVELS: InterestLevel[] = ["HIGH", "MEDIUM", "LOW", "NOT_INTERESTED"];
export const INTEREST_LABEL: Record<InterestLevel, string> = { HIGH: "High", MEDIUM: "Medium", LOW: "Low", NOT_INTERESTED: "Not interested" };

export const MATCH_LABEL: Record<MatchType, string> = { EXACT: "Exact match", CLOSE: "Close match", NEARBY: "Nearby alternative", OTHER: "Other suggestion" };
export const SHARE_CHANNELS: ShareChannel[] = ["WHATSAPP", "CALL", "EMAIL", "IN_PERSON"];
export const SHARE_CHANNEL_LABEL: Record<ShareChannel, string> = { WHATSAPP: "WhatsApp", CALL: "Call", EMAIL: "Email", IN_PERSON: "In person" };
export const SUGGESTION_RESPONSES: SuggestionResponse[] = ["AWAITING", "INTERESTED", "NEEDS_INFO", "VISIT_REQUESTED", "NOT_INTERESTED"];
export const RESPONSE_LABEL: Record<SuggestionResponse, string> = {
  AWAITING: "Awaiting response", INTERESTED: "Interested", NEEDS_INFO: "Needs more info", VISIT_REQUESTED: "Wants a site visit", NOT_INTERESTED: "Not interested",
};

export const TEMPLATE_CATEGORIES: TemplateCategory[] = ["GREETING", "PROJECT_INFO", "FOLLOW_UP", "SITE_VISIT", "DOCUMENTS", "PAYMENT", "OTHER"];
export const TEMPLATE_CATEGORY_LABEL: Record<TemplateCategory, string> = {
  GREETING: "Greeting / introduction", PROJECT_INFO: "Project information", FOLLOW_UP: "Follow-up", SITE_VISIT: "Site visit", DOCUMENTS: "Documents", PAYMENT: "Payment", OTHER: "Other",
};
export const MESSAGE_OUTCOMES: MessageOutcome[] = ["SENT", "DELIVERED", "READ", "REPLIED", "FAILED"];
export const MESSAGE_OUTCOME_LABEL: Record<MessageOutcome, string> = { SENT: "Sent", DELIVERED: "Delivered", READ: "Read", REPLIED: "Replied", FAILED: "Could not send" };

/** Placeholders a WhatsApp template may use; filled from the lead when the message is prepared. */
export const TEMPLATE_PLACEHOLDERS = ["customer_name", "project_name", "project_location", "developer_name", "agent_name", "visit_date", "follow_up_date"] as const;
export type TemplateVars = Partial<Record<(typeof TEMPLATE_PLACEHOLDERS)[number], string>>;
export function renderTemplate(body: string, vars: TemplateVars) {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k: string) => vars[k as keyof TemplateVars] ?? m);
}
/** Unknown {{placeholders}} in a template body (typos would otherwise reach the customer unfilled). */
export function unknownPlaceholders(body: string) {
  return [...body.matchAll(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g)].map((m) => m[1]).filter((k) => !(TEMPLATE_PLACEHOLDERS as readonly string[]).includes(k));
}

/** Pre-visit statuses: scheduling a visit moves these to "Site Visit Scheduled". */
export const PRE_VISIT_STATUSES: LeadStatus[] = ["NEW", "CALLING_PENDING", "CONNECTED", "QUALIFIED", "OPTIONS_SHARED", "FOLLOW_UP", "RNR"];
