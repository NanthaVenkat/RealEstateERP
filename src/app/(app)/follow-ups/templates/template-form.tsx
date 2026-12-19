"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { TEMPLATE_CATEGORIES, TEMPLATE_CATEGORY_LABEL, TEMPLATE_PLACEHOLDERS, renderTemplate } from "@/lib/lead-vocab";
import { saveTemplateAction } from "../../crm-actions";

type T = { id: string; name: string; category: string; language: string; body: string; isActive: boolean } | null;
const SAMPLE = { customer_name: "Anita", project_name: "Sunrise Heights", project_location: "Whitefield, Bengaluru", developer_name: "Sunrise Builders", agent_name: "Priya", visit_date: "21 Dec 2026, 11:00 am IST", follow_up_date: "22 Dec 2026, 10:00 am IST" };

export function TemplateForm({ t }: { t: T }) {
  const [body, setBody] = useState(t?.body ?? "");
  return (
    <ActionForm action={saveTemplateAction} className="space-y-4">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            {t && <input type="hidden" name="id" value={t.id} />}
            <FormSection title="Template" description="Only approved wording should be added here. Editing a template does not change messages already sent.">
              <Field label="Name" name="name" required error={e.name}><Input id="name" name="name" defaultValue={t?.name} maxLength={100} placeholder="e.g. Site visit reminder" /></Field>
              <Field label="Category" name="category" required error={e.category}>
                <Select id="category" name="category" defaultValue={t?.category ?? ""}><option value="" disabled>Choose…</option>{TEMPLATE_CATEGORIES.map((c) => <option key={c} value={c}>{TEMPLATE_CATEGORY_LABEL[c]}</option>)}</Select>
              </Field>
              <Field label="Language" name="language" required error={e.language}><Input id="language" name="language" defaultValue={t?.language ?? "English"} maxLength={40} /></Field>
              <Field label="Message body" name="body" required error={e.body} className="md:col-span-2 lg:col-span-3"
                hint={`Placeholders: ${TEMPLATE_PLACEHOLDERS.map((p) => `{{${p}}}`).join(" ")}`}>
                <Textarea id="body" name="body" rows={6} value={body} onChange={(ev) => setBody(ev.target.value)} maxLength={4096} />
              </Field>
              <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="isActive" defaultChecked={t?.isActive ?? true} className="h-4 w-4 rounded border-slate-300" />Active (available to CRM users)</label>
            </FormSection>
            {body && (
              <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-card">
                <h3 className="text-sm font-semibold text-navy-900">Preview with sample values</h3>
                <p className="mt-3 max-w-md whitespace-pre-wrap rounded-lg bg-emerald-50 px-3 py-2 text-sm text-slate-800">{renderTemplate(body, SAMPLE)}</p>
              </section>
            )}
            <div className="flex justify-end"><SubmitButton>{t ? "Save changes" : "Create template"}</SubmitButton></div>
          </>
        );
      }}
    </ActionForm>
  );
}
