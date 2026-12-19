import "server-only";
import type { LeadSource, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { resolveRange } from "../date-range";
import { humanize, round2 } from "../format";
import { SALE_STATUSES, BOOKING_STATUS_LABEL, AGEING_BUCKETS } from "../finance-vocab";
import { LEAD_SOURCES, SOURCE_LABEL } from "../lead-vocab";
import { campaignMetrics, costPer, effectiveSpend, PLATFORM_LABEL, rate } from "../services/campaigns";
import { leadWhere } from "../services/leads";
import { bookingWhere, dateOnlyRange } from "../services/bookings";
import { commissionSummary } from "../services/receivables";
import { monthlyFinancials } from "../services/finance";
import { monthKey, nextMonth } from "../services/expenses";
import { followUpReport } from "../services/followups";
import { visitReport } from "../services/site-visits";
import { getDashboard } from "../services/dashboard";
import { campaignReturn, leadCohorts, speedToLead } from "../services/analytics";

export type ReportFilters = {
  range?: string; from?: string; to?: string; fromMonth?: string; toMonth?: string;
  developer?: string; project?: string; city?: string; campaign?: string; owner?: string; source?: string;
  status?: string; ptype?: string; category?: string;
};
export type FilterKey = "range" | "months" | "developer" | "project" | "city" | "campaign" | "owner" | "source" | "bookingStatus" | "ptype" | "category";
export type ColKind = "text" | "int" | "money" | "pct" | "date";
export type Row = Record<string, string | number | null>;
export type Col = { key: string; label: string; kind: ColKind; href?: (r: Row) => string | null; sub?: string; total?: boolean; width?: number };
export type ReportResult = { rows: Row[]; totals?: Row | null; note?: string; period?: string };
export type ReportDef = {
  key: string; title: string; group: string; description: string;
  filters: FilterKey[]; defaultRange?: string; columns: Col[]; defaultSort: { key: string; dir: "asc" | "desc" };
  run: (f: ReportFilters) => Promise<ReportResult>;
};

// ───────────────────────── Helpers ─────────────────────────

const qs = (o: Record<string, string | number | null | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v != null && v !== "") q.set(k, String(v));
  return q.toString();
};
/** Period params to carry into a drill-down link. */
const per = (f: ReportFilters, def?: string) => ({ range: f.range ?? def, from: f.from, to: f.to });
const instantRange = (f: ReportFilters, def: string) => resolveRange(f.range ?? def, f.from, f.to);
const inRange = (r: { from: Date | null; to: Date | null }) => (r.from || r.to ? { ...(r.from ? { gte: r.from } : {}), ...(r.to ? { lt: r.to } : {}) } : undefined);
function projectWhere(f: ReportFilters): Prisma.ProjectWhereInput {
  return {
    isArchived: false,
    ...(f.project ? { id: f.project } : {}),
    ...(f.developer ? { developerId: f.developer } : {}),
    ...(f.city ? { city: { equals: f.city, mode: "insensitive" as const } } : {}),
  };
}
const sumBy = <T,>(xs: T[], fn: (x: T) => number) => round2(xs.reduce((a, x) => a + fn(x), 0));

// ───────────────────────── Reports ─────────────────────────

const developerPortfolio: ReportDef = {
  key: "developer-portfolio", group: "Portfolio", title: "Developer portfolio",
  description: "Each developer's projects, inventory, confirmed sales and commission position (as of today).",
  filters: ["developer", "city"], defaultSort: { key: "saleValue", dir: "desc" },
  columns: [
    { key: "name", label: "Developer", kind: "text", href: (r) => `/developers/${r.id}`, sub: "status", width: 3 },
    { key: "city", label: "City", kind: "text" },
    { key: "projects", label: "Projects", kind: "int", href: (r) => `/projects?developer=${r.id}` },
    { key: "units", label: "Units", kind: "int", href: (r) => `/inventory?developer=${r.id}` },
    { key: "available", label: "Available", kind: "int", href: (r) => `/inventory?developer=${r.id}&status=AVAILABLE` },
    { key: "sales", label: "Confirmed sales", kind: "int", href: (r) => `/bookings?view=active&range=all&developer=${r.id}` },
    { key: "saleValue", label: "Sales value", kind: "money" },
    { key: "expected", label: "Expected commission", kind: "money" },
    { key: "received", label: "Commission received", kind: "money", href: (r) => `/commission/receipts?developer=${r.id}` },
    { key: "outstanding", label: "Outstanding", kind: "money", href: (r) => `/commission/invoices?view=open&developer=${r.id}` },
  ],
  async run(f) {
    const devs = await prisma.developer.findMany({
      where: { isArchived: false, ...(f.developer ? { id: f.developer } : {}), ...(f.city ? { city: { equals: f.city, mode: "insensitive" } } : {}) },
      select: { id: true, companyName: true, city: true, status: true },
    });
    const ids = devs.map((d) => d.id);
    const [projects, units, bookings, invoices] = await Promise.all([
      prisma.project.groupBy({ by: ["developerId"], where: { developerId: { in: ids }, isArchived: false }, _count: { _all: true } }),
      prisma.unit.findMany({ where: { project: { developerId: { in: ids }, isArchived: false } }, select: { status: true, project: { select: { developerId: true } } } }),
      prisma.booking.findMany({ where: { status: { in: SALE_STATUSES }, project: { developerId: { in: ids } } }, select: { saleValue: true, expectedCommission: true, project: { select: { developerId: true } } } }),
      prisma.commissionInvoice.groupBy({ by: ["developerId"], where: { developerId: { in: ids }, status: { not: "CANCELLED" } }, _sum: { totalAmount: true, amountReceived: true } }),
    ]);
    return {
      rows: devs.map((d) => {
        const u = units.filter((x) => x.project.developerId === d.id);
        const b = bookings.filter((x) => x.project.developerId === d.id);
        const inv = invoices.find((x) => x.developerId === d.id);
        const received = Number(inv?._sum.amountReceived ?? 0);
        return {
          id: d.id, name: d.companyName, city: d.city, status: humanize(d.status),
          projects: projects.find((p) => p.developerId === d.id)?._count._all ?? 0,
          units: u.length, available: u.filter((x) => x.status === "AVAILABLE").length,
          sales: b.length, saleValue: sumBy(b, (x) => Number(x.saleValue)), expected: sumBy(b, (x) => Number(x.expectedCommission ?? 0)),
          received, outstanding: round2(Number(inv?._sum.totalAmount ?? 0) - received),
        };
      }),
    };
  },
};

