"use client";
import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, Check, CircleDashed, ExternalLink, MapPin, Minus, X } from "lucide-react";
import type { MatchType } from "@prisma/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/form";
import { MATCH_LABEL, SHARE_CHANNELS, SHARE_CHANNEL_LABEL } from "@/lib/lead-vocab";
import { shareProjectsAction } from "../crm-actions";

type Level = "match" | "close" | "miss" | "unknown";
export type ResultRow = {
  id: string; name: string; developer: string; type: string; locality: string; city: string; mapsUrl: string; visibility: string; live: boolean;
  category: MatchType | null; distanceKm: number | null; priceFrom: string | null; priceRange: string | null; available: number; matching: number; similar: number; registered: number;
  verified: string; stale: boolean; amenities: string[]; criteria: { key: string; label: string; level: Level; note: string }[]; shared: string | null; reasons?: string[];
};

const ICON: Record<Level, { i: typeof Check; c: string; t: string }> = {
  match: { i: Check, c: "text-emerald-600", t: "Matches" }, close: { i: Minus, c: "text-amber-600", t: "Close" },
  miss: { i: X, c: "text-red-600", t: "Does not match" }, unknown: { i: CircleDashed, c: "text-slate-400", t: "Not known" },
};
const GROUPS: { key: MatchType; title: string; help: string }[] = [
  { key: "EXACT", title: "Exact matches", help: "Every stated requirement matches and units are available in the register." },
  { key: "CLOSE", title: "Close matches", help: "In the preferred area, slightly off on budget or configuration, or availability not confirmed." },
  { key: "NEARBY", title: "Nearby alternatives", help: "Outside the preferred area but within the search radius." },
];

function ProjectCard({ r, selectable, checked, onToggle }: { r: ResultRow; selectable: boolean; checked: boolean; onToggle: () => void }) {
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-4 shadow-card">
      <div className="flex gap-3">
        {selectable && <input type="checkbox" name="projectIds" value={r.id} checked={checked} onChange={onToggle} disabled={!r.live} aria-label={`Select ${r.name}`} className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/projects/${r.id}`} className="text-base font-semibold text-navy-900 hover:underline">{r.name}</Link>
            {r.category && <StatusBadge value={r.category} label={MATCH_LABEL[r.category]} />}
            {!r.live && <Badge tone="amber">Not live for CRM</Badge>}
            {r.shared && <Badge tone="blue">{r.shared}</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">{r.developer} · {r.type}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700">
            <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-slate-400" />{r.locality}, {r.city}{r.distanceKm != null && <span className="text-slate-500"> · ~{r.distanceKm} km</span>}</span>
            <a href={r.mapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-xs text-navy-700 hover:underline"><ExternalLink className="h-3 w-3" />Map</a>
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
            <div><dt className="text-slate-500">Starting price</dt><dd className="font-medium text-navy-900">{r.priceFrom ?? "—"}</dd></div>
            <div><dt className="text-slate-500">Price range</dt><dd className="text-slate-700">{r.priceRange ?? "—"}</dd></div>
            <div><dt className="text-slate-500">Available units</dt><dd className="text-slate-700">{r.registered ? <>{r.matching} matching{r.similar ? ` (+${r.similar} similar)` : ""} · {r.available} of {r.registered} free</> : "No unit register"}</dd></div>
            <div><dt className="text-slate-500">Inventory verified</dt><dd className={r.stale ? "font-medium text-amber-700" : "text-slate-700"}>{r.verified}{r.stale && <AlertTriangle className="ml-1 inline h-3 w-3" />}</dd></div>
          </dl>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {r.criteria.map((c) => {
              const I = ICON[c.level];
              return <li key={c.key} title={`${c.label}: ${I.t}`} className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-700"><I.i className={`h-3 w-3 ${I.c}`} aria-label={I.t} /><span className="font-medium">{c.label}</span><span className="text-slate-500">{c.note}</span></li>;
            })}
          </ul>
          {r.amenities.length > 0 && <p className="mt-2 text-xs text-slate-500">Features: {r.amenities.join(" · ")}</p>}
          {r.reasons && <p className="mt-2 text-xs text-red-700">Excluded: {r.reasons.join("; ")}</p>}
        </div>
      </div>
    </li>
  );
}

export function MatchResults({ leadId, rows, excluded, staleDays }: { leadId: string | null; rows: ResultRow[]; excluded: ResultRow[]; staleDays: number }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectable = !!leadId;
  const staleSelected = rows.filter((r) => sel.has(r.id) && r.stale);
  const body = (
    <>
      {GROUPS.map((g) => {
        const list = rows.filter((r) => r.category === g.key);
        return (
          <section key={g.key} className="mb-6">
            <h2 className="text-sm font-semibold text-navy-900">{g.title} <span className="font-normal text-slate-500">({list.length})</span></h2>
            <p className="mb-2 text-xs text-slate-500">{g.help}</p>
            {list.length === 0 ? <p className="rounded-md border border-dashed border-slate-300 px-3 py-4 text-center text-sm text-slate-500">None.</p> : (
              <ul className="space-y-3">{list.map((r) => <ProjectCard key={r.id} r={r} selectable={selectable} checked={sel.has(r.id)} onToggle={() => toggle(r.id)} />)}</ul>
            )}
          </section>
        );
      })}
      {excluded.length > 0 && (
        <details className="mb-6">
          <summary className="cursor-pointer text-sm text-slate-600">Excluded projects ({excluded.length}) and why</summary>
          <ul className="mt-3 space-y-3">{excluded.map((r) => <ProjectCard key={r.id} r={r} selectable={false} checked={false} onToggle={() => {}} />)}</ul>
        </details>
      )}
    </>
  );
  if (!selectable) return body;
  return (
    <ActionForm action={shareProjectsAction} className="pb-28">
      {(s) => (
        <>
          <input type="hidden" name="leadId" value={leadId} />
          {body}
          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur lg:left-64">
            <div className="mx-auto flex max-w-6xl flex-col gap-2 md:flex-row md:items-center">
              <p className="text-sm text-navy-900"><span className="font-semibold">{sel.size}</span> selected to share</p>
              <Select name="channel" defaultValue="WHATSAPP" aria-label="Shared via" className="md:w-40">{SHARE_CHANNELS.map((c) => <option key={c} value={c}>{SHARE_CHANNEL_LABEL[c]}</option>)}</Select>
              <Input name="note" placeholder="Note (optional), e.g. sent brochure + price sheet" aria-label="Note" className="md:flex-1" />
              <SubmitButton>Record as shared</SubmitButton>
            </div>
            {staleSelected.length > 0 && (
              <label className="mx-auto mt-2 flex max-w-6xl items-start gap-2 text-xs text-amber-900">
                <input type="checkbox" name="confirmStale" className="mt-0.5 h-4 w-4 rounded border-amber-400" />
                I confirmed current availability and price with the developer for {staleSelected.map((r) => r.name).join(", ")} (inventory last verified over {staleDays} days ago or never). Final price and availability are not promised.
              </label>
            )}
            {(s.error || s.fieldErrors?.projectIds) && <p className="mx-auto mt-1 max-w-6xl text-xs text-red-600">{s.fieldErrors?.projectIds ?? ""}</p>}
          </div>
        </>
      )}
    </ActionForm>
  );
}

