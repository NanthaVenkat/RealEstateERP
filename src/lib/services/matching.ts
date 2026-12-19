import "server-only";
import { z } from "zod";
import type { MatchType, Prisma, ProjectType, PropertyType, SuggestionResponse } from "@prisma/client";
import { prisma } from "../db";
import { requirePermission } from "../auth";
import { audit } from "../audit";
import { AppError, NotFoundError } from "../errors";
import { fmtINRCompact } from "../format";
import { getSettings } from "../settings";
import { coordsFromMapsUrl } from "./projects";
import { CLOSED_STATUSES, MATCH_LABEL, RESPONSE_LABEL, SHARE_CHANNELS, SHARE_CHANNEL_LABEL, SUGGESTION_RESPONSES } from "../lead-vocab";
import { writeStatusChange } from "./crm-core";

/**
 * Project matching. Every candidate project is checked against the customer's requirement on five criteria
 * (property type, budget, location, configuration/size, availability). Each criterion is a match, close, miss
 * or unknown. Projects with a hard miss are excluded (and listed with the reason); the rest are grouped:
 *   Exact match  – every stated criterion matches, with units confirmed available;
 *   Close match  – in the preferred area but slightly off on budget / configuration, or availability unconfirmed;
 *   Nearby       – outside the preferred area but within the search radius of the reference point.
 * Distances are straight-line (haversine) from the reference point and labelled approximate.
 * Nothing here promises availability or price: the last inventory verification date is always shown.
 */

export type Level = "match" | "close" | "miss" | "unknown";
export type Criterion = { key: "type" | "budget" | "location" | "config" | "availability"; label: string; level: Level; note: string };

export type Requirement = {
  propertyType: PropertyType | null;
  budgetMin: number | null;
  budgetMax: number | null;
  preferredArea: string | null;
  preferredCity: string | null;
  bhk: number | null;
  sizeSqft: number | null;
  sizeText: string | null;
  facing: string | null;
  radiusKm: number;
  anchor: { lat: number; lng: number; label: string } | null;
  includeNotLive: boolean;
};

const TYPE_UNITS: Record<ProjectType, PropertyType[]> = { PLOTS: ["PLOT"], APARTMENTS: ["APARTMENT"], VILLAS: ["VILLA"], MIXED: ["PLOT", "APARTMENT", "VILLA"] };
const BUDGET_TOLERANCE = 0.15; // up to 15% over budget is a close match
const NEAR_KM = 3; // within 3 km of the reference counts as "in the preferred area"

/** Great-circle distance in km. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "1200", "1,200 sqft", "30x40", "200 sq yd", "5 cents", "1 acre", "2 guntha" → square feet. */
export function parseSizeSqft(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const s = raw.toLowerCase().replace(/,/g, "").trim();
  const dims = s.match(/(\d+(?:\.\d+)?)\s*(?:x|\*|×|by)\s*(\d+(?:\.\d+)?)/);
  if (dims) return Math.round(Number(dims[1]) * Number(dims[2]));
  const m = s.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  if (/acre/.test(s)) return Math.round(n * 43560);
  if (/gunt/.test(s)) return Math.round(n * 1089);
  if (/cent/.test(s)) return Math.round(n * 435.6);
  if (/(sq\.?\s*y|yd|yard|gaj)/.test(s)) return Math.round(n * 9);
  if (/(sq\.?\s*m\b|sqm|square met)/.test(s)) return Math.round(n * 10.764);
  return n > 0 ? Math.round(n) : null;
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const textMatch = (want: string | null, have: string) => {
  const w = norm(want), h = norm(have);
  return !!w && !!h && (h.includes(w) || w.includes(h));
};
const num = (d: Prisma.Decimal | null | undefined) => (d == null ? null : Number(d));

export const requirementSchema = z.object({
  propertyType: z.preprocess((v) => (v === "" || v == null ? null : v), z.enum(["APARTMENT", "PLOT", "VILLA"]).nullable()),
  budgetMin: z.preprocess((v) => (v === "" || v == null ? null : String(v).replace(/[,₹\s]/g, "")), z.coerce.number({ error: "Enter a valid amount." }).nonnegative().nullable()),
  budgetMax: z.preprocess((v) => (v === "" || v == null ? null : String(v).replace(/[,₹\s]/g, "")), z.coerce.number({ error: "Enter a valid amount." }).nonnegative().nullable()),
  preferredArea: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : null), z.string().nullable()),
  preferredCity: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 100) : null), z.string().nullable()),
  bhk: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().min(0).max(20).nullable()),
  size: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : null), z.string().nullable()),
  facing: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 30) : null), z.string().nullable()),
  radiusKm: z.preprocess((v) => (v === "" || v == null ? 15 : v), z.coerce.number().min(1).max(100)),
  pin: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 500) : null), z.string().nullable()),
  includeNotLive: z.preprocess((v) => v === "1" || v === "on" || v === true, z.boolean()),
});

