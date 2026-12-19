import "server-only";
import type { LeadSource, LeadStatus, Prisma, UnitStatus } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { resolveRange } from "../date-range";
import { istToday as istDate } from "../format";
import { getSettings } from "../settings";
import { CLOSED_STATUSES, LEAD_SOURCES, LEAD_STATUSES, USER_ACTIVITY_TYPES, leadWhere } from "./leads";
import { costPer, effectiveSpend, leadResults, rate } from "./campaigns";
import { financeKpis, salesKpis } from "./finance";
import { SALE_STATUSES } from "../finance-vocab";
import { commissionSummary } from "./receivables";

export type DashFilters = {
  range?: string; from?: string; to?: string; developer?: string; project?: string; city?: string; ptype?: string;
  campaign?: string; source?: string; owner?: string; lstatus?: string;
};

/**
 * Phase 1A KPIs. Every number is an aggregate over live records — nothing is stored.
 * Point-in-time KPIs (portfolio, inventory) honour the dimension filters; period KPIs also honour the date range.
 */
export async function getDashboard(f: DashFilters) {
  await requirePermission("dashboard", "view");
  const range = resolveRange(f.range, f.from, f.to);
  const settings = await getSettings();
  const period = range.from || range.to ? { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } : undefined;

  const projectWhere: Prisma.ProjectWhereInput = { isArchived: false };
  if (f.developer) projectWhere.developerId = f.developer;
  if (f.project) projectWhere.id = f.project;
  if (f.city) projectWhere.city = { equals: f.city, mode: "insensitive" };

  const devWhere: Prisma.DeveloperWhereInput = { isArchived: false };
  if (f.developer) devWhere.id = f.developer;
  if (f.city) devWhere.OR = [{ city: { equals: f.city, mode: "insensitive" } }, { projects: { some: { city: { equals: f.city, mode: "insensitive" }, isArchived: false } } }];
  if (f.project) devWhere.projects = { some: { id: f.project } };

  const unitWhere: Prisma.UnitWhereInput = { project: projectWhere };
  if (f.ptype === "PLOT" || f.ptype === "APARTMENT" || f.ptype === "VILLA") unitWhere.propertyType = f.ptype;

  const staleBefore = new Date(Date.now() - settings.verificationStaleDays * 86400_000);

  const [
    devTotal, devActive, devByStatus, projTotal, projActive, projByCity, projStale,
    unitsByStatus, unitsByType, unitsByProject, newDevs, newProjects, newUnits, statusMoves, expiring, noRule,
  ] = await Promise.all([
    prisma.developer.count({ where: devWhere }),
    prisma.developer.count({ where: { ...devWhere, status: "ACTIVE" } }),
    prisma.developer.groupBy({ by: ["status"], where: devWhere, _count: { _all: true } }),
    prisma.project.count({ where: projectWhere }),
    prisma.project.count({ where: { ...projectWhere, status: "ACTIVE" } }),
    prisma.project.groupBy({ by: ["city"], where: projectWhere, _count: { _all: true }, orderBy: { _count: { city: "desc" } }, take: 10 }),
    prisma.project.count({ where: { ...projectWhere, OR: [{ lastVerifiedAt: null }, { lastVerifiedAt: { lt: staleBefore } }] } }),
    prisma.unit.groupBy({ by: ["status"], where: unitWhere, _count: { _all: true } }),
    prisma.unit.groupBy({ by: ["propertyType", "status"], where: unitWhere, _count: { _all: true } }),
    prisma.unit.groupBy({ by: ["projectId", "status"], where: unitWhere, _count: { _all: true } }),
    prisma.developer.count({ where: { ...devWhere, ...(period ? { createdAt: period } : {}) } }),
    prisma.project.count({ where: { ...projectWhere, ...(period ? { createdAt: period } : {}) } }),
    prisma.unit.count({ where: { ...unitWhere, ...(period ? { createdAt: period } : {}) } }),
    prisma.unitStatusHistory.groupBy({ by: ["toStatus"], where: { fromStatus: { not: null }, unit: unitWhere, ...(period ? { changedAt: period } : {}) }, _count: { _all: true } }),
    prisma.developer.count({ where: { ...devWhere, agreementExpiryDate: { lte: new Date(Date.now() + settings.agreementExpiryWarningDays * 86400_000) } } }),
    prisma.project.count({
      where: { ...projectWhere, commissionRules: { none: { effectiveFrom: { lte: istTodayDate() }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: istTodayDate() } }] } } },
    }),
  ]);

  const units = { AVAILABLE: 0, ON_HOLD: 0, BOOKED: 0, SOLD: 0, WITHDRAWN: 0 } as Record<UnitStatus, number>;
  for (const r of unitsByStatus) units[r.status] = r._count._all;
  const unitTotal = Object.values(units).reduce((a, b) => a + b, 0);

  const moves = { AVAILABLE: 0, ON_HOLD: 0, BOOKED: 0, SOLD: 0, WITHDRAWN: 0 } as Record<UnitStatus, number>;
  for (const r of statusMoves) moves[r.toStatus] = r._count._all;

  // Inventory by project: top 12 by unit count.
  const perProject = new Map<string, Record<UnitStatus, number> & { total: number }>();
  for (const r of unitsByProject) {
    const row = perProject.get(r.projectId) ?? { AVAILABLE: 0, ON_HOLD: 0, BOOKED: 0, SOLD: 0, WITHDRAWN: 0, total: 0 };
    row[r.status] = r._count._all;
    row.total += r._count._all;
    perProject.set(r.projectId, row);
  }
  const topIds = [...perProject.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 12).map(([id]) => id);
  const names = await prisma.project.findMany({ where: { id: { in: topIds } }, select: { id: true, name: true } });
  const inventoryByProject = topIds.map((id) => ({ id, name: names.find((n) => n.id === id)?.name ?? id, ...perProject.get(id)! }));

  const inventoryByType = (["APARTMENT", "PLOT", "VILLA"] as const).map((t) => {
    const row = { type: t, AVAILABLE: 0, ON_HOLD: 0, BOOKED: 0, SOLD: 0, WITHDRAWN: 0, total: 0 };
    for (const r of unitsByType.filter((x) => x.propertyType === t)) { row[r.status] = r._count._all; row.total += r._count._all; }
    return row;
  }).filter((r) => r.total > 0);

  const dims = { developer: f.developer, project: f.project, city: f.city };
  const [marketing, leads, crm, sales, receivable] = await Promise.all([
    marketingKpis(f, range), leadKpis(f, range), crmKpis(f, range),
    salesKpis({ developer: f.developer, project: f.project, city: f.city, ptype: f.ptype, owner: f.owner, source: f.source, campaign: f.campaign, range: f.range ?? "last30", from: f.from, to: f.to }),
    commissionSummary(dims),
  ]);
  const t = receivable.totals;
  const finance = await financeKpis(range, dims, { outstanding: t.outstanding, overdue: Math.round((t.outstanding - t.ageing.notDue) * 100) / 100, toInvoice: t.toInvoice });

  return {
    range,
    marketing,
    leads,
    crm,
    sales: { ...sales, conversion: rate(sales.confirmed, leads.total) },
    finance: { ...finance, ageing: t.ageing },
    settings,
    portfolio: { devTotal, devActive, projTotal, projActive, projStale, expiring, noRule },
    units: { ...units, TOTAL: unitTotal },
    period: { newDevs, newProjects, newUnits, moves },
    devByStatus: devByStatus.map((r) => ({ status: r.status, count: r._count._all })),
    projByCity: projByCity.map((r) => ({ city: r.city, count: r._count._all })),
    inventoryByProject,
    inventoryByType,
  };
}

