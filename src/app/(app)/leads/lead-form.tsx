"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import {
  LEAD_SOURCES, PRIORITIES, PRIORITY_LABEL, PROPERTY_TYPES, PURPOSES, PURPOSE_LABEL, SOURCE_LABEL, STATUS_LABEL, TIMELINES, TIMELINE_LABEL,
} from "@/lib/lead-vocab";
import type { ActionState } from "@/lib/errors";
import { lookupMobileAction, type MobileMatch } from "./actions";

type Opt = { id: string; name: string };
export type LeadFormOptions = {
  projects: (Opt & { developerId: string })[]; developers: Opt[]; campaigns: (Opt & { platform: string })[]; users: Opt[];
};
export type LeadValues = Record<string, string | null> & { id?: string };
const CAMPAIGN_SOURCE: Record<string, string> = { FACEBOOK: "FACEBOOK", INSTAGRAM: "INSTAGRAM", FACEBOOK_INSTAGRAM: "FACEBOOK", GOOGLE: "GOOGLE", WEBSITE: "WEBSITE" };

export function LeadForm({ action, mode, values = {}, options }: { action: (s: ActionState, f: FormData) => Promise<ActionState>; mode: "capture" | "edit"; values?: LeadValues; options: LeadFormOptions }) {
  const v = (k: string) => values[k] ?? "";
  const [developerId, setDeveloperId] = useState(v("developerId"));
  const [projectId, setProjectId] = useState(v("projectId"));
  const [source, setSource] = useState(v("source") || "FACEBOOK");
  const [match, setMatch] = useState<MobileMatch>(null);
  const [checking, startCheck] = useTransition();
  const projects = options.projects.filter((p) => !developerId || p.developerId === developerId);

  const onMobileBlur = (raw: string) => {
    if (raw.replace(/\D/g, "").length < 10) { setMatch(null); return; }
    startCheck(async () => setMatch(await lookupMobileAction(raw)));
  };
  const onCampaign = (id: string) => {
    const c = options.campaigns.find((x) => x.id === id);
    if (c && CAMPAIGN_SOURCE[c.platform]) setSource(CAMPAIGN_SOURCE[c.platform]);
  };

  return (
    <ActionForm action={action} className="space-y-4">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            {values.id && <input type="hidden" name="id" value={values.id} />}
            {mode === "capture" && (
              <FormSection title="Customer" description="The mobile number identifies the customer. An existing customer is reused, so one person never becomes two records.">
                <Field label="Mobile number" name="mobile" required error={e.mobile} hint={checking ? "Checking for an existing customer…" : "10-digit Indian number or +country code"}>
                  <Input id="mobile" name="mobile" inputMode="tel" autoComplete="off" defaultValue={v("mobile")} onBlur={(ev) => onMobileBlur(ev.target.value)} />
                </Field>
                <Field label="Customer name" name="name" required error={e.name}><Input id="name" name="name" defaultValue={v("name")} autoComplete="off" /></Field>
                <Field label="Alternate number" name="altMobile" error={e.altMobile}><Input id="altMobile" name="altMobile" inputMode="tel" defaultValue={v("altMobile")} /></Field>
                <Field label="Email" name="email" error={e.email}><Input id="email" name="email" type="email" defaultValue={v("email")} /></Field>
                <Field label="Customer city" name="city" error={e.city}><Input id="city" name="city" defaultValue={v("city")} /></Field>
                {match && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 md:col-span-2 lg:col-span-3" role="status">
                    <p><span className="font-medium">Existing customer:</span> <Link href={`/leads/customers/${match.id}`} className="underline" target="_blank">{match.code} {match.name}</Link>{match.email ? ` · ${match.email}` : ""}{match.city ? ` · ${match.city}` : ""}. This enquiry will be added to their profile.</p>
                    {match.leads.length > 0 && (
                      <ul className="mt-1 list-disc pl-5 text-xs">
                        {match.leads.slice(0, 6).map((l) => (
                          <li key={l.id}><Link href={`/leads/${l.id}`} className="underline" target="_blank">{l.code}</Link> · {l.project?.name ?? "No project"} · {STATUS_LABEL[l.status]}{l.assignee ? ` · ${l.assignee.name}` : ""}</li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-1 text-xs">An open enquiry for the same project cannot be created twice — log the interaction on that lead instead.</p>
                  </div>
                )}
              </FormSection>
            )}
            <FormSection title="Enquiry">
              <Field label="Received date & time (IST)" name="receivedAt" required error={e.receivedAt}><Input id="receivedAt" name="receivedAt" type="datetime-local" defaultValue={v("receivedAt")} /></Field>
              <Field label="Source" name="source" required error={e.source}>
                <Select id="source" name="source" value={source} onChange={(ev) => setSource(ev.target.value)}>{LEAD_SOURCES.map((x) => <option key={x} value={x}>{SOURCE_LABEL[x]}</option>)}</Select>
              </Field>
              <Field label="Campaign" name="campaignId" error={e.campaignId}>
                <Select id="campaignId" name="campaignId" defaultValue={v("campaignId")} onChange={(ev) => onCampaign(ev.target.value)}><option value="">— None —</option>{options.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
              </Field>
              <Field label="Developer (if known)" name="developerId" error={e.developerId}>
                <Select id="developerId" name="developerId" value={developerId} onChange={(ev) => { setDeveloperId(ev.target.value); setProjectId(""); }}><option value="">— Not specified —</option>{options.developers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
              </Field>
              <Field label="Project enquired (if known)" name="projectId" error={e.projectId} hint="Choosing a project sets its developer.">
                <Select id="projectId" name="projectId" value={projectId} onChange={(ev) => { setProjectId(ev.target.value); const p = options.projects.find((x) => x.id === ev.target.value); if (p) setDeveloperId(p.developerId); }}>
                  <option value="">— Not specified —</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Field>
              <Field label="Priority" name="priority" error={e.priority}>
                <Select id="priority" name="priority" defaultValue={v("priority")}><option value="">— Not set —</option>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</Select>
              </Field>
              {mode === "capture" && (
                <Field label="Assign to" name="assigneeId" error={e.assigneeId} hint="Assigned leads move to Calling Pending.">
                  <Select id="assigneeId" name="assigneeId" defaultValue={v("assigneeId")}><option value="">— Leave unassigned —</option>{options.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
                </Field>
              )}
            </FormSection>
            <FormSection title="Requirement">
              <Field label="Property type" name="propertyType" error={e.propertyType}>
                <Select id="propertyType" name="propertyType" defaultValue={v("propertyType")}><option value="">— Any —</option>{PROPERTY_TYPES.map((t) => <option key={t} value={t}>{t[0] + t.slice(1).toLowerCase()}</option>)}</Select>
              </Field>
              <Field label="Budget from (₹)" name="budgetMin" error={e.budgetMin}><Input id="budgetMin" name="budgetMin" inputMode="decimal" defaultValue={v("budgetMin")} /></Field>
              <Field label="Budget up to (₹)" name="budgetMax" error={e.budgetMax}><Input id="budgetMax" name="budgetMax" inputMode="decimal" defaultValue={v("budgetMax")} /></Field>
              <Field label="Preferred area / locality" name="preferredArea" error={e.preferredArea}><Input id="preferredArea" name="preferredArea" defaultValue={v("preferredArea")} /></Field>
              <Field label="Preferred city" name="preferredCity" error={e.preferredCity}><Input id="preferredCity" name="preferredCity" defaultValue={v("preferredCity")} /></Field>
              <Field label="BHK" name="bhk" error={e.bhk}><Input id="bhk" name="bhk" inputMode="numeric" defaultValue={v("bhk")} /></Field>
              <Field label="Plot size / area" name="plotSize" error={e.plotSize} hint="e.g. 30×40, 1,200 sq.ft"><Input id="plotSize" name="plotSize" defaultValue={v("plotSize")} /></Field>
              <Field label="Facing" name="facing" error={e.facing}><Input id="facing" name="facing" defaultValue={v("facing")} /></Field>
              <Field label="Purpose" name="purpose" error={e.purpose}>
                <Select id="purpose" name="purpose" defaultValue={v("purpose")}><option value="">— Not stated —</option>{PURPOSES.map((p) => <option key={p} value={p}>{PURPOSE_LABEL[p]}</option>)}</Select>
              </Field>
              <Field label="Purchase timeline" name="timeline" error={e.timeline}>
                <Select id="timeline" name="timeline" defaultValue={v("timeline")}><option value="">— Not stated —</option>{TIMELINES.map((t) => <option key={t} value={t}>{TIMELINE_LABEL[t]}</option>)}</Select>
              </Field>
              <Field label="Other preferences" name="preferences" error={e.preferences} className="md:col-span-2"><Textarea id="preferences" name="preferences" rows={2} defaultValue={v("preferences")} /></Field>
            </FormSection>
            {mode === "capture" && (
              <FormSection title="First remarks">
                <Field label="Discussion notes" name="remarks" error={e.remarks} hint="Saved as the first timeline entry. Timeline entries are permanent." className="md:col-span-2 lg:col-span-3"><Textarea id="remarks" name="remarks" rows={3} defaultValue={v("remarks")} /></Field>
              </FormSection>
            )}
            <div className="flex justify-end gap-2">
              <LinkButton href={values.id ? `/leads/${values.id}` : "/leads"} variant="secondary">Cancel</LinkButton>
              <SubmitButton>{mode === "capture" ? "Save lead" : "Save changes"}</SubmitButton>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