const projectPerformance: ReportDef = {
  key: "project-performance", group: "Portfolio", title: "Project performance",
  description: "Leads, completed site visits and confirmed sales per project in the period, with lead-to-sale conversion and units still available.",
  filters: ["range", "developer", "project", "city"], defaultRange: "last30", defaultSort: { key: "leads", dir: "desc" },
  columns: [
    { key: "name", label: "Project", kind: "text", href: (r) => `/projects/${r.id}`, sub: "developer", width: 3 },
    { key: "city", label: "City", kind: "text" },
    { key: "leads", label: "Leads received", kind: "int", href: (r) => `/leads?${qs({ project: r.id as string, range: r._range as string, from: r._from as string, to: r._to as string })}` },
    { key: "visits", label: "Visits completed", kind: "int", href: (r) => `/site-visits?view=completed&project=${r.id}` },
    { key: "sales", label: "Confirmed sales", kind: "int", href: (r) => `/bookings?${qs({ view: "active", project: r.id as string, range: r._range as string, from: r._from as string, to: r._to as string })}` },
    { key: "saleValue", label: "Sales value", kind: "money" },
    { key: "expected", label: "Expected commission", kind: "money" },
    { key: "conversion", label: "Lead → sale", kind: "pct", total: false },
    { key: "available", label: "Units available", kind: "int", href: (r) => `/inventory?project=${r.id}&status=AVAILABLE` },
  ],
  async run(f) {
    const r = instantRange(f, "last30");
    const ins = inRange(r);
    const pw = projectWhere(f);
    const bd = dateOnlyRange(f.range ?? "last30", f.from, f.to);
    const projects = await prisma.project.findMany({ where: pw, select: { id: true, name: true, city: true, developer: { select: { companyName: true } } } });
    const ids = projects.map((p) => p.id);
    const [leads, visits, sales, avail] = await Promise.all([
      prisma.lead.groupBy({ by: ["projectId"], where: { projectId: { in: ids }, ...(ins ? { receivedAt: ins } : {}) }, _count: { _all: true } }),
      prisma.siteVisit.groupBy({ by: ["projectId"], where: { projectId: { in: ids }, status: "COMPLETED", ...(ins ? { visitedAt: ins } : {}) }, _count: { _all: true } }),
      prisma.booking.groupBy({ by: ["projectId"], where: { projectId: { in: ids }, status: { in: SALE_STATUSES }, ...(bd ? { bookingDate: bd } : {}) }, _count: { _all: true }, _sum: { saleValue: true, expectedCommission: true } }),
      prisma.unit.groupBy({ by: ["projectId"], where: { projectId: { in: ids }, status: "AVAILABLE" }, _count: { _all: true } }),
    ]);
    const rows = projects.map((p) => {
      const l = leads.find((x) => x.projectId === p.id)?._count._all ?? 0;
      const s = sales.find((x) => x.projectId === p.id);
      const n = s?._count._all ?? 0;
      return {
        id: p.id, name: p.name, developer: p.developer.companyName, city: p.city, leads: l,
        visits: visits.find((x) => x.projectId === p.id)?._count._all ?? 0,
        sales: n, saleValue: Number(s?._sum.saleValue ?? 0), expected: Number(s?._sum.expectedCommission ?? 0),
        conversion: rate(n, l), available: avail.find((x) => x.projectId === p.id)?._count._all ?? 0,
        _range: f.range ?? "last30", _from: f.from ?? null, _to: f.to ?? null,
      };
    });
    const tl = rows.reduce((a, x) => a + x.leads, 0), ts = rows.reduce((a, x) => a + x.sales, 0);
    return { rows, period: r.label, totals: { conversion: rate(ts, tl) } };
  },
};