/** Parse a "lat,lng" pair or a Google Maps link into a point. */
export function parsePin(pin: string | null) {
  if (!pin) return null;
  const pair = pin.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (pair) {
    const lat = Number(pair[1]), lng = Number(pair[2]);
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  }
  return coordsFromMapsUrl(pin);
}

/** The lead's stored requirement, with its enquired project as the fallback reference point. */
export async function requirementFromLead(leadId: string) {
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    include: { customer: { select: { id: true, name: true, code: true } }, project: { select: { id: true, name: true, latitude: true, longitude: true } } },
  });
  if (!lead) throw new NotFoundError("Lead");
  return {
    lead,
    req: {
      propertyType: lead.propertyType, budgetMin: num(lead.budgetMin), budgetMax: num(lead.budgetMax), preferredArea: lead.preferredArea, preferredCity: lead.preferredCity,
      bhk: lead.bhk, size: lead.plotSize, facing: lead.facing, radiusKm: 15, pin: null, includeNotLive: false,
    } satisfies z.infer<typeof requirementSchema>,
  };
}

type Candidate = Awaited<ReturnType<typeof loadCandidates>>[number];
async function loadCandidates(includeNotLive: boolean) {
  return prisma.project.findMany({
    where: {
      isArchived: false, status: { not: "INACTIVE" },
      visibility: includeNotLive ? { notIn: ["INACTIVE", "TEMPORARILY_HIDDEN"] } : "LIVE_FOR_CRM",
    },
    select: {
      id: true, code: true, name: true, projectType: true, locality: true, city: true, latitude: true, longitude: true, mapsUrl: true, status: true, visibility: true,
      startingPrice: true, priceMin: true, priceMax: true, amenities: true, verificationStatus: true, lastVerifiedAt: true, totalUnits: true,
      developer: { select: { id: true, companyName: true, displayName: true } },
      units: { where: { status: { notIn: ["WITHDRAWN"] } }, select: { propertyType: true, bhk: true, plotArea: true, carpetArea: true, builtUpArea: true, price: true, status: true, facing: true } },
    },
  });
}

export type MatchResult = ReturnType<typeof scoreProject> & { category: MatchType | null };

