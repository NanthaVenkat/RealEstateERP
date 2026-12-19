"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { createUnitAction } from "../actions";
import { UnitFields, allowedTypes } from "../unit-fields";

type P = { id: string; name: string; projectCode: string; projectType: string };

export function NewUnitsForm({ projects, defaultProject }: { projects: P[]; defaultProject?: string }) {
  const [projectId, setProjectId] = useState(defaultProject ?? "");
  const project = projects.find((p) => p.id === projectId);
  const allowed = allowedTypes(project?.projectType);
  const [type, setType] = useState(allowed[0]);
  const [mode, setMode] = useState<"single" | "series">("single");
  const effType = allowed.includes(type) ? type : allowed[0];
  return (
    <ActionForm action={createUnitAction} className="space-y-4">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            <input type="hidden" name="mode" value={mode} />
            <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-sm">
              {(["single", "series"] as const).map((m) => (
                <button key={m} type="button" onClick={() => setMode(m)} className={cn("rounded px-3 py-1.5", mode === m ? "bg-navy-800 text-white" : "text-slate-600 hover:bg-slate-50")}>
                  {m === "single" ? "Single unit" : "Series (bulk)"}
                </button>
              ))}
            </div>
            <FormSection title="Unit" description={mode === "series" ? "Creates consecutive unit numbers with the same attributes; adjust individual units afterwards." : undefined}>
              <Field label="Project" name="projectId" required error={e.projectId}>
                <Select id="projectId" name="projectId" value={projectId} onChange={(ev) => setProjectId(ev.target.value)}>
                  <option value="">— Select project —</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.projectCode})</option>)}
                </Select>
              </Field>
              {mode === "single" ? (
                <Field label="Unit / plot / villa number" name="unitNumber" required error={e.unitNumber}><Input id="unitNumber" name="unitNumber" placeholder="e.g. A-1203 or P-17" /></Field>
              ) : (
                <>
                  <Field label="Prefix" name="prefix" error={e.prefix}><Input id="prefix" name="prefix" placeholder="P-" /></Field>
                  <Field label="Start number" name="start" required error={e.start}><Input id="start" name="start" type="number" min={0} defaultValue={1} /></Field>
                  <Field label="How many" name="count" required error={e.count}><Input id="count" name="count" type="number" min={1} max={500} defaultValue={10} /></Field>
                  <Field label="Zero-pad to digits" name="pad" hint="3 → P-001"><Input id="pad" name="pad" type="number" min={0} max={6} defaultValue={0} /></Field>
                </>
              )}
              <UnitFields e={e} type={effType} setType={setType} allowed={allowed} />
            </FormSection>
            <div className="flex justify-end gap-2">
              <LinkButton href={projectId ? `/inventory?project=${projectId}` : "/inventory"} variant="secondary">Done</LinkButton>
              <SubmitButton>{mode === "series" ? "Create units" : "Add unit"}</SubmitButton>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
