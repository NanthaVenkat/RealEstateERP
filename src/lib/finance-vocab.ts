// Client-safe labels and rules shared by Phase 3 screens and services.
import type { BookingStatus, CommissionTrigger, ExpenseStatus, InvoiceStatus, PaymentMode } from "@prisma/client";

export const BOOKING_STATUSES: BookingStatus[] = ["INITIATED", "CONFIRMED", "REGISTERED", "CANCELLED"];
export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  INITIATED: "Booking initiated", CONFIRMED: "Confirmed", REGISTERED: "Registered / completed", CANCELLED: "Cancelled",
};
/** Only these count as conversions and sales. */
export const SALE_STATUSES: BookingStatus[] = ["CONFIRMED", "REGISTERED"];
/** Statuses that hold the unit. */
export const LIVE_BOOKING_STATUSES: BookingStatus[] = ["INITIATED", "CONFIRMED", "REGISTERED"];

export const TRIGGER_LABEL: Record<CommissionTrigger, string> = {
  BOOKING: "On booking", AGREEMENT: "On sale agreement", REGISTRATION: "On registration", PAYMENT_MILESTONE: "On customer payment milestone", OTHER: "Other agreed event",
};
/** The trigger as an event, for sentences ("due on booking"). */
export const TRIGGER_EVENT: Record<CommissionTrigger, string> = {
  BOOKING: "booking", AGREEMENT: "sale agreement", REGISTRATION: "registration", PAYMENT_MILESTONE: "a customer payment milestone", OTHER: "another agreed event",
};

export const INVOICE_STATUSES: InvoiceStatus[] = ["ISSUED", "PARTIALLY_PAID", "PAID", "CANCELLED"];
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = { ISSUED: "Issued", PARTIALLY_PAID: "Part paid", PAID: "Paid", CANCELLED: "Cancelled" };

export const PAYMENT_MODES: PaymentMode[] = ["BANK_TRANSFER", "CHEQUE", "UPI", "CASH", "OTHER"];
export const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = { BANK_TRANSFER: "Bank transfer (NEFT/RTGS/IMPS)", CHEQUE: "Cheque", UPI: "UPI", CASH: "Cash", OTHER: "Other" };

export const EXPENSE_STATUSES: ExpenseStatus[] = ["SUBMITTED", "APPROVED", "REJECTED", "WITHDRAWN"];
export const EXPENSE_STATUS_LABEL: Record<ExpenseStatus, string> = { SUBMITTED: "Awaiting approval", APPROVED: "Approved", REJECTED: "Rejected", WITHDRAWN: "Withdrawn" };

/** Receivable ageing by days past the invoice due date. */
export const AGEING_BUCKETS = [
  { key: "notDue", label: "Not yet due", min: -Infinity, max: 0 },
  { key: "d0_30", label: "1–30 days overdue", min: 1, max: 30 },
  { key: "d31_60", label: "31–60 days overdue", min: 31, max: 60 },
  { key: "d61_90", label: "61–90 days overdue", min: 61, max: 90 },
  { key: "d90", label: "Over 90 days overdue", min: 91, max: Infinity },
] as const;
export type AgeingKey = (typeof AGEING_BUCKETS)[number]["key"];
export const ageingBucket = (daysOverdue: number): AgeingKey => AGEING_BUCKETS.find((b) => daysOverdue >= b.min && daysOverdue <= b.max)!.key;