function scoreProject(p: Candidate, r: Requirement, anchor: Requirement["anchor"], staleBefore: Date) {
  const criteria: Criterion[] = [];
  const point = p.latitude != null && p.longitude != null ? { lat: p.latitude, lng: p.longitude } : null;
  const distanceKm = anchor && point ? Math.round(haversineKm(anchor, point) * 10) / 10 : null;

  // 1. Property type
  const unitTypes = new Set(p.units.map((u) => u.propertyType));
  const offers = new Set<PropertyType>([...TYPE_UNITS[p.projectType], ...unitTypes]);
  if (r.propertyType) criteria.push({ key: "type", label: "Property type", level: offers.has(r.propertyType) ? "match" : "miss", note: offers.has(r.propertyType) ? "Offered" : `Project has ${[...offers].map((t) => t.toLowerCase() + "s").join(", ")}` });

  // Units that fit the type, graded on configuration/size and price.
  const registered = p.units.length > 0;
  const live = p.units.filter((u) => u.status === "AVAILABLE");
  const ofType = live.filter((u) => !r.propertyType || u.propertyType === r.propertyType);
  const unitSize = (u: (typeof live)[number]) => num(u.propertyType === "PLOT" ? u.plotArea : u.carpetArea ?? u.builtUpArea);
  const configLevel = (u: (typeof live)[number]): Level => {
    let lvl: Level = "match";
    if (r.bhk != null && u.propertyType !== "PLOT") {
      if (u.bhk == null) lvl = "unknown";
      else if (u.bhk !== r.bhk) lvl = Math.abs(u.bhk - r.bhk) === 1 ? "close" : "miss";
    }
    if (r.sizeSqft && lvl !== "miss") {
      const s = unitSize(u);
      if (s == null) lvl = lvl === "match" ? "unknown" : lvl;
      else {
        const dev = Math.abs(s - r.sizeSqft) / r.sizeSqft;
        if (dev > 0.3) lvl = "miss";
        else if (dev > 0.15) lvl = "close";
      }
    }
    if (r.facing && lvl === "match" && u.facing && !textMatch(r.facing, u.facing)) lvl = "close";
    return lvl;
  };
  const rank: Record<Level, number> = { match: 0, close: 1, unknown: 2, miss: 3 };
  const fitting = ofType.map((u) => ({ u, cfg: configLevel(u) })).filter((x) => x.cfg !== "miss");
  const exactUnits = fitting.filter((x) => x.cfg === "match");

  // 2. Budget: cheapest fitting available unit, else the project's published starting price.
  const unitPrices = (exactUnits.length ? exactUnits : fitting).map((x) => num(x.u.price)).filter((n): n is number => n != null);
  const priceFrom = unitPrices.length ? Math.min(...unitPrices) : num(p.priceMin) ?? num(p.startingPrice);
  const allPrices = p.units.map((u) => num(u.price)).filter((n): n is number => n != null);
  const priceRange = { min: allPrices.length ? Math.min(...allPrices) : num(p.priceMin) ?? num(p.startingPrice), max: allPrices.length ? Math.max(...allPrices) : num(p.priceMax) };
  if (r.budgetMax != null || r.budgetMin != null) {
    if (priceFrom == null) criteria.push({ key: "budget", label: "Budget", level: "unknown", note: "No price recorded" });
    else if (r.budgetMax == null || priceFrom <= r.budgetMax) criteria.push({ key: "budget", label: "Budget", level: "match", note: `From ${fmtINRCompact(priceFrom)}` });
    else if (priceFrom <= r.budgetMax * (1 + BUDGET_TOLERANCE)) criteria.push({ key: "budget", label: "Budget", level: "close", note: `From ${fmtINRCompact(priceFrom)} (${Math.round((priceFrom / r.budgetMax - 1) * 100)}% over)` });
    else criteria.push({ key: "budget", label: "Budget", level: "miss", note: `From ${fmtINRCompact(priceFrom)}, above budget` });
  }

  // 3. Location
  const areaHit = textMatch(r.preferredArea, p.locality);
  const cityHit = !r.preferredCity || textMatch(r.preferredCity, p.city);
  if (r.preferredArea || r.preferredCity || anchor) {
    const dist = distanceKm != null ? `${distanceKm} km away` : "distance unknown";
    if ((areaHit && cityHit) || (distanceKm != null && distanceKm <= NEAR_KM)) criteria.push({ key: "location", label: "Location", level: "match", note: areaHit ? `In ${p.locality}` : dist });
    else if (distanceKm != null && distanceKm <= r.radiusKm) criteria.push({ key: "location", label: "Location", level: "close", note: `${p.locality}, ${dist}` });
    else if (!r.preferredArea && cityHit && r.preferredCity) criteria.push({ key: "location", label: "Location", level: "match", note: `In ${p.city}` });
    else criteria.push({ key: "location", label: "Location", level: "miss", note: `${p.locality}, ${p.city}${distanceKm != null ? ` · ${dist}` : ""}` });
  }

  // 4. Configuration / size
  if (r.bhk != null || r.sizeSqft || r.facing) {
    const want = [r.bhk != null && r.propertyType !== "PLOT" ? `${r.bhk} BHK` : null, r.sizeText, r.facing ? `${r.facing} facing` : null].filter(Boolean).join(", ");
    if (!registered) criteria.push({ key: "config", label: "Configuration", level: "unknown", note: "No unit register" });
    else if (exactUnits.length) criteria.push({ key: "config", label: "Configuration", level: "match", note: `${exactUnits.length} unit(s) with ${want}` });
    else if (fitting.length) {
      const best = fitting.sort((a, b) => rank[a.cfg] - rank[b.cfg])[0].cfg;
      criteria.push({ key: "config", label: "Configuration", level: best, note: `No exact ${want}; ${fitting.length} similar` });
    } else criteria.push({ key: "config", label: "Configuration", level: "miss", note: `No available unit near ${want}` });
  }

  // 5. Availability (never promised: register counts as of the last verification)
  const matchingUnits = exactUnits.length;
  const similarUnits = fitting.length - exactUnits.length;
  if (!registered) criteria.push({ key: "availability", label: "Availability", level: "unknown", note: "Unit register not set up" });
  else if (matchingUnits > 0) criteria.push({ key: "availability", label: "Availability", level: "match", note: `${matchingUnits} available${similarUnits ? ` (+${similarUnits} similar)` : ""}` });
  else if (similarUnits > 0) criteria.push({ key: "availability", label: "Availability", level: "close", note: `${similarUnits} similar unit(s) available` });
  else if (live.length > 0) criteria.push({ key: "availability", label: "Availability", level: "close", note: `${live.length} available, none of the requested type/configuration` });
  else criteria.push({ key: "availability", label: "Availability", level: "miss", note: "No units available" });

  const stale = !p.lastVerifiedAt || p.lastVerifiedAt < staleBefore;
  return {
    project: {
      id: p.id, code: p.code, name: p.name, projectType: p.projectType, locality: p.locality, city: p.city, mapsUrl: p.mapsUrl, status: p.status, visibility: p.visibility,
      developer: p.developer.displayName || p.developer.companyName, developerId: p.developer.id, amenities: p.amenities.slice(0, 5),
      verificationStatus: p.verificationStatus, lastVerifiedAt: p.lastVerifiedAt,
    },
    distanceKm, priceFrom, priceRange, availableUnits: live.length, matchingUnits, similarUnits, registeredUnits: p.units.length, stale, criteria,
  };
}