const inventoryAvailability: ReportDef = {
  key: "inventory-availability", group: "Portfolio", title: "Inventory availability",
  description: "Unit status per project as of now, with the listed value of what is still available.",
  filters: ["developer", "project", "city", "ptype"], defaultSort: { key: "available", dir: "desc" },
  columns: [
    { key: "name", label: "Project", kind: "text", href: (r) => `/projects/${r.id}`, sub: "developer", width: 3 },
    { key: "city", label: "City", kind: "text" },
    { key: "total", label: "Units", kind: "int", href: (r) => `/inventory?project=${r.id}${r._type ? `&type=${r._type}` : ""}` },
    { key: "available", label: "Available", kind: "int", href: (r) => `/inventory?project=${r.id}&status=AVAILABLE${r._type ? `&type=${r._type}` : ""}` },
    { key: "onHold", label: "On hold", kind: "int", href: (r) => `/inventory?project=${r.id}&status=ON_HOLD` },
    { key: "booked", label: "Booked", kind: "int", href: (r) => `/inventory?project=${r.id}&status=BOOKED` },
    { key: "sold", label: "Sold", kind: "int", href: (r) => `/inventory?project=${r.id}&status=SOLD` },
    { key: "availablePct", label: "Available %", kind: "pct", total: false },
    { key: "availableValue", label: "Available value", kind: "money" },
    { key: "verified", label: "Last verified", kind: "date", total: false },
  ],
  async run(f) {
    const type = f.ptype && ["APARTMENT", "VILLA", "PLOT"].includes(f.ptype) ? (f.ptype as "PLOT") : undefined;
    const projects = await prisma.project.findMany({ where: projectWhere(f), select: { id: true, name: true, city: true, lastVerifiedAt: true, developer: { select: { companyName: true } } } });
    const units = await prisma.unit.groupBy({ by: ["projectId", "status"], where: { projectId: { in: projects.map((p) => p.id) }, ...(type ? { propertyType: type } : {}) }, _count: { _all: true }, _sum: { price: true } });
    const rows = projects.map((p) => {
      const u = units.filter((x) => x.projectId === p.id);
      const c = (s: string) => u.find((x) => x.status === s)?._count._all ?? 0;
      const total = u.reduce((a, x) => a + x._count._all, 0);
      return {
        id: p.id, name: p.name, developer: p.developer.companyName, city: p.city, total, available: c("AVAILABLE"), onHold: c("ON_HOLD"), booked: c("BOOKED"), sold: c("SOLD"),
        availablePct: rate(c("AVAILABLE"), total), availableValue: Number(u.find((x) => x.status === "AVAILABLE")?._sum.price ?? 0),
        verified: p.lastVerifiedAt ? p.lastVerifiedAt.toISOString() : null, _type: type ?? null,
      };
    }).filter((r) => r.total > 0 || !type);
    const t = rows.reduce((a, x) => a + x.total, 0), av = rows.reduce((a, x) => a + x.available, 0);
    return { rows, totals: { availablePct: rate(av, t) } };
  },
};

async function campaignsFor(f: ReportFilters) {
  const pw = f.project || f.developer || f.city ? projectWhere(f) : null;
  return prisma.campaign.findMany({
    where: { isArchived: false, status: { not: "DRAFT" }, ...(f.campaign ? { id: f.campaign } : {}), ...(pw ? { projects: { some: { project: pw } } } : {}) },
    select: { id: true, code: true, name: true, platform: true, status: true, approvedBudget: true, allocatedBudget: true, startDate: true },
  });
}

const campaignPerformance: ReportDef = {
  key: "campaign-performance", group: "Marketing", title: "Marketing campaign performance",
  description: "Spend and lead results per campaign for leads received in the period, with cost per lead, qualified lead and booking.",
  filters: ["range", "developer", "project", "campaign"], defaultRange: "last30", defaultSort: { key: "spend", dir: "desc" },
  columns: [
    { key: "name", label: "Campaign", kind: "text", href: (r) => `/marketing/${r.id}`, sub: "platform", width: 3 },
    { key: "status", label: "Status", kind: "text" },
    { key: "spend", label: "Spend", kind: "money" },
    { key: "leads", label: "Leads", kind: "int", href: (r) => `/leads?${qs({ campaign: r.id as string, range: r._range as string, from: r._from as string, to: r._to as string })}` },
    { key: "qualified", label: "Qualified", kind: "int" },
    { key: "visits", label: "Visited", kind: "int" },
    { key: "bookings", label: "Booked", kind: "int" },
    { key: "cpl", label: "Cost / lead", kind: "money", total: false },
    { key: "cpq", label: "Cost / qualified", kind: "money", total: false },
    { key: "cpb", label: "Cost / booking", kind: "money", total: false },
    { key: "conv", label: "Lead → booked", kind: "pct", total: false },
  ],
  async run(f) {
    const r = instantRange(f, "last30");
    const cs = await campaignsFor(f);
    const m = await campaignMetrics(cs.map((c) => c.id), r);
    const rows = cs.map((c) => {
      const x = m.get(c.id)!;
      return {
        id: c.id, name: c.name, platform: PLATFORM_LABEL[c.platform], status: humanize(c.status), spend: round2(x.spend), leads: x.leads, qualified: x.qualified, visits: x.visits, bookings: x.bookings,
        cpl: costPer(x.spend, x.leads), cpq: costPer(x.spend, x.qualified), cpb: costPer(x.spend, x.bookings), conv: rate(x.bookings, x.leads),
        _range: f.range ?? "last30", _from: f.from ?? null, _to: f.to ?? null,
      };
    });
    const s = sumBy(rows, (x) => x.spend), l = rows.reduce((a, x) => a + x.leads, 0), q = rows.reduce((a, x) => a + x.qualified, 0), b = rows.reduce((a, x) => a + x.bookings, 0);
    return { rows, period: r.label, totals: { cpl: costPer(s, l), cpq: costPer(s, q), cpb: costPer(s, b), conv: rate(b, l) } };
  },
};

const adSpend: ReportDef = {
  key: "ad-spend", group: "Marketing", title: "Advertising spend",
  description: "Advertising spend per campaign in the period against its budget and lifetime spend. Synced and manual spend for the same day is never counted twice.",
  filters: ["range", "developer", "project", "campaign"], defaultRange: "thisMonth", defaultSort: { key: "spend", dir: "desc" },
  columns: [
    { key: "name", label: "Campaign", kind: "text", href: (r) => `/marketing/${r.id}`, sub: "platform", width: 3 },
    { key: "status", label: "Status", kind: "text" },
    { key: "spend", label: "Spend in period", kind: "money" },
    { key: "lifetime", label: "Spend to date", kind: "money" },
    { key: "budget", label: "Budget", kind: "money" },
    { key: "balance", label: "Budget left", kind: "money" },
    { key: "used", label: "Budget used", kind: "pct", total: false },
  ],
  async run(f) {
    const r = instantRange(f, "thisMonth");
    const cs = await campaignsFor(f);
    const ids = cs.map((c) => c.id);
    const [inPer, life] = await Promise.all([effectiveSpend(ids, r), effectiveSpend(ids)]);
    const rows = cs.map((c) => {
      const budget = c.allocatedBudget ?? c.approvedBudget;
      const lt = round2(life.get(c.id) ?? 0);
      return {
        id: c.id, name: c.name, platform: PLATFORM_LABEL[c.platform], status: humanize(c.status), spend: round2(inPer.get(c.id) ?? 0), lifetime: lt,
        budget: budget == null ? null : Number(budget), balance: budget == null ? null : round2(Number(budget) - lt), used: budget ? lt / Number(budget) : null,
      };
    }).filter((x) => x.spend > 0 || x.lifetime > 0 || x.budget);
    return { rows, period: r.label };
  },
};