function istTodayDate() {
  const ist = new Date(Date.now() + 5.5 * 3600_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

type Range = { from: Date | null; to: Date | null };

/** Funnel stages count a lead if it reached the stage (timestamp) or currently sits at/after it (covers imported history). */
const STAGES: { key: "contacted" | "qualified" | "visitScheduled" | "visited" | "booked"; stamp: keyof Prisma.LeadWhereInput; statuses: LeadStatus[] }[] = [
  { key: "contacted", stamp: "contactedAt", statuses: ["CONNECTED", "QUALIFIED", "OPTIONS_SHARED", "FOLLOW_UP", "SITE_VISIT_SCHEDULED", "SITE_VISIT_COMPLETED", "NEGOTIATION", "BOOKED"] },
  { key: "qualified", stamp: "qualifiedAt", statuses: ["QUALIFIED", "OPTIONS_SHARED", "SITE_VISIT_SCHEDULED", "SITE_VISIT_COMPLETED", "NEGOTIATION", "BOOKED"] },
  { key: "visitScheduled", stamp: "visitScheduledAt", statuses: ["SITE_VISIT_SCHEDULED"] },
  { key: "visited", stamp: "visitedAt", statuses: ["SITE_VISIT_COMPLETED"] },
  { key: "booked", stamp: "bookedAt", statuses: ["BOOKED"] },
];

/** Lead filters shared by every lead KPI: dimension filters + leads received in the period. */
function dashLeadWhere(f: DashFilters, range: Range): Prisma.LeadWhereInput {
  const base = leadWhere({
    developer: f.developer, project: f.project, city: f.city, ptype: f.ptype, campaign: f.campaign,
    source: f.source, assignee: f.owner, status: f.lstatus,
  });
  const receivedAt = range.from || range.to ? { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } : undefined;
  return receivedAt ? { AND: [base, { receivedAt }] } : base;
}

async function leadKpis(f: DashFilters, range: Range) {
  const where = dashLeadWhere(f, range);
  const today = istDayStartUtc();
  const [total, byStatus, bySource, unassigned, todayCount, stageCounts, byProject, owners] = await Promise.all([
    prisma.lead.count({ where }),
    prisma.lead.groupBy({ by: ["status"], where, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["source"], where, _count: { _all: true } }),
    prisma.lead.count({ where: { AND: [where, { assigneeId: null, status: { notIn: CLOSED_STATUSES } }] } }),
    prisma.lead.count({ where: { AND: [dashLeadWhere(f, { from: null, to: null }), { receivedAt: { gte: today } }] } }),
    Promise.all(STAGES.map((st) => prisma.lead.count({ where: { AND: [where, { OR: [{ [st.stamp]: { not: null } }, { status: { in: st.statuses } }] }] } }))),
    prisma.lead.groupBy({ by: ["projectId"], where, _count: { _all: true }, orderBy: { _count: { projectId: "desc" } }, take: 10 }),
    teamPerformance(f, range, where),
  ]);
  const status = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])) as Record<LeadStatus, number>;
  for (const r of byStatus) status[r.status] = r._count._all;
  const stages = Object.fromEntries(STAGES.map((st, i) => [st.key, stageCounts[i]])) as Record<(typeof STAGES)[number]["key"], number>;
  const projNames = await prisma.project.findMany({ where: { id: { in: byProject.map((p) => p.projectId).filter(Boolean) as string[] } }, select: { id: true, name: true } });
  const closed = CLOSED_STATUSES.reduce((a, s) => a + status[s], 0);
  return {
    total, today: todayCount, open: total - closed, unassigned, byStatus: status, stages,
    assigned: total - (await prisma.lead.count({ where: { AND: [where, { assigneeId: null }] } })),
    dropped: status.DROPPED + status.NOT_INTERESTED,
    conversion: rate(stages.booked, total),
    bySource: LEAD_SOURCES.map((s) => ({ source: s as LeadSource, count: bySource.find((x) => x.source === s)?._count._all ?? 0 })).filter((x) => x.count > 0).sort((a, b) => b.count - a.count),
    byProject: byProject.map((p) => ({ id: p.projectId ?? "none", name: p.projectId ? projNames.find((n) => n.id === p.projectId)?.name ?? "—" : "No project", count: p._count._all })),
    team: owners,
  };
}

