import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { resolveRange } from "../date-range";
import { round2 } from "../format";
import { SALE_STATUSES } from "../finance-vocab";
import { leadWhere } from "./leads";
import { effectiveSpend, rate } from "./campaigns";
import { monthKey, monthLabel, monthStart, nextMonth } from "./expenses";

const IST = 5.5 * 3_600_000;
const MIN = 60_000;
const DAY = 86_400_000;

/** Interactions that count as the first response to an enquiry (made by a person, not the system). */
export const RESPONSE_TYPES = ["CALL_OUTBOUND", "CALL_INBOUND", "WHATSAPP_SENT", "WHATSAPP_RECEIVED", "EMAIL", "MEETING"] as const;

export type AnalyticsFilters = { developer?: string; project?: string; source?: string; campaign?: string; owner?: string };

export function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const baseWhere = (f: AnalyticsFilters): Prisma.LeadWhereInput => leadWhere({ developer: f.developer, project: f.project, source: f.source, campaign: f.campaign, assignee: f.owner });

/** Confirmed/registered sales per lead: count, value, commission and the first sale date. */
async function salesByLead(leadIds: string[]) {
  const out = new Map<string, { sales: number; value: number; expected: number; firstDate: Date }>();
  for (let i = 0; i < leadIds.length; i += 5000) {
    const rows = await prisma.booking.findMany({ where: { leadId: { in: leadIds.slice(i, i + 5000) }, status: { in: SALE_STATUSES } }, select: { leadId: true, saleValue: true, expectedCommission: true, bookingDate: true } });
    for (const b of rows) {
      const o = out.get(b.leadId) ?? { sales: 0, value: 0, expected: 0, firstDate: b.bookingDate };
      o.sales++;
      o.value += Number(b.saleValue);
      o.expected += Number(b.expectedCommission ?? 0);
      if (b.bookingDate < o.firstDate) o.firstDate = b.bookingDate;
      out.set(b.leadId, o);
    }
  }
  return out;
}

/** First person-made response time per lead. */
async function firstResponse(leadIds: string[]) {
  const out = new Map<string, Date>();
  for (let i = 0; i < leadIds.length; i += 5000) {
    const g = await prisma.leadActivity.groupBy({
      by: ["leadId"], where: { leadId: { in: leadIds.slice(i, i + 5000) }, type: { in: [...RESPONSE_TYPES] }, source: "USER" }, _min: { occurredAt: true },
    });
    for (const r of g) if (r._min.occurredAt) out.set(r.leadId, r._min.occurredAt);
  }
  return out;
}

/**
 * Lead cohorts: enquiries grouped by the IST month they were received, and how far each month's leads have got by today
 * (contacted, qualified, visited, sold), with sales value and median days from enquiry to sale. Leads from the legacy
 * import are included (their stage dates come from the workbook).
 */
export async function leadCohorts(fromYm: string | undefined, toYm: string | undefined, f: AnalyticsFilters) {
  await requirePermission("reports", "view");
  const end = monthStart(toYm);
  let start = fromYm ? monthStart(fromYm) : new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1));
  if (start > end) start = end;
  const months: Date[] = [];
  for (let m = start; m <= end && months.length < 36; m = nextMonth(m)) months.push(m);
  const lo = new Date(months[0].getTime() - IST);
  const hi = new Date(nextMonth(months[months.length - 1]).getTime() - IST);
  const leads = await prisma.lead.findMany({
    where: { AND: [baseWhere(f), { receivedAt: { gte: lo, lt: hi } }] },
    select: { id: true, receivedAt: true, contactedAt: true, qualifiedAt: true, visitedAt: true },
  });
  const sales = await salesByLead(leads.map((l) => l.id));
  const rows = months.map((m) => {
    const key = monthKey(m);
    const mine = leads.filter((l) => monthKey(new Date(l.receivedAt.getTime() + IST)) === key);
    const sold = mine.filter((l) => sales.has(l.id));
    const days = sold.map((l) => Math.max(0, (sales.get(l.id)!.firstDate.getTime() - (l.receivedAt.getTime() + IST)) / DAY)).map((d) => Math.floor(d));
    const n = mine.length;
    const contacted = mine.filter((l) => l.contactedAt || l.qualifiedAt).length;
    const qualified = mine.filter((l) => l.qualifiedAt).length;
    const visited = mine.filter((l) => l.visitedAt).length;
    const value = sold.reduce((a, l) => a + sales.get(l.id)!.value, 0);
    return {
      month: key, label: monthLabel(m), leads: n, contacted, qualified, visited, sold: sold.length,
      contactedPct: rate(contacted, n), qualifiedPct: rate(qualified, n), visitedPct: rate(visited, n), soldPct: rate(sold.length, n),
      saleValue: round2(value), daysToSale: median(days),
    };
  });
  return { rows, from: monthKey(months[0]), to: monthKey(months[months.length - 1]) };
}