const STAGE_DEFS = [
  ["received", "Leads received", null],
  ["contacted", "Contacted", null],
  ["qualified", "Qualified", null],
  ["visitScheduled", "Site visit scheduled", null],
  ["visited", "Site visit completed", null],
  ["booked", "Booked", "BOOKED"],
] as const;

const leadFunnel: ReportDef = {
  key: "lead-funnel", group: "Leads & CRM", title: "Lead funnel",
  description: "How far leads received in the period progressed. A lead counts at a stage if it reached it, even if it later moved on.",
  filters: ["range", "developer", "project", "source", "campaign", "owner"], defaultRange: "last30", defaultSort: { key: "order", dir: "asc" },
  columns: [
    { key: "stage", label: "Stage", kind: "text", href: (r) => `/leads?${qs({ range: r._range as string, from: r._from as string, to: r._to as string, project: r._project as string, source: r._source as string, campaign: r._campaign as string, assignee: r._owner as string, status: r._status as string })}`, width: 3 },
    { key: "count", label: "Leads", kind: "int", total: false },
    { key: "ofReceived", label: "% of received", kind: "pct", total: false },
    { key: "ofPrevious", label: "% of previous stage", kind: "pct", total: false },
  ],
  async run(f) {
    const d = await getDashboard({ range: f.range ?? "last30", from: f.from, to: f.to, developer: f.developer, project: f.project, source: f.source, campaign: f.campaign, owner: f.owner });
    const counts: Record<string, number> = { received: d.leads.total, ...d.leads.stages };
    let prev: number | null = null;
    const rows = STAGE_DEFS.map(([k, label, status], i) => {
      const n = counts[k] ?? 0;
      const row = { order: i, stage: label, count: n, ofReceived: rate(n, d.leads.total), ofPrevious: prev == null ? null : rate(n, prev), _range: f.range ?? "last30", _from: f.from ?? null, _to: f.to ?? null, _project: f.project ?? null, _source: f.source ?? null, _campaign: f.campaign ?? null, _owner: f.owner ?? null, _status: status };
      prev = n;
      return row;
    });
    return { rows, period: d.range.label, totals: null };
  },
};

const leadSource: ReportDef = {
  key: "lead-source", group: "Leads & CRM", title: "Lead source performance",
  description: "Leads received in the period by source, and how many were contacted, qualified, visited and booked.",
  filters: ["range", "developer", "project", "campaign", "owner"], defaultRange: "last30", defaultSort: { key: "leads", dir: "desc" },
  columns: [
    { key: "label", label: "Source", kind: "text", href: (r) => `/leads?${qs({ source: r.source as string, range: r._range as string, from: r._from as string, to: r._to as string })}`, width: 2 },
    { key: "leads", label: "Leads", kind: "int" },
    { key: "contacted", label: "Contacted", kind: "int" },
    { key: "qualified", label: "Qualified", kind: "int" },
    { key: "visited", label: "Visited", kind: "int" },
    { key: "booked", label: "Booked", kind: "int", href: (r) => `/leads?${qs({ source: r.source as string, status: "BOOKED", range: r._range as string, from: r._from as string, to: r._to as string })}` },
    { key: "qualRate", label: "Qualified %", kind: "pct", total: false },
    { key: "conv", label: "Conversion %", kind: "pct", total: false },
  ],
  async run(f) {
    const r = instantRange(f, "last30");
    const ins = inRange(r);
    const base = leadWhere({ developer: f.developer, project: f.project, campaign: f.campaign, assignee: f.owner });
    const where: Prisma.LeadWhereInput = ins ? { AND: [base, { receivedAt: ins }] } : base;
    const g = (extra: Prisma.LeadWhereInput) => prisma.lead.groupBy({ by: ["source"], where: { AND: [where, extra] }, _count: { _all: true } });
    const [all, contacted, qualified, visited, booked] = await Promise.all([
      g({}), g({ OR: [{ contactedAt: { not: null } }, { qualifiedAt: { not: null } }] }), g({ qualifiedAt: { not: null } }), g({ visitedAt: { not: null } }), g({ OR: [{ bookedAt: { not: null } }, { status: "BOOKED" }] }),
    ]);
    const c = (rows: typeof all, s: LeadSource) => rows.find((x) => x.source === s)?._count._all ?? 0;
    const rows = LEAD_SOURCES.map((s) => ({
      source: s, label: SOURCE_LABEL[s], leads: c(all, s), contacted: c(contacted, s), qualified: c(qualified, s), visited: c(visited, s), booked: c(booked, s),
      qualRate: rate(c(qualified, s), c(all, s)), conv: rate(c(booked, s), c(all, s)), _range: f.range ?? "last30", _from: f.from ?? null, _to: f.to ?? null,
    })).filter((x) => x.leads > 0);
    const L = rows.reduce((a, x) => a + x.leads, 0);
    return { rows, period: r.label, totals: { qualRate: rate(rows.reduce((a, x) => a + x.qualified, 0), L), conv: rate(rows.reduce((a, x) => a + x.booked, 0), L) } };
  },
};

