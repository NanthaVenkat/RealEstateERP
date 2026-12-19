"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { createPolicyAction, updatePolicyAction } from "./actions";

type Opt = { value: string; label: string };
type Policy = { id: string; title: string; category: string; description: string | null; ownerId: string | null; reviewIntervalMonths: number | null };

export function PolicyForm({ policy, categories, users }: { policy?: Policy; categories: Opt[]; users: Opt[] }) {
  return (
    <ActionForm action={policy ? updatePolicyAction : createPolicyAction} className="space-y-5">
      {(s) => (
        <>
          {policy && <input type="hidden" name="id" value={policy.id} />}
          <FormSection title="Policy" description="What the policy is and who looks after it. The wording is kept in versions.">
            <Field label="Title" name="title" required error={s.fieldErrors?.title} className="md:col-span-2">
              <Input id="title" name="title" defaultValue={policy?.title} maxLength={200} />
            </Field>
            <Field label="Category" name="category" required error={s.fieldErrors?.category}>
              <Select id="category" name="category" defaultValue={policy?.category ?? ""}>
                <option value="">Choose…</option>
                {categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </Select>
            </Field>
            <Field label="Owner" name="ownerId" error={s.fieldErrors?.ownerId} hint="Responsible for keeping it up to date.">
              <Select id="ownerId" name="ownerId" defaultValue={policy?.ownerId ?? ""}>
                <option value="">No owner</option>
                {users.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
              </Select>
            </Field>
            <Field label="Review every (months)" name="reviewIntervalMonths" error={s.fieldErrors?.reviewIntervalMonths} hint="Sets the default review date when a version is published. Leave blank for no regular review.">
              <Input id="reviewIntervalMonths" name="reviewIntervalMonths" type="number" min={1} max={60} defaultValue={policy?.reviewIntervalMonths ?? ""} />
            </Field>
            <Field label="Summary" name="description" error={s.fieldErrors?.description} className="md:col-span-2" hint="One or two lines shown in the list.">
              <Textarea id="description" name="description" rows={2} defaultValue={policy?.description ?? ""} maxLength={1000} />
            </Field>
          </FormSection>
          {!policy && (
            <FormSection title="First version" description="Saved as draft version 1. It is not in force until a Super Admin publishes it.">
              <Field label="Policy text" name="body" required error={s.fieldErrors?.body} className="md:col-span-2" hint="Plain text. Blank lines separate paragraphs; start a line with a number or “-” for lists.">
                <Textarea id="body" name="body" rows={16} className="font-mono text-[13px]" />
              </Field>
            </FormSection>
          )}
          <div className="flex justify-end"><SubmitButton>{policy ? "Save details" : "Create draft"}</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}