function categorise(s: ReturnType<typeof scoreProject>): MatchType | null {
  const levels = new Map(s.criteria.map((c) => [c.key, c.level]));
  if ([...levels.values()].includes("miss")) return null;
  if (levels.get("location") === "close") return "NEARBY";
  const all = [...levels.values()];
  return all.every((l) => l === "match") ? "EXACT" : "CLOSE";
}

/** Run matching for a requirement. Returns grouped matches plus excluded projects with the reason. */
export async function matchProjects(input: z.infer<typeof requirementSchema>, fallbackAnchor?: { lat: number; lng: number; label: string } | null) {
  await requirePermission("matching", "view");
  const [cands, settings] = await Promise.all([loadCandidates(input.includeNotLive), getSettings()]);
  const staleBefore = new Date(Date.now() - settings.verificationStaleDays * 86400_000);

  // Reference point: an explicit pin, else the centre of known projects in the preferred area, else the enquired project.
  let anchor: Requirement["anchor"] = null;
  const pin = parsePin(input.pin);
  if (input.pin && !pin) throw new AppError("Paste coordinates as “12.97, 77.59” or a Google Maps link that contains coordinates.", 400, { pin: "Location not recognised." });
  if (pin) anchor = { ...pin, label: "the location pin" };
  else if (input.preferredArea) {
    const inArea = await prisma.project.findMany({
      where: { locality: { contains: input.preferredArea, mode: "insensitive" }, latitude: { not: null }, longitude: { not: null } },
      select: { latitude: true, longitude: true },
    });
    if (inArea.length)
      anchor = { lat: inArea.reduce((a, p) => a + p.latitude!, 0) / inArea.length, lng: inArea.reduce((a, p) => a + p.longitude!, 0) / inArea.length, label: `${input.preferredArea} (from ${inArea.length} mapped project${inArea.length > 1 ? "s" : ""})` };
  }
  if (!anchor && fallbackAnchor) anchor = fallbackAnchor;

  const req: Requirement = {
    propertyType: input.propertyType, budgetMin: input.budgetMin, budgetMax: input.budgetMax, preferredArea: input.preferredArea, preferredCity: input.preferredCity,
    bhk: input.bhk, sizeSqft: parseSizeSqft(input.size), sizeText: input.size, facing: input.facing, radiusKm: input.radiusKm, anchor, includeNotLive: input.includeNotLive,
  };
  const scored = cands.map((c) => {
    const s = scoreProject(c, req, anchor, staleBefore);
    return { ...s, category: categorise(s) };
  });
  const order: Record<MatchType, number> = { EXACT: 0, CLOSE: 1, NEARBY: 2, OTHER: 3 };
  const matches = scored
    .filter((s) => s.category)
    .sort((a, b) => order[a.category!] - order[b.category!] || (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9) || (a.priceFrom ?? 1e15) - (b.priceFrom ?? 1e15));
  const excluded = scored.filter((s) => !s.category).map((s) => ({ ...s, reasons: s.criteria.filter((c) => c.level === "miss").map((c) => `${c.label}: ${c.note}`) }));
  return { req, anchor, matches, excluded, staleDays: settings.verificationStaleDays, candidates: cands.length };
}

