import Link from "next/link";
import { Target } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { matchProjects, requirementFromLead, requirementSchema } from "@/lib/services/matching";
import { PROPERTY_TYPES, RESPONSE_LABEL, STATUS_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { Field, Input, Select } from "@/components/ui/form";
import { Alert } from "@/components/ui/form";
import { StatusBadge } from "@/components/ui/badge";
import { fmtDate, fmtINRCompact, humanize } from "@/lib/format";
import { MatchResults, type ResultRow } from "./results";

export const metadata = { title: "Project matching" };
type SP = Record<string, string | undefined>;

export default async function MatchingPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("matching");
  const sp = await searchParams;
  let lead: Awaited<ReturnType<typeof requirementFromLead>>["lead"] | null = null;
  let raw: Record<string, unknown> = sp;
  if (sp.lead) {
    const r = await requirementFromLead(sp.lead).catch(() => null);
    if (r) {
      lead = r.lead;
      // Opening from a lead pre-fills its requirement; once the form is submitted the form values win.
      if (!sp.run) raw = { ...r.req, budgetMin: r.req.budgetMin ?? "", budgetMax: r.req.budgetMax ?? "", bhk: r.req.bhk ?? "" };
    }
  }
  const parsed = requirementSchema.safeParse(raw);
  const req = parsed.success ? parsed.data : requirementSchema.parse({});
  const hasCriteria = !!(req.propertyType || req.budgetMax || req.budgetMin || req.preferredArea || req.preferredCity || req.bhk || req.size || req.pin);
  const anchor = lead?.project?.latitude != null && lead.project.longitude != null ? { lat: lead.project.latitude, lng: lead.project.longitude, label: `the enquired project (${lead.project.name})` } : null;

  let result: Awaited<ReturnType<typeof matchProjects>> | null = null;
  let error: string | null = null;
  if (hasCriteria) {
    try { result = await matchProjects(req, anchor); } catch (e) { error = (e as Error).message; }
  }
  const shared = lead ? await prisma.projectSuggestion.findMany({ where: { leadId: lead.id }, select: { projectId: true, response: true, sharedAt: true } }) : [];
  const sharedMap = new Map(shared.map((s) => [s.projectId, `Shared ${fmtDate(s.sharedAt)} · ${RESPONSE_LABEL[s.response]}`]));
  const canShare = !!lead && can(user.role, "leads", "edit");

  const toRow = (m: NonNullable<typeof result>["matches"][number] & { reasons?: string[] }): ResultRow => ({
    id: m.project.id, name: m.project.name, developer: m.project.developer, type: humanize(m.project.projectType), locality: m.project.locality, city: m.project.city, mapsUrl: m.project.mapsUrl,
    visibility: m.project.visibility, live: m.project.visibility === "LIVE_FOR_CRM", category: m.category, distanceKm: m.distanceKm,
    priceFrom: m.priceFrom != null ? fmtINRCompact(m.priceFrom) : null,
    priceRange: m.priceRange.min != null ? `${fmtINRCompact(m.priceRange.min)}${m.priceRange.max && m.priceRange.max !== m.priceRange.min ? ` – ${fmtINRCompact(m.priceRange.max)}` : ""}` : null,
    available: m.availableUnits, matching: m.matchingUnits, similar: m.similarUnits, registered: m.registeredUnits,
    verified: m.project.lastVerifiedAt ? fmtDate(m.project.lastVerifiedAt) : "Never", stale: m.stale, amenities: m.project.amenities, criteria: m.criteria,
    shared: sharedMap.get(m.project.id) ?? null, reasons: m.reasons,
  });

  return (
    <>
      <PageHeader title="Project matching" description="Recommends BBIT projects for a customer's requirement, including nearby alternatives slightly outside the preferred area. Availability and price are as of the last inventory verification and are never promised." />
      {lead && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-navy-100 bg-navy-50/50 px-3 py-2 text-sm">
          <Target className="h-4 w-4 text-navy-600" />Matching for <Link href={`/leads/${lead.id}`} className="font-medium text-navy-800 hover:underline">{lead.customer.name}</Link>
          <span className="font-mono text-xs text-slate-500">{lead.code}</span><StatusBadge value={lead.status} label={STATUS_LABEL[lead.status]} />
          <Link href="/matching" className="ml-auto text-xs text-slate-500 hover:text-navy-700">Clear lead</Link>
        </div>
      )}
      <form method="get" action="/matching" className="mb-6 rounded-lg border border-slate-200 bg-white p-4 shadow-card">
        {lead && <input type="hidden" name="lead" value={lead.id} />}
        <input type="hidden" name="run" value="1" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          <Field label="Property type" name="propertyType"><Select id="propertyType" name="propertyType" defaultValue={req.propertyType ?? ""}><option value="">Any</option>{PROPERTY_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</Select></Field>
          <Field label="Budget min (₹)" name="budgetMin"><Input id="budgetMin" name="budgetMin" inputMode="numeric" defaultValue={req.budgetMin ?? ""} /></Field>
          <Field label="Budget max (₹)" name="budgetMax"><Input id="budgetMax" name="budgetMax" inputMode="numeric" defaultValue={req.budgetMax ?? ""} /></Field>
          <Field label="Preferred area" name="preferredArea"><Input id="preferredArea" name="preferredArea" defaultValue={req.preferredArea ?? ""} placeholder="e.g. Whitefield" /></Field>
          <Field label="City" name="preferredCity"><Input id="preferredCity" name="preferredCity" defaultValue={req.preferredCity ?? ""} /></Field>
          <Field label="BHK" name="bhk"><Input id="bhk" name="bhk" type="number" min={0} max={20} defaultValue={req.bhk ?? ""} /></Field>
          <Field label="Size" name="size" hint="e.g. 1200 sqft, 30x40, 5 cents"><Input id="size" name="size" defaultValue={req.size ?? ""} /></Field>
          <Field label="Facing" name="facing"><Input id="facing" name="facing" defaultValue={req.facing ?? ""} placeholder="e.g. East" /></Field>
          <Field label="Location pin" name="pin" hint="“12.97, 77.75” or a Google Maps link" className="col-span-2"><Input id="pin" name="pin" defaultValue={req.pin ?? ""} /></Field>
          <Field label="Nearby radius (km)" name="radiusKm"><Input id="radiusKm" name="radiusKm" type="number" min={1} max={100} defaultValue={req.radiusKm} /></Field>
          <div className="flex items-end"><label className="flex items-center gap-2 pb-2 text-xs text-slate-600"><input type="checkbox" name="includeNotLive" value="1" defaultChecked={req.includeNotLive} className="h-4 w-4 rounded border-slate-300" />Include projects not live for CRM</label></div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-slate-500">{result?.anchor ? <>Distances are straight-line from {result.anchor.label}; approximate.</> : "Add a preferred area with mapped projects, a location pin or open from a lead to see distances."}</p>
          <button className="h-9 rounded-md bg-navy-800 px-4 text-sm font-medium text-white hover:bg-navy-900">Find projects</button>
        </div>
      </form>
      {!parsed.success && <div className="mb-4"><Alert>Check the requirement values (amounts and BHK must be numbers).</Alert></div>}
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!hasCriteria ? (
        <p className="rounded-md border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500">Enter at least one requirement (type, budget, area, BHK, size or a location pin) to see matching projects.</p>
      ) : result && (
        <>
          <p className="mb-3 text-xs text-slate-500">{result.matches.length} of {result.candidates} {req.includeNotLive ? "active" : "live-for-CRM"} project(s) match. {canShare ? "Tick projects and record them as shared with the customer." : lead ? "" : "Open from a lead to record shared projects."}</p>
          <MatchResults leadId={canShare ? lead!.id : null} rows={result.matches.map(toRow)} excluded={result.excluded.map(toRow)} staleDays={result.staleDays} />
        </>
      )}
    </>
  );
}
