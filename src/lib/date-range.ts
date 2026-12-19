import { istDayStart } from "./format";

export const PRESETS = [
  ["today", "Today"], ["yesterday", "Yesterday"], ["last7", "Last 7 days"], ["last30", "Last 30 days"], ["last90", "Last 90 days"],
  ["thisMonth", "This month"], ["lastMonth", "Last month"], ["custom", "Custom range"], ["all", "All time"],
] as const;
export type Preset = (typeof PRESETS)[number][0];

const DAY = 86400_000;
/** First instant of the IST month containing `d`, offset by `delta` months. */
function istMonthStart(d: Date, delta = 0) {
  const ist = new Date(d.getTime() + 5.5 * 3600_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + delta, 1) - 5.5 * 3600_000);
}

/** Resolve a preset to [from, to) in UTC instants on IST day boundaries. */
export function resolveRange(preset: string | undefined, fromStr?: string, toStr?: string, now = new Date()): { from: Date | null; to: Date | null; label: string; preset: Preset } {
  const today = istDayStart(now);
  switch (preset) {
    case "today": return { from: today, to: new Date(today.getTime() + DAY), label: "Today", preset };
    case "yesterday": return { from: new Date(today.getTime() - DAY), to: today, label: "Yesterday", preset };
    case "last7": return { from: new Date(today.getTime() - 6 * DAY), to: new Date(today.getTime() + DAY), label: "Last 7 days", preset };
    case "last90": return { from: new Date(today.getTime() - 89 * DAY), to: new Date(today.getTime() + DAY), label: "Last 90 days", preset };
    case "thisMonth": return { from: istMonthStart(now), to: istMonthStart(now, 1), label: "This month", preset };
    case "lastMonth": return { from: istMonthStart(now, -1), to: istMonthStart(now), label: "Last month", preset };
    case "custom": {
      const f = fromStr ? new Date(`${fromStr}T00:00:00+05:30`) : null;
      const t = toStr ? new Date(new Date(`${toStr}T00:00:00+05:30`).getTime() + DAY) : null;
      if ((f && isNaN(+f)) || (t && isNaN(+t))) break;
      return { from: f, to: t, label: `${fromStr ?? "…"} to ${toStr ?? "…"}`, preset: "custom" };
    }
    case "all": return { from: null, to: null, label: "All time", preset: "all" };
  }
  return { from: new Date(today.getTime() - 29 * DAY), to: new Date(today.getTime() + DAY), label: "Last 30 days", preset: "last30" };
}