// ───────────────────────── Sharing & responses ─────────────────────────

export const shareSchema = z.object({
  projectIds: z.array(z.string().min(1)).min(1, "Select at least one project to share.").max(20, "Share at most 20 projects at a time."),
  channel: z.enum(SHARE_CHANNELS as [string, ...string[]], { error: "Choose how the projects were shared." }),
  note: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(1000).nullable()),
  confirmStale: z.preprocess((v) => v === "on" || v === "1" || v === true, z.boolean()),
});

/** Record projects shared with the customer. Snapshots the match details at the time of sharing. */
export async function shareProjects(leadId: string, input: z.infer<typeof shareSchema>, snapshot: Map<string, { category: MatchType; distanceKm: number | null; matchingUnits: number; priceFrom: number | null }>) {
  const actor = await requirePermission("leads", "edit");
  await requirePermission("matching", "view");
  const ids = [...new Set(input.projectIds)];
  const settings = await getSettings();
  const staleBefore = new Date(Date.now() - settings.verificationStaleDays * 86400_000);
  const projects = await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, visibility: true, isArchived: true, lastVerifiedAt: true } });
  if (projects.length !== ids.length) throw new NotFoundError("Project");
  const notLive = projects.filter((p) => p.visibility !== "LIVE_FOR_CRM" || p.isArchived);
  if (notLive.length) throw new AppError(`Only projects live for CRM can be shared with customers: ${notLive.map((p) => p.name).join(", ")}.`);
  const stale = projects.filter((p) => !p.lastVerifiedAt || p.lastVerifiedAt < staleBefore);
  if (stale.length && !input.confirmStale)
    throw new AppError(`Inventory for ${stale.map((p) => p.name).join(", ")} was last verified over ${settings.verificationStaleDays} days ago (or never). Confirm the availability and price with the developer, then tick the confirmation.`, 400, { confirmStale: "Confirmation required." });
  const channel = input.channel as (typeof SHARE_CHANNELS)[number];
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new NotFoundError("Lead");
    if (CLOSED_STATUSES.includes(lead.status)) throw new AppError(`${lead.code} is closed. Reopen it before sharing projects.`);
    const now = new Date();
    for (const p of projects) {
      const snap = snapshot.get(p.id);
      const matchType: MatchType = snap?.category ?? "OTHER";
      const data = { matchType, distanceKm: snap?.distanceKm ?? null, availableUnits: snap?.matchingUnits ?? null, priceFrom: snap?.priceFrom ?? null, lastVerifiedAt: p.lastVerifiedAt, staleConfirmed: stale.some((s) => s.id === p.id), channel, sharedAt: now, sharedById: actor.id };
      await tx.projectSuggestion.upsert({
        where: { leadId_projectId: { leadId, projectId: p.id } },
        create: { leadId, projectId: p.id, ...data },
        update: { ...data, shareCount: { increment: 1 } },
      });
      const bits = [MATCH_LABEL[matchType], snap?.distanceKm != null ? `~${snap.distanceKm} km` : null, snap ? `${snap.matchingUnits} unit(s) available` : null, snap?.priceFrom != null ? `from ${fmtINRCompact(snap.priceFrom)}` : null, `via ${SHARE_CHANNEL_LABEL[channel]}`]
        .filter(Boolean).join(" · ");
      await tx.leadActivity.create({ data: { leadId, projectId: p.id, type: "PROJECT_SHARED", occurredAt: now, body: `${p.name}: ${bits}${input.note ? ` — ${input.note}` : ""}`, authorId: actor.id } });
    }
    await tx.lead.update({ where: { id: leadId }, data: { lastActivityAt: now } });
    await audit(tx, actor, { action: "SHARE", entity: "Lead", entityId: leadId, summary: `${lead.code}: shared ${projects.length} project(s) via ${SHARE_CHANNEL_LABEL[channel]}`, after: { projects: projects.map((p) => p.name), staleConfirmed: stale.map((p) => p.name) } });
    if (["CONNECTED", "QUALIFIED", "FOLLOW_UP"].includes(lead.status)) await writeStatusChange(tx, actor, lead, "OPTIONS_SHARED", null, now);
    return projects.length;
  });
}

