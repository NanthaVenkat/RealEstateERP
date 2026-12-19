/**
 * Normalise a phone number to +<country><number>. Indian numbers may arrive as 98765 43210, 098765-43210,
 * 919876543210 or +91 98765 43210. Returns null if the value is not a plausible mobile number.
 */
export function normaliseMobile(raw: unknown): string | null {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  const plus = s.startsWith("+") || s.startsWith("00");
  s = s.replace(/^00/, "").replace(/\D/g, "");
  if (!plus) {
    if (/^0[6-9]\d{9}$/.test(s)) s = s.slice(1);
    if (/^[6-9]\d{9}$/.test(s)) return `+91${s}`;
    if (/^91[6-9]\d{9}$/.test(s)) return `+${s}`;
    return null;
  }
  if (s.startsWith("91")) return /^91[6-9]\d{9}$/.test(s) ? `+${s}` : null;
  return /^\d{10,15}$/.test(s) ? `+${s}` : null;
}

/** +919876543210 → +91 98765 43210 */
export function fmtMobile(m: string | null | undefined) {
  if (!m) return "—";
  const x = /^\+91(\d{5})(\d{5})$/.exec(m);
  return x ? `+91 ${x[1]} ${x[2]}` : m;
}
