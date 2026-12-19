"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Alert, Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { toInputDate } from "@/lib/format";
import type { ActionState } from "@/lib/errors";

type Opt = { id: string; name: string; sub?: string };
export type CampaignValues = {
  id: string; name: string; platform: string; placement: string | null; objective: string | null; externalId: string | null; ownerId: string | null;
  status: string; startDate: Date; endDate: Date | null; approvedBudget: string | null; allocatedBudget: string | null; allocationMethod: string; notes: string | null;
  projects: { projectId: string; allocationPct: string | null }[];
};
const PLATFORMS: [string, string][] = [["FACEBOOK", "Facebook"], ["INSTAGRAM", "Instagram"], ["FACEBOOK_INSTAGRAM", "Facebook + Instagram"], ["GOOGLE", "Google"], ["WEBSITE", "Website"], ["OTHER", "Other"]];
const STATUSES: [string, string][] = [["DRAFT", "Draft"], ["SCHEDULED", "Scheduled"], ["LIVE", "Live"], ["PAUSED", "Paused"], ["COMPLETED", "Completed"], ["CANCELLED", "Cancelled"]];
const METHODS: [string, string, string][] = [
  ["UNALLOCATED", "Shared / unallocated", "Spend is reported for the campaign only; no project gets a share."],
  ["EQUAL", "Equal split", "BBIT has decided to split spend equally across the linked projects."],
  ["PERCENT", "Percentage per project", "Enter each project's share. Anything below 100% stays unallocated."],
];