export const responseSchema = z.object({
  response: z.enum(SUGGESTION_RESPONSES.filter((r) => r !== "AWAITING") as [string, ...string[]], { error: "Choose the customer's response." }),
  note: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(1000).nullable()),
});

/** Record the customer's response to a shared project. Rejecting one project never closes the lead. */
export async function recordSuggestionResponse(id: string, input: z.infer<typeof responseSchema>) {
  const actor = await requirePermission("leads", "edit");
  const response = input.response as SuggestionResponse;
  if (response === "NOT_INTERESTED" && !input.note) throw new AppError("Note why the customer is not interested (helps the next match).", 400, { note: "Reason required." });
  return prisma.$transaction(async (tx) => {
    const s = await tx.projectSuggestion.findUnique({ where: { id }, include: { project: { select: { name: true } }, lead: { select: { id: true, code: true } } } });
    if (!s) throw new NotFoundError("Suggestion");
    const now = new Date();
    await tx.projectSuggestion.update({ where: { id }, data: { response, responseNote: input.note, respondedAt: now, respondedById: actor.id } });
    await tx.leadActivity.create({
      data: { leadId: s.leadId, projectId: s.projectId, type: "PROJECT_RESPONSE", occurredAt: now, customerResponse: input.note, body: `${s.project.name}: ${RESPONSE_LABEL[response]}`, authorId: actor.id },
    });
    await tx.lead.update({ where: { id: s.leadId }, data: { lastActivityAt: now } });
    await audit(tx, actor, { action: "RESPONSE", entity: "Lead", entityId: s.leadId, summary: `${s.lead.code}: ${s.project.name} — ${RESPONSE_LABEL[response]}`, before: { response: s.response }, after: { response, note: input.note } });
    return s;
  });
}