const employeeLeads: ReportDef = {
  key: "employee-leads", group: "Leads & CRM", title: "Employee-wise lead performance",
  description: "Per employee: open leads owned now, and for the period the leads received, interactions, calls, follow-ups, visits, qualified leads and confirmed sales.",
  filters: ["range", "developer", "project", "source", "campaign", "owner"], defaultRange: "last30", defaultSort: { key: "received", dir: "desc" },
  columns: [
    { key: "name", label: "Employee", kind: "text", href: (r) => `/leads?assignee=${r.id}&status=open`, width: 2 },
    { key: "open", label: "Open leads owned", kind: "int" },
    { key: "received", label: "Leads received", kind: "int" },
    { key: "activities", label: "Interactions", kind: "int" },
    { key: "calls", label: "Calls", kind: "int" },
    { key: "connected", label: "Connected", kind: "int" },
    { key: "followUps", label: "Follow-ups done", kind: "int", href: (r) => `/follow-ups?view=completed&assignee=${r.id}` },
    { key: "visits", label: "Visits completed", kind: "int", href: (r) => `/site-visits?view=completed&coordinator=${r.id}` },
    { key: "qualified", label: "Qualified", kind: "int" },
    { key: "booked", label: "Confirmed sales", kind: "int", href: (r) => `/bookings?${qs({ view: "active", owner: r.id as string, range: r._range as string, from: r._from as string, to: r._to as string })}` },
    { key: "salesValue", label: "Sales value", kind: "money" },
  ],
  async run(f) {
    const d = await getDashboard({ range: f.range ?? "last30", from: f.from, to: f.to, developer: f.developer, project: f.project, source: f.source, campaign: f.campaign, owner: f.owner });
    return { rows: d.leads.team.map((u) => ({ ...u, _range: f.range ?? "last30", _from: f.from ?? null, _to: f.to ?? null })), period: d.range.label };
  },
};

const followUpPerformance: ReportDef = {
  key: "follow-up-performance", group: "Leads & CRM", title: "Follow-up performance",
  description: "Follow-ups due in the period per owner: completed, on time, missed and postponed, plus what is open and overdue now.",
  filters: ["range"], defaultRange: "last30", defaultSort: { key: "due", dir: "desc" },
  columns: [
    { key: "name", label: "Owner", kind: "text", href: (r) => (r.id ? `/follow-ups?view=all&assignee=${r.id}` : "/follow-ups?view=unassigned"), width: 2 },
    { key: "due", label: "Due in period", kind: "int" },
    { key: "completed", label: "Completed", kind: "int" },
    { key: "onTime", label: "On time", kind: "int" },
    { key: "onTimeRate", label: "On-time %", kind: "pct", total: false },
    { key: "missed", label: "Missed", kind: "int" },
    { key: "cancelled", label: "Cancelled", kind: "int" },
    { key: "postponed", label: "Postponed", kind: "int" },
    { key: "openNow", label: "Open now", kind: "int" },
    { key: "overdueNow", label: "Overdue now", kind: "int", href: (r) => (r.id ? `/follow-ups?view=overdue&assignee=${r.id}` : null) },
  ],
  async run(f) {
    const r = await followUpReport(f.range ?? "last30", f.from, f.to);
    const rows = r.rows.map((x) => ({ id: x.assigneeId, name: x.name, due: x.due, completed: x.completed, onTime: x.onTime, onTimeRate: rate(x.onTime, x.completed), missed: x.missed, cancelled: x.cancelled, postponed: x.postponed, openNow: x.openNow, overdueNow: x.overdueNow }));
    return { rows, period: r.range.label, totals: { onTimeRate: rate(rows.reduce((a, x) => a + x.onTime, 0), rows.reduce((a, x) => a + x.completed, 0)) } };
  },
};

const siteVisitPerformance: ReportDef = {
  key: "site-visit-performance", group: "Leads & CRM", title: "Site visit performance",
  description: "Visits scheduled in the period per project: completed, cancelled, no-show and still open, and customers booked after a completed visit. A rescheduled visit counts once.",
  filters: ["range"], defaultRange: "last30", defaultSort: { key: "scheduled", dir: "desc" },
  columns: [
    { key: "label", label: "Project", kind: "text", href: (r) => `/site-visits?view=all&project=${r.id}`, width: 3 },
    { key: "scheduled", label: "Scheduled", kind: "int" },
    { key: "completed", label: "Completed", kind: "int", href: (r) => `/site-visits?view=completed&project=${r.id}` },
    { key: "cancelled", label: "Cancelled", kind: "int" },
    { key: "noShow", label: "No-show", kind: "int" },
    { key: "open", label: "Still open", kind: "int" },
    { key: "completion", label: "Completion %", kind: "pct", total: false },
    { key: "booked", label: "Booked after visit", kind: "int" },
  ],
  async run(f) {
    const r = await visitReport(f.range ?? "last30", f.from, f.to);
    const rows = r.projects.map((p) => ({ id: p.id, label: p.label, scheduled: p.scheduled, completed: p.completed, cancelled: p.cancelled, noShow: p.noShow, open: p.open, completion: rate(p.completed, p.scheduled), booked: p.booked }));
    return { rows, period: r.range.label, totals: { completion: rate(r.total.completed, r.total.scheduled) }, note: `${r.rescheduled} visit(s) were rescheduled in the period and are counted once, under their latest date.` };
  },
};

