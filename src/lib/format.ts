export const TZ = "Asia/Kolkata";

const dtf = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric" });
const dttf = new Intl.DateTimeFormat("en-IN", {
  timeZone: TZ, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true,
});

type D = Date | string | null | undefined;
const toDate = (d: D) => (d == null ? null : d instanceof Date ? d : new Date(d));

/** Date-only columns are stored at UTC midnight; format them in UTC so the day never shifts. */
export function fmtDate(d: D, dateOnly = false) {
  const x = toDate(d);
  if (!x) return "—";
  return dateOnly
    ? new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }).format(x)
    : dtf.format(x);
}
export function fmtDateTime(d: D) {
  const x = toDate(d);
  return x ? `${dttf.format(x)} IST` : "—";
}
/** yyyy-mm-dd for <input type="date"> from a date-only column. */
export function toInputDate(d: D) {
  const x = toDate(d);
  return x ? x.toISOString().slice(0, 10) : "";
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export function fmtINR(v: number | string | { toString(): string } | null | undefined) {
  if (v == null || v === "") return "—";
  return inr.format(Number(v.toString()));
}
/** Compact Indian notation: ₹1.25 Cr, ₹45.0 L */
export function fmtINRCompact(v: number | null | undefined) {
  if (v == null) return "—";
  const n = Number(v);
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(1)} L`;
  return inr.format(n);
}
export const fmtNum = (n: number | null | undefined) => (n == null ? "—" : new Intl.NumberFormat("en-IN").format(n));

export function humanize(s: string | null | undefined) {
  if (!s) return "—";
  return s.toLowerCase().split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
}

/** Start of the IST calendar day containing `d`, as a UTC Date. */
export function istDayStart(d = new Date()) {
  const ist = new Date(d.getTime() + 5.5 * 3600_000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 3600_000);
}

const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Exact money (paise shown only when present), for finance screens. */
export function fmtMoney(v: number | string | { toString(): string } | null | undefined) {
  if (v == null || v === "") return "—";
  const n = Number(v.toString());
  return Number.isInteger(n) ? inr.format(n) : inr2.format(n);
}

/** Today's IST calendar date as a date-only value (UTC midnight), matching @db.Date columns. */
export function istToday(d = new Date()) {
  const ist = new Date(d.getTime() + 5.5 * 3600_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}
/** Whole days from date-only `a` to date-only `b` (b − a). */
export const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86400_000);
/** Round to paise. */
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
