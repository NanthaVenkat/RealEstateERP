"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { humanize } from "@/lib/format";
import type { ActionState } from "@/lib/errors";

const TRIGGERS = ["BOOKING", "AGREEMENT", "REGISTRATION", "PAYMENT_MILESTONE", "OTHER"];

/** mode "create" picks project + unit type; mode "revise" keeps them fixed and asks for a reason. */
export function RuleForm({ action, mode, projects, defaultProject, revising, cancelHref }: {
  action: (s: ActionState, f: FormData) => Promise<ActionState>;
  mode: "create" | "revise";
  projects?: { id: string; name: string; code: string }[];
  defaultProject?: string;
  revising?: Record<string, unknown>;
  cancelHref: string;
}) {
  const [type, setType] = useState(String(revising?.commissionType ?? "PERCENTAGE"));
  const v = (k: string) => (revising?.[k] == null ? "" : String(revising[k]));
  return (
    <ActionForm action={action} className="space-y-4">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            {mode === "revise" && <input type="hidden" name="id" value={v("id")} />}
            {mode === "create" && (
              <FormSection title="Scope" description="Commission is configured per project. Add separate rules when a unit type has different terms.">
                <Field label="Project" name="projectId" required error={e.projectId}>
                  <Select id="projectId" name="projectId" defaultValue={defaultProject ?? ""}>
                    <option value="">— Select project —</option>
                    {projects?.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                  </Select>
                </Field>
                <Field label="Applicable unit type" name="applicablePropertyType" error={e.applicablePropertyType} hint="A rule for a specific type overrides an “All units” rule.">
                  <Select id="applicablePropertyType" name="applicablePropertyType" defaultValue="">
                    <option value="">All units</option><option value="PLOT">Plots</option><option value="APARTMENT">Apartments</option><option value="VILLA">Villas</option>
                  </Select>
                </Field>
                <Field label="Applicable category / notes" name="applicableCategory" error={e.applicableCategory}><Input id="applicableCategory" name="applicableCategory" placeholder="e.g. Phase 2 towers only" /></Field>
              </FormSection>
            )}
            {mode === "revise" && <input type="hidden" name="applicableCategory" value={v("applicableCategory")} />}
            <FormSection title="Terms">
              <Field label="Commission type" name="commissionType" required error={e.commissionType}>
                <Select id="commissionType" name="commissionType" value={type} onChange={(ev) => setType(ev.target.value)}>
                  <option value="PERCENTAGE">Percentage of sale value</option><option value="FIXED">Fixed amount per unit</option>
                </Select>
              </Field>
              {type === "PERCENTAGE" ? (
                <Field label="Rate (%)" name="rate" required error={e.rate}><Input id="rate" name="rate" inputMode="decimal" defaultValue={v("rate")} placeholder="e.g. 2.5" /></Field>
              ) : (
                <Field label="Fixed amount (₹)" name="fixedAmount" required error={e.fixedAmount}><Input id="fixedAmount" name="fixedAmount" inputMode="numeric" defaultValue={v("fixedAmount")} /></Field>
              )}
              <Field label="Commission trigger" name="trigger" required error={e.trigger}>
                <Select id="trigger" name="trigger" defaultValue={v("trigger") || "BOOKING"}>{TRIGGERS.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</Select>
              </Field>
              <Field label="Trigger details" name="triggerNotes" error={e.triggerNotes} className="md:col-span-2"><Input id="triggerNotes" name="triggerNotes" defaultValue={v("triggerNotes")} placeholder="e.g. after customer pays 10% of sale value" /></Field>
              <Field label="Payment due (days)" name="paymentDueDays" error={e.paymentDueDays}><Input id="paymentDueDays" name="paymentDueDays" type="number" min={0} max={365} defaultValue={v("paymentDueDays")} /></Field>
              <Field label="Payment terms" name="paymentTerms" error={e.paymentTerms} className="md:col-span-2 lg:col-span-3"><Textarea id="paymentTerms" name="paymentTerms" rows={2} defaultValue={v("paymentTerms")} placeholder="Instalments, milestones and conditions" /></Field>
            </FormSection>
            <FormSection title="Effective period & evidence">
              <Field label="Effective start date" name="effectiveFrom" required error={e.effectiveFrom} hint={mode === "revise" ? "The current rule closes the day before." : undefined}><Input id="effectiveFrom" name="effectiveFrom" type="date" /></Field>
              <Field label="Effective end date" name="effectiveTo" error={e.effectiveTo} hint="Leave blank if open-ended."><Input id="effectiveTo" name="effectiveTo" type="date" /></Field>
              <Field label="Agreement / written approval" name="agreement" hint="PDF or image, optional.">
                <input id="agreement" type="file" name="agreement" accept=".pdf,.png,.jpg,.jpeg,.docx" className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-1.5 file:text-sm file:text-navy-700" />
              </Field>
              {mode === "revise" && (
                <Field label="Reason for revision" name="revisionReason" required error={e.revisionReason} className="md:col-span-2 lg:col-span-3"><Textarea id="revisionReason" name="revisionReason" rows={2} placeholder="e.g. Addendum dated 10 Dec 2026 raises rate to 3%" /></Field>
              )}
              <Field label="Internal notes" name="notes" error={e.notes} className="md:col-span-2 lg:col-span-3"><Textarea id="notes" name="notes" rows={2} /></Field>
            </FormSection>
            <div className="flex justify-end gap-2">
              <LinkButton href={cancelHref} variant="secondary">Cancel</LinkButton>
              <SubmitButton>{mode === "revise" ? "Save revision" : "Create rule"}</SubmitButton>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