/** Per-employee lead handling: open leads owned, leads received in period, interactions and calls logged, qualified/visited/booked. */
async function teamPerformance(f: DashFilters, range: Range, where: Prisma.LeadWhereInput) {
  const occurredAt = range.from || range.to ? { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } : undefined;
  const leadDims = leadWhere({ developer: f.developer, project: f.project, city: f.city, ptype: f.ptype, campaign: f.campaign, source: f.source, status: f.lstatus });
  const users = await prisma.user.findMany({ where: { isActive: true, ...(f.owner ? { id: f.owner } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const bookingDate = occurredAt ? { ...(occurredAt.gte ? { gte: istDate(occurredAt.gte) } : {}), ...(occurredAt.lt ? { lt: istDate(occurredAt.lt) } : {}) } : undefined;
  const [open, received, acts, calls, connected, qualified, sales, fuDone, visitsDone] = await Promise.all([
    prisma.lead.groupBy({ by: ["assigneeId"], where: { AND: [leadDims, { status: { notIn: CLOSED_STATUSES }, assigneeId: { not: null } }] }, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["assigneeId"], where: { AND: [where, { assigneeId: { not: null } }] }, _count: { _all: true } }),
    prisma.leadActivity.groupBy({ by: ["authorId"], where: { type: { in: USER_ACTIVITY_TYPES }, source: "USER", lead: leadDims, ...(occurredAt ? { occurredAt } : {}) }, _count: { _all: true } }),
    prisma.leadActivity.groupBy({ by: ["authorId"], where: { type: { in: ["CALL_OUTBOUND", "CALL_INBOUND"] }, lead: leadDims, ...(occurredAt ? { occurredAt } : {}) }, _count: { _all: true } }),
    prisma.leadActivity.groupBy({ by: ["authorId"], where: { type: { in: ["CALL_OUTBOUND", "CALL_INBOUND"] }, callOutcome: "CONNECTED", lead: leadDims, ...(occurredAt ? { occurredAt } : {}) }, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["assigneeId"], where: { AND: [leadDims, { assigneeId: { not: null } }, occurredAt ? { qualifiedAt: occurredAt } : { qualifiedAt: { not: null } }] }, _count: { _all: true } }),
    // Confirmed / registered bookings, credited to the enquiry owner, by booking date.
    prisma.booking.findMany({ where: { status: { in: SALE_STATUSES }, lead: { AND: [leadDims, { assigneeId: { not: null } }] }, ...(bookingDate ? { bookingDate } : {}) }, select: { saleValue: true, lead: { select: { assigneeId: true } } } }),
    prisma.followUp.groupBy({ by: ["assigneeId"], where: { status: "COMPLETED", lead: leadDims, ...(occurredAt ? { closedAt: occurredAt } : {}) }, _count: { _all: true } }),
    prisma.siteVisit.groupBy({ by: ["coordinatorId"], where: { status: "COMPLETED", lead: leadDims, ...(occurredAt ? { visitedAt: occurredAt } : {}) }, _count: { _all: true } }),
  ]);
  const by = (rows: { _count: { _all: number } }[], key: "assigneeId" | "authorId" | "coordinatorId", id: string) =>
    (rows as ({ _count: { _all: number } } & Record<string, unknown>)[]).find((r) => r[key] === id)?._count._all ?? 0;
  return users
    .map((u) => ({
      id: u.id, name: u.name, open: by(open, "assigneeId", u.id), received: by(received, "assigneeId", u.id), activities: by(acts, "authorId", u.id),
      calls: by(calls, "authorId", u.id), connected: by(connected, "authorId", u.id), qualified: by(qualified, "assigneeId", u.id),
      booked: sales.filter((s) => s.lead.assigneeId === u.id).length,
      salesValue: sales.filter((s) => s.lead.assigneeId === u.id).reduce((a, s) => a + Number(s.saleValue), 0),
      followUps: by(fuDone, "assigneeId", u.id), visits: by(visitsDone, "coordinatorId", u.id),
    }))
    .filter((u) => u.open + u.received + u.activities + u.qualified + u.booked + u.followUps + u.visits > 0);
}

/**
 * Follow-up and site-visit KPIs. Dimension filters apply through the lead; the employee filter means the
 * follow-up owner / visit coordinator. Queues (due today, overdue, upcoming) are as of now; the rest use the period.
 */
async function crmKpis(f: DashFilters, range: Range) {
  const leadDims = leadWhere({ developer: f.developer, project: f.project, city: f.city, ptype: f.ptype, campaign: f.campaign, source: f.source, status: f.lstatus });
  const fu: Prisma.FollowUpWhereInput = { lead: leadDims, ...(f.owner ? { assigneeId: f.owner === "none" ? null : f.owner } : {}) };
  const sv: Prisma.SiteVisitWhereInput = { lead: leadDims, ...(f.owner ? { coordinatorId: f.owner === "none" ? null : f.owner } : {}), ...(f.project ? { projectId: f.project } : {}) };
  const per = range.from || range.to ? { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } : undefined;
  const today = istDayStartUtc();
  const tomorrow = new Date(today.getTime() + 86400_000);
  const week = new Date(today.getTime() + 8 * 86400_000);
  const [dueToday, overdue, upcoming, unassigned, completed, missed, scheduled, visited, cancelled, noShow, visitsUpcoming, awaiting, pendingPost, visitedLeads] = await Promise.all([
    prisma.followUp.count({ where: { ...fu, status: "PENDING", dueAt: { gte: today, lt: tomorrow } } }),
    prisma.followUp.count({ where: { ...fu, status: "PENDING", dueAt: { lt: today } } }),
    prisma.followUp.count({ where: { ...fu, status: "PENDING", dueAt: { gte: tomorrow, lt: week } } }),
    prisma.followUp.count({ where: { lead: leadDims, status: "PENDING", assigneeId: null } }),
    prisma.followUp.count({ where: { ...fu, status: "COMPLETED", ...(per ? { closedAt: per } : {}) } }),
    prisma.followUp.count({ where: { ...fu, status: "MISSED", ...(per ? { closedAt: per } : {}) } }),
    prisma.siteVisit.count({ where: { ...sv, status: { not: "RESCHEDULED" }, ...(per ? { scheduledAt: per } : {}) } }),
    prisma.siteVisit.count({ where: { ...sv, status: "COMPLETED", ...(per ? { visitedAt: per } : {}) } }),
    prisma.siteVisit.count({ where: { ...sv, status: "CANCELLED", ...(per ? { scheduledAt: per } : {}) } }),
    prisma.siteVisit.count({ where: { ...sv, status: "NO_SHOW", ...(per ? { scheduledAt: per } : {}) } }),
    prisma.siteVisit.count({ where: { ...sv, status: "SCHEDULED", scheduledAt: { gte: today } } }),
    prisma.siteVisit.count({ where: { ...sv, status: "SCHEDULED", scheduledAt: { lt: today } } }),
    prisma.followUp.count({ where: { ...fu, status: "PENDING", siteVisitId: { not: null } } }),
    prisma.siteVisit.findMany({ where: { ...sv, status: "COMPLETED", ...(per ? { visitedAt: per } : {}) }, distinct: ["leadId"], select: { lead: { select: { status: true, bookedAt: true } } } }),
  ]);
  const booked = visitedLeads.filter((v) => v.lead.bookedAt || v.lead.status === "BOOKED").length;
  return {
    followUps: { dueToday, overdue, upcoming, unassigned, completed, missed },
    visits: { scheduled, completed: visited, cancelled, noShow, upcoming: visitsUpcoming, awaiting, pendingPost, visitedLeads: visitedLeads.length, bookedAfterVisit: booked, conversion: rate(booked, visitedLeads.length) },
  };
}

async function marketingKpis(f: DashFilters, range: Range) {
  const where: Prisma.CampaignWhereInput = { isArchived: false };
  if (f.campaign) where.id = f.campaign;
  const projFilter: Prisma.ProjectWhereInput = {};
  if (f.project) projFilter.id = f.project;
  if (f.developer) projFilter.developerId = f.developer;
  if (f.city) projFilter.city = { equals: f.city, mode: "insensitive" };
  if (Object.keys(projFilter).length) where.projects = { some: { project: projFilter } };
  const campaigns = await prisma.campaign.findMany({
    where, select: { id: true, code: true, name: true, platform: true, status: true, approvedBudget: true, allocatedBudget: true, startDate: true, endDate: true },
  });
  const ids = campaigns.map((c) => c.id);
  const [periodSpend, lifetimeSpend, results] = await Promise.all([effectiveSpend(ids, range), effectiveSpend(ids), leadResults(ids, range)]);
  const running = campaigns.filter((c) => ["LIVE", "PAUSED", "SCHEDULED"].includes(c.status));
  const approved = running.reduce((a, c) => a + Number(c.approvedBudget ?? 0), 0);
  const remaining = running.reduce((a, c) => {
    const b = c.allocatedBudget ?? c.approvedBudget;
    return b == null ? a : a + (Number(b) - (lifetimeSpend.get(c.id) ?? 0));
  }, 0);
  const spend = [...periodSpend.values()].reduce((a, b) => a + b, 0);
  const leads = [...results.values()].reduce((a, r) => a + r.leads, 0);
  const qualified = [...results.values()].reduce((a, r) => a + r.qualified, 0);
  const visits = [...results.values()].reduce((a, r) => a + r.visits, 0);
  const bookings = [...results.values()].reduce((a, r) => a + r.bookings, 0);
  const perCampaign = campaigns
    .map((c) => {
      const r = results.get(c.id)!;
      const sp = periodSpend.get(c.id) ?? 0;
      return { id: c.id, code: c.code, name: c.name, platform: c.platform, status: c.status, spend: sp, ...r, cpl: costPer(sp, r.leads), cpql: costPer(sp, r.qualified) };
    })
    .filter((c) => c.spend > 0 || c.leads > 0 || c.status === "LIVE")
    .sort((a, b) => b.spend - a.spend || b.leads - a.leads)
    .slice(0, 12);
  return {
    total: campaigns.length,
    live: campaigns.filter((c) => c.status === "LIVE").length,
    paused: campaigns.filter((c) => c.status === "PAUSED").length,
    ended: campaigns.filter((c) => c.status === "COMPLETED" || c.status === "CANCELLED").length,
    approved, remaining, spend, leads, qualified, visits, bookings,
    cpl: costPer(spend, leads), cpql: costPer(spend, qualified), cpv: costPer(spend, visits), conversion: rate(bookings, leads),
    perCampaign,
  };
}

function istDayStartUtc() {
  const ist = new Date(Date.now() + 5.5 * 3600_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 5.5 * 3600_000);
}