const bookingSales: ReportDef = {
  key: "booking-sales", group: "Sales & Finance", title: "Booking & sales",
  description: "Bookings dated in the period. By default only confirmed and registered bookings (sales); cancelled bookings are listed only when chosen and never counted as sales.",
  filters: ["range", "developer", "project", "city", "owner", "ptype", "bookingStatus"], defaultRange: "thisMonth", defaultSort: { key: "bookingDate", dir: "desc" },
  columns: [
    { key: "code", label: "Booking", kind: "text", href: (r) => `/bookings/${r.id}`, sub: "developerRef" },
    { key: "bookingDate", label: "Booked", kind: "date" },
    { key: "customer", label: "Customer", kind: "text", href: (r) => `/leads/${r.leadId}`, sub: "leadCode", width: 2 },
    { key: "project", label: "Project", kind: "text", sub: "developer", width: 2 },
    { key: "unit", label: "Unit", kind: "text" },
    { key: "owner", label: "Owner", kind: "text" },
    { key: "saleValue", label: "Sale value", kind: "money" },
    { key: "expected", label: "Expected commission", kind: "money" },
    { key: "rule", label: "Rule", kind: "text" },
    { key: "status", label: "Status", kind: "text" },
  ],
  async run(f) {
    const view = f.status && ["active", "INITIATED", "CONFIRMED", "REGISTERED", "CANCELLED", "all"].includes(f.status) ? f.status : "active";
    const rows = await prisma.booking.findMany({
      where: bookingWhere({ view, developer: f.developer, project: f.project, city: f.city, owner: f.owner, ptype: f.ptype, range: f.range ?? "thisMonth", from: f.from, to: f.to }),
      include: { lead: { select: { id: true, code: true, customer: { select: { name: true } }, assignee: { select: { name: true } } } }, project: { select: { name: true, developer: { select: { companyName: true } } } }, unit: { select: { unitNumber: true } }, commissionRule: { select: { code: true, version: true } } },
      take: 50_000,
    });
    return {
      period: resolveRange(f.range ?? "thisMonth", f.from, f.to).label,
      rows: rows.map((b) => ({
        id: b.id, code: b.code, developerRef: b.developerRef, bookingDate: b.bookingDate.toISOString(), leadId: b.lead.id, leadCode: b.lead.code, customer: b.lead.customer.name,
        project: b.project.name, developer: b.project.developer.companyName, unit: b.unit.unitNumber, owner: b.lead.assignee?.name ?? "—",
        saleValue: Number(b.saleValue), expected: b.status === "CANCELLED" ? null : Number(b.expectedCommission ?? 0), rule: b.commissionRule ? `${b.commissionRule.code} v${b.commissionRule.version}` : "—", status: BOOKING_STATUS_LABEL[b.status],
      })),
      note: view === "CANCELLED" || view === "all" ? "Cancelled bookings are shown for history; their sale value is not a sale." : undefined,
    };
  },
};

const commissionReceivables: ReportDef = {
  key: "commission-receivables", group: "Sales & Finance", title: "Commission receivables",
  description: "Project-wise commission as of today: expected, earned, invoiced, received and outstanding, with outstanding aged by days past the invoice due date.",
  filters: ["developer", "project", "city"], defaultSort: { key: "outstanding", dir: "desc" },
  columns: [
    { key: "project", label: "Project", kind: "text", href: (r) => `/commission/invoices?view=all&project=${r.projectId}`, sub: "developer", width: 3 },
    { key: "bookings", label: "Sales", kind: "int" },
    { key: "expected", label: "Expected", kind: "money" },
    { key: "earned", label: "Earned", kind: "money" },
    { key: "invoiced", label: "Invoiced (excl. tax)", kind: "money" },
    { key: "toInvoice", label: "Not invoiced", kind: "money" },
    { key: "received", label: "Received", kind: "money" },
    { key: "outstanding", label: "Outstanding", kind: "money", href: (r) => `/commission/invoices?view=open&project=${r.projectId}` },
    ...AGEING_BUCKETS.map((b) => ({ key: `age_${b.key}`, label: b.label, kind: "money" as const })),
  ],
  async run(f) {
    const s = await commissionSummary({ developer: f.developer, project: f.project, city: f.city });
    return {
      rows: s.rows.map((r) => ({
        projectId: r.projectId, project: r.project, developer: r.developer, bookings: r.bookings, expected: r.expected, earned: r.earned, invoiced: r.invoiced, toInvoice: r.toInvoice,
        received: r.received, outstanding: r.outstanding, ...Object.fromEntries(AGEING_BUCKETS.map((b) => [`age_${b.key}`, round2(r.ageing[b.key])])),
      })),
      period: "As of today",
    };
  },
};