/**
 * Speed to lead per current owner for enquiries received in the period: time from the enquiry to the first call,
 * WhatsApp, email or meeting recorded by a person. Imported legacy leads are left out (their history has no real times).
 */
export async function speedToLead(range: string | undefined, from: string | undefined, to: string | undefined, f: AnalyticsFilters) {
  await requirePermission("reports", "view");
  const r = resolveRange(range ?? "last30", from, to);
  const leads = await prisma.lead.findMany({
    where: { AND: [baseWhere(f), { importBatchId: null }, r.from || r.to ? { receivedAt: { ...(r.from ? { gte: r.from } : {}), ...(r.to ? { lt: r.to } : {}) } } : {}] },
    select: { id: true, receivedAt: true, assigneeId: true },
  });
  const first = await firstResponse(leads.map((l) => l.id));
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(leads.map((l) => l.assigneeId).filter(Boolean) as string[])] } }, select: { id: true, name: true } });
  const names = new Map(users.map((u) => [u.id, u.name]));
  const groups = new Map<string, typeof leads>();
  for (const l of leads) {
    const k = l.assigneeId ?? "none";
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  const summarise = (ls: typeof leads) => {
    const mins = ls.filter((l) => first.has(l.id)).map((l) => Math.max(0, (first.get(l.id)!.getTime() - l.receivedAt.getTime()) / MIN));
    return {
      leads: ls.length, responded: mins.length, notYet: ls.length - mins.length,
      medianMinutes: median(mins) == null ? null : Math.round(median(mins)!),
      within1h: rate(mins.filter((m) => m <= 60).length, ls.length),
      within24h: rate(mins.filter((m) => m <= 1440).length, ls.length),
    };
  };
  const rows = [...groups.entries()].map(([id, ls]) => ({ id: id === "none" ? null : id, name: id === "none" ? "Unassigned" : names.get(id) ?? "Former user", ...summarise(ls) }));
  return { rows, overall: summarise(leads), period: r.label };
}

/**
 * Campaign return: spend in the period against what the campaign's enquiries in the period went on to produce
 * (confirmed sales, sales value, expected commission). Attribution is the lead's campaign.
 */
export async function campaignReturn(range: string | undefined, from: string | undefined, to: string | undefined, f: AnalyticsFilters) {
  await requirePermission("reports", "view");
  const r = resolveRange(range ?? "last90", from, to);
  const campaigns = await prisma.campaign.findMany({
    where: {
      ...(f.campaign ? { id: f.campaign } : {}),
      ...(f.project || f.developer ? { projects: { some: { project: { ...(f.project ? { id: f.project } : {}), ...(f.developer ? { developerId: f.developer } : {}) } } } } : {}),
    },
    select: { id: true, code: true, name: true, platform: true },
  });
  const ids = campaigns.map((c) => c.id);
  const spend = await effectiveSpend(ids, r);
  const leads = ids.length
    ? await prisma.lead.findMany({ where: { campaignId: { in: ids }, ...(r.from || r.to ? { receivedAt: { ...(r.from ? { gte: r.from } : {}), ...(r.to ? { lt: r.to } : {}) } } : {}) }, select: { id: true, campaignId: true } })
    : [];
  const sales = await salesByLead(leads.map((l) => l.id));
  const rows = campaigns.map((c) => {
    const mine = leads.filter((l) => l.campaignId === c.id);
    const sold = mine.filter((l) => sales.has(l.id));
    const value = sold.reduce((a, l) => a + sales.get(l.id)!.value, 0);
    const expected = sold.reduce((a, l) => a + sales.get(l.id)!.expected, 0);
    const s = spend.get(c.id) ?? 0;
    return {
      id: c.id, name: `${c.code} · ${c.name}`, platform: c.platform, spend: round2(s), leads: mine.length, sales: sold.reduce((a, l) => a + sales.get(l.id)!.sales, 0),
      saleValue: round2(value), expected: round2(expected), costPerSale: sold.length ? round2(s / sold.length) : null,
      returnRatio: s > 0 ? expected / s : null, net: round2(expected - s),
    };
  }).filter((x) => x.spend > 0 || x.leads > 0);
  return { rows, period: r.label };
}
