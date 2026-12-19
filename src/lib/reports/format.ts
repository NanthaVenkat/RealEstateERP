import { fmtDate, fmtMoney, fmtNum } from "../format";
import type { Col, ReportFilters } from "./registry";

const FILTER_KEYS: (keyof ReportFilters)[] = ["range", "from", "to", "fromMonth", "toMonth", "developer", "project", "city", "campaign", "owner", "source", "status", "ptype", "category"];

/** Known report filters from query params (anything else is ignored). */
export function parseFilters(sp: Record<string, string | string[] | undefined>): ReportFilters {
  const f: ReportFilters = {};
  for (const k of FILTER_KEYS) {
    const v = sp[k];
    if (typeof v === "string" && v.trim()) f[k] = v.trim().slice(0, 100);
  }
  return f;
}

const inrPlain = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** Cell text. PDF uses "Rs." because the standard PDF fonts have no rupee glyph. */
export function cellText(col: Col, v: string | number | null | undefined, mode: "screen" | "pdf" = "screen") {
  if (v == null || v === "") return "—";
  switch (col.kind) {
    case "int": return fmtNum(Number(v));
    case "money": return mode === "pdf" ? `Rs. ${inrPlain.format(Number(v))}` : fmtMoney(Number(v));
    case "pct": return `${(Number(v) * 100).toFixed(1)}%`;
    case "date": return fmtDate(String(v));
    default: return String(v);
  }
}

/** Human summary of the filters applied, for export headers. */
export function filterSummary(f: ReportFilters, names: Record<string, string>, period?: string) {
  const parts: string[] = [];
  if (period) parts.push(`Period: ${period}`);
  for (const [k, label] of [["developer", "Developer"], ["project", "Project"], ["city", "City"], ["campaign", "Campaign"], ["owner", "Employee"], ["source", "Source"], ["category", "Category"], ["ptype", "Unit type"], ["status", "Status"]] as const) {
    const v = f[k];
    if (v) parts.push(`${label}: ${names[v] ?? v}`);
  }
  return parts.join(" · ");
}