export function CampaignForm({ action, c, users, projects }: { action: (s: ActionState, f: FormData) => Promise<ActionState>; c?: CampaignValues; users: Opt[]; projects: Opt[] }) {
  const [method, setMethod] = useState(c?.allocationMethod ?? "UNALLOCATED");
  const [linked, setLinked] = useState<Record<string, string>>(Object.fromEntries((c?.projects ?? []).map((p) => [p.projectId, p.allocationPct ?? ""])));
  const [filter, setFilter] = useState("");
  const sum = Object.values(linked).reduce((a, v) => a + (Number(v) || 0), 0);
  const toggle = (id: string) => setLinked((m) => { const n = { ...m }; if (id in n) delete n[id]; else n[id] = ""; return n; });
  const v = (k: keyof CampaignValues) => (c?.[k] as string | null | undefined) ?? "";
  const shown = projects.filter((p) => !filter || p.name.toLowerCase().includes(filter.toLowerCase()) || p.id in linked);

  return (
    <ActionForm action={action} className="space-y-4">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            {c && <input type="hidden" name="id" value={c.id} />}
            <FormSection title="Campaign">
              <Field label="Campaign name" name="name" required error={e.name} className="lg:col-span-2"><Input id="name" name="name" defaultValue={v("name")} /></Field>
              <Field label="Status" name="status" required error={e.status}>
                <Select id="status" name="status" defaultValue={v("status") || "DRAFT"}>{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
              </Field>
              <Field label="Platform" name="platform" required error={e.platform}>
                <Select id="platform" name="platform" defaultValue={v("platform") || "FACEBOOK"}>{PLATFORMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
              </Field>
              <Field label="Placement / channel" name="placement" error={e.placement} hint="e.g. Feed, Stories, Reels, Lead form"><Input id="placement" name="placement" defaultValue={v("placement")} /></Field>
              <Field label="Internal owner" name="ownerId" error={e.ownerId}>
                <Select id="ownerId" name="ownerId" defaultValue={v("ownerId")}><option value="">— Unassigned —</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
              </Field>
              <Field label="Objective" name="objective" error={e.objective} className="lg:col-span-2"><Input id="objective" name="objective" defaultValue={v("objective")} placeholder="e.g. Lead generation for launch week" /></Field>
              <Field label="Meta campaign ID" name="externalId" error={e.externalId} hint="Optional. Links this campaign to Meta Ads so spend and status sync automatically (Marketing → Meta Ads)."><Input id="externalId" name="externalId" defaultValue={v("externalId")} /></Field>
            </FormSection>
            <FormSection title="Dates & budget" description="Remaining budget = allocated budget (or approved, if none) minus actual spend.">
              <Field label="Start date" name="startDate" required error={e.startDate}><Input id="startDate" name="startDate" type="date" defaultValue={toInputDate(c?.startDate)} /></Field>
              <Field label="End date" name="endDate" error={e.endDate}><Input id="endDate" name="endDate" type="date" defaultValue={toInputDate(c?.endDate)} /></Field>
              <div className="hidden lg:block" />
              <Field label="Approved budget (₹)" name="approvedBudget" error={e.approvedBudget}><Input id="approvedBudget" name="approvedBudget" inputMode="decimal" defaultValue={v("approvedBudget")} /></Field>
              <Field label="Allocated budget (₹)" name="allocatedBudget" error={e.allocatedBudget} hint="Cannot exceed the approved budget."><Input id="allocatedBudget" name="allocatedBudget" inputMode="decimal" defaultValue={v("allocatedBudget")} /></Field>
            </FormSection>
            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-card">
              <h3 className="text-sm font-semibold text-navy-900">Projects promoted & spend allocation</h3>
              <p className="mt-0.5 text-xs text-slate-500">Spend is never split equally unless you choose that rule.</p>
              <div className="mt-4 grid gap-2 md:grid-cols-3">
                {METHODS.map(([k, l, d]) => (
                  <label key={k} className={`cursor-pointer rounded-md border p-3 text-sm ${method === k ? "border-navy-500 bg-navy-50" : "border-slate-200 hover:border-slate-300"}`}>
                    <span className="flex items-center gap-2 font-medium text-navy-900"><input type="radio" name="allocationMethod" value={k} checked={method === k} onChange={() => setMethod(k)} />{l}</span>
                    <span className="mt-1 block text-xs text-slate-500">{d}</span>
                  </label>
                ))}
              </div>
              {(e.allocationMethod || e.projects) && <div className="mt-3"><Alert>{e.allocationMethod ?? e.projects}</Alert></div>}
              <div className="mt-4">
                <Input placeholder="Filter projects…" value={filter} onChange={(ev) => setFilter(ev.target.value)} className="mb-2 max-w-xs" aria-label="Filter projects" />
                {projects.length === 0 ? <p className="text-sm text-slate-500">No active projects yet. Register a project first.</p> : (
                  <ul className="max-h-72 divide-y divide-slate-100 overflow-auto rounded-md border border-slate-200">
                    {shown.map((p) => {
                      const on = p.id in linked;
                      return (
                        <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                          <input type="checkbox" id={`p_${p.id}`} name="projectIds" value={p.id} checked={on} onChange={() => toggle(p.id)} />
                          <label htmlFor={`p_${p.id}`} className="flex-1 cursor-pointer">{p.name}{p.sub && <span className="ml-2 text-xs text-slate-500">{p.sub}</span>}</label>
                          {on && method === "PERCENT" && (
                            <span className="flex items-center gap-1">
                              <Input name={`pct_${p.id}`} aria-label={`Share for ${p.name}`} inputMode="decimal" className="h-8 w-20 text-right" value={linked[p.id]} onChange={(ev) => setLinked((m) => ({ ...m, [p.id]: ev.target.value }))} />
                              <span className="text-xs text-slate-500">%</span>
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="mt-2 text-xs text-slate-500">
                  {Object.keys(linked).length} project(s) linked
                  {method === "PERCENT" && <> · allocated <span className={sum > 100 ? "font-medium text-red-600" : "font-medium text-navy-800"}>{sum}%</span>{sum < 100 && `, ${100 - sum}% stays unallocated`}</>}
                  {method === "EQUAL" && Object.keys(linked).length > 0 && <> · {(100 / Object.keys(linked).length).toFixed(1)}% each</>}
                </p>
              </div>
            </section>
            <FormSection title="Notes"><Field label="Internal notes" name="notes" error={e.notes} className="md:col-span-2 lg:col-span-3"><Textarea id="notes" name="notes" rows={2} defaultValue={v("notes")} /></Field></FormSection>
            <div className="flex justify-end gap-2">
              <LinkButton href={c ? `/marketing/${c.id}` : "/marketing"} variant="secondary">Cancel</LinkButton>
              <SubmitButton>{c ? "Save changes" : "Create campaign"}</SubmitButton>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