const expenseReport: ReportDef = {
  key: "expenses", group: "Sales & Finance", title: "Expense report",
  description: "Operating expenses by category in the period: approved (counted), awaiting approval and rejected, against the monthly budgets of the months in the period.",
  filters: ["range", "project", "category"], defaultRange: "thisMonth", defaultSort: { key: "approved", dir: "desc" },
  columns: [
    { key: "name", label: "Category", kind: "text", href: (r) => `/finance/expenses?${qs({ view: "APPROVED", category: r.id as string, range: r._range as string, from: r._from as string, to: r._to as string })}`, width: 2 },
    { key: "count", label: "Approved expenses", kind: "int" },
    { key: "approved", label: "Approved", kind: "money" },
    { key: "pending", label: "Awaiting approval", kind: "money" },
    { key: "rejected", label: "Rejected", kind: "money" },
    { key: "budget", label: "Budget", kind: "money" },
    { key: "variance", label: "Budget left", kind: "money" },
  ],
  async run(f) {
    const range = f.range ?? "thisMonth";
    const d = dateOnlyRange(range, f.from, f.to);
    const where: Prisma.ExpenseWhereInput = { ...(d ? { expenseDate: d } : {}), ...(f.project ? { projectId: f.project } : {}), ...(f.category ? { categoryId: f.category } : {}) };
    const [cats, g] = await Promise.all([
      prisma.expenseCategory.findMany({ where: f.category ? { id: f.category } : {}, orderBy: { name: "asc" } }),
      prisma.expense.groupBy({ by: ["categoryId", "status"], where, _count: { _all: true }, _sum: { amount: true } }),
    ]);
    // Budgets of every month that starts inside the period (budgets are monthly, company-wide).
    const months: Date[] = [];
    const lo = d?.gte instanceof Date ? d.gte : null, hi = d?.lt instanceof Date ? d.lt : null;
    if (lo && hi) for (let m = new Date(Date.UTC(lo.getUTCFullYear(), lo.getUTCMonth(), 1)); m < hi && months.length < 60; m = nextMonth(m)) if (m >= lo) months.push(m);
    const budgets = months.length && !f.project ? await prisma.expenseBudget.groupBy({ by: ["categoryId"], where: { month: { in: months } }, _sum: { amount: true } }) : [];
    const rows = cats.map((c) => {
      const s = (st: string) => g.find((x) => x.categoryId === c.id && x.status === st);
      const approved = Number(s("APPROVED")?._sum.amount ?? 0);
      const b = budgets.find((x) => x.categoryId === c.id);
      const budget = b ? Number(b._sum.amount ?? 0) : null;
      return {
        id: c.id, name: c.name, count: s("APPROVED")?._count._all ?? 0, approved, pending: Number(s("SUBMITTED")?._sum.amount ?? 0), rejected: Number(s("REJECTED")?._sum.amount ?? 0),
        budget, variance: budget == null ? null : round2(budget - approved), _range: range, _from: f.from ?? null, _to: f.to ?? null,
      };
    }).filter((r) => r.count || r.pending || r.rejected || r.budget);
    return {
      rows, period: resolveRange(range, f.from, f.to).label,
      note: f.project ? "Budgets are company-wide per category, so they are not shown when filtering by project." : months.length ? `Budgets cover ${months.map(monthKey).join(", ")}.` : "Budgets are shown when the period covers whole months.",
    };
  },
};

const monthlyFinancial: ReportDef = {
  key: "monthly-financial", group: "Sales & Finance", title: "Monthly financial report",
  description: "Per month: confirmed sales, commission expected, invoiced and received, advertising spend, approved operating expenses and cash-basis net income.",
  filters: ["months", "developer", "project"], defaultSort: { key: "month", dir: "desc" },
  columns: [
    { key: "label", label: "Month", kind: "text" },
    { key: "bookings", label: "Sales", kind: "int" },
    { key: "saleValue", label: "Sales value", kind: "money" },
    { key: "expected", label: "Commission expected", kind: "money" },
    { key: "invoiced", label: "Invoiced", kind: "money" },
    { key: "received", label: "Received", kind: "money" },
    { key: "adSpend", label: "Ad spend", kind: "money" },
    { key: "opex", label: "Operating expenses", kind: "money" },
    { key: "net", label: "Net income", kind: "money" },
    { key: "outstandingEnd", label: "Outstanding at month end", kind: "money", total: false },
  ],
  async run(f) {
    const r = await monthlyFinancials(f.fromMonth, f.toMonth, { developer: f.developer, project: f.project });
    return { rows: r.rows, period: `${r.rows[0].label} to ${r.rows[r.rows.length - 1].label}`, note: "Net income = commission received − advertising spend − approved operating expenses (cash basis; revenue recognition is a BBIT Finance decision)." };
  },
};

// ───────────────────────── Advanced analytics (Phase 4) ─────────────────────────

const leadCohortReport: ReportDef = {
  key: "lead-cohorts", group: "Advanced analytics", title: "Lead cohorts by month",
  description: "Enquiries grouped by the month they were received, and how far each month's leads have got by today: contacted, qualified, visited and sold, with sales value and median days from enquiry to sale.",
  filters: ["months", "developer", "project", "source", "campaign", "owner"], defaultSort: { key: "month", dir: "desc" },
  columns: [
    { key: "label", label: "Received in", kind: "text", href: (r) => `/leads?${qs({ range: "custom", from: `${r.month}-01`, to: r._to as string, project: r._project as string, source: r._source as string, campaign: r._campaign as string, assignee: r._owner as string })}` },
    { key: "leads", label: "Leads", kind: "int" },
    { key: "contacted", label: "Contacted", kind: "int" },
    { key: "contactedPct", label: "Contacted %", kind: "pct", total: false },
    { key: "qualifiedPct", label: "Qualified %", kind: "pct", total: false },
    { key: "visitedPct", label: "Visited %", kind: "pct", total: false },
    { key: "sold", label: "Sold", kind: "int" },
    { key: "soldPct", label: "Lead → sale", kind: "pct", total: false },
    { key: "saleValue", label: "Sales value", kind: "money" },
    { key: "daysToSale", label: "Median days to sale", kind: "int", total: false },
  ],
  async run(f) {
    const r = await leadCohorts(f.fromMonth, f.toMonth, { developer: f.developer, project: f.project, source: f.source, campaign: f.campaign, owner: f.owner });
    const lastDay = (ym: string) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
    const rows = r.rows.map((x) => ({ ...x, _to: lastDay(x.month), _project: f.project ?? null, _source: f.source ?? null, _campaign: f.campaign ?? null, _owner: f.owner ?? null }));
    const L = rows.reduce((a, x) => a + x.leads, 0);
    const sum = (k: "qualified" | "visited") => r.rows.reduce((a, x) => a + x[k], 0);
    return {
      rows, period: `${rows[0].label} to ${rows[rows.length - 1].label}`,
      totals: { contactedPct: rate(rows.reduce((a, x) => a + x.contacted, 0), L), qualifiedPct: rate(sum("qualified"), L), visitedPct: rate(sum("visited"), L), soldPct: rate(rows.reduce((a, x) => a + x.sold, 0), L) },
      note: "A month's figures keep growing as its leads progress. Sold = leads with a confirmed or registered booking (cancelled bookings excluded).",
    };
  },
};

const speedToLeadReport: ReportDef = {
  key: "speed-to-lead", group: "Advanced analytics", title: "Speed to lead",
  description: "For enquiries received in the period, per current owner: how quickly the first call, WhatsApp, email or meeting was recorded.",
  filters: ["range", "developer", "project", "source", "campaign", "owner"], defaultRange: "last30", defaultSort: { key: "leads", dir: "desc" },
  columns: [
    { key: "name", label: "Owner", kind: "text", href: (r) => (r.id ? `/leads?${qs({ assignee: r.id as string, range: r._range as string, from: r._from as string, to: r._to as string })}` : "/leads?assignee=none"), width: 2 },
    { key: "leads", label: "Leads", kind: "int" },
    { key: "responded", label: "Responded", kind: "int" },
    { key: "notYet", label: "No response yet", kind: "int" },
    { key: "medianMinutes", label: "Median minutes to first response", kind: "int", total: false },
    { key: "within1h", label: "Within 1 hour", kind: "pct", total: false },
    { key: "within24h", label: "Within 24 hours", kind: "pct", total: false },
  ],
  async run(f) {
    const r = await speedToLead(f.range, f.from, f.to, { developer: f.developer, project: f.project, source: f.source, campaign: f.campaign, owner: f.owner });
    const rows = r.rows.map((x) => ({ ...x, _range: f.range ?? "last30", _from: f.from ?? null, _to: f.to ?? null }));
    return {
      rows, period: r.period,
      totals: { medianMinutes: r.overall.medianMinutes, within1h: r.overall.within1h, within24h: r.overall.within24h },
      note: "First response = the earliest call, WhatsApp, email or meeting recorded by a person on the lead. Leads from the legacy workbook import are excluded.",
    };
  },
};

const campaignReturnReport: ReportDef = {
  key: "campaign-return", group: "Advanced analytics", title: "Campaign return",
  description: "Advertising spend in the period against what the campaign's enquiries from the period went on to produce: confirmed sales, sales value and expected commission.",
  filters: ["range", "developer", "project", "campaign"], defaultRange: "last90", defaultSort: { key: "spend", dir: "desc" },
  columns: [
    { key: "name", label: "Campaign", kind: "text", href: (r) => `/marketing/${r.id}`, sub: "platform", width: 3 },
    { key: "spend", label: "Spend", kind: "money" },
    { key: "leads", label: "Leads", kind: "int", href: (r) => `/leads?${qs({ campaign: r.id as string, range: r._range as string, from: r._from as string, to: r._to as string })}` },
    { key: "sales", label: "Confirmed sales", kind: "int" },
    { key: "saleValue", label: "Sales value", kind: "money" },
    { key: "expected", label: "Expected commission", kind: "money" },
    { key: "costPerSale", label: "Spend per sale", kind: "money", total: false },
    { key: "returnRatio", label: "Commission ÷ spend", kind: "pct", total: false },
    { key: "net", label: "Commission − spend", kind: "money" },
  ],
  async run(f) {
    const r = await campaignReturn(f.range, f.from, f.to, { developer: f.developer, project: f.project, campaign: f.campaign });
    const rows = r.rows.map((x) => ({ ...x, platform: PLATFORM_LABEL[x.platform], _range: f.range ?? "last90", _from: f.from ?? null, _to: f.to ?? null }));
    const S = rows.reduce((a, x) => a + x.spend, 0);
    const E = rows.reduce((a, x) => a + x.expected, 0);
    const sales = rows.reduce((a, x) => a + x.sales, 0);
    return {
      rows, period: r.period,
      totals: { costPerSale: sales ? round2(S / sales) : null, returnRatio: S > 0 ? E / S : null },
      note: "Attribution is the campaign recorded on each lead. Expected commission is on confirmed sales and is not cash; recent periods understate it because leads are still progressing.",
    };
  },
};

export const REPORTS: ReportDef[] = [
  developerPortfolio, projectPerformance, inventoryAvailability,
  campaignPerformance, adSpend,
  leadFunnel, leadSource, employeeLeads, followUpPerformance, siteVisitPerformance,
  bookingSales, commissionReceivables, expenseReport, monthlyFinancial,
  leadCohortReport, speedToLeadReport, campaignReturnReport,
];
export const REPORT_GROUPS = ["Portfolio", "Marketing", "Leads & CRM", "Sales & Finance", "Advanced analytics"];
export const getReport = (key: string) => REPORTS.find((r) => r.key === key);

/** Run, sort and total a report. Totals sum int/money columns unless the column opts out; the report may override. */
export async function runReport(def: ReportDef, f: ReportFilters, sort?: string, dir?: string) {
  const res = await def.run(f);
  const col = def.columns.find((c) => c.key === sort) ?? def.columns.find((c) => c.key === def.defaultSort.key);
  const sortKey = col?.key ?? def.defaultSort.key;
  const d = dir === "asc" || dir === "desc" ? dir : sort ? (col && col.kind !== "text" ? "desc" : "asc") : def.defaultSort.dir;
  const rows = [...res.rows].sort((a, b) => {
    const x = a[sortKey], y = b[sortKey];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en-IN", { numeric: true });
    return d === "asc" ? c : -c;
  });
  let totals: Row | null = null;
  if (res.totals !== null && rows.length) {
    totals = {};
    for (const c of def.columns) if ((c.kind === "int" || c.kind === "money") && c.total !== false) totals[c.key] = round2(rows.reduce((a, r) => a + (typeof r[c.key] === "number" ? (r[c.key] as number) : 0), 0));
    Object.assign(totals, res.totals ?? {});
  }
  return { rows, totals, note: res.note, period: res.period, sort: sortKey, dir: d };
}
