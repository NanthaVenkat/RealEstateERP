"use client";
import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { buttonClass } from "@/components/ui/button";
import { MESSAGE_OUTCOMES, MESSAGE_OUTCOME_LABEL, TEMPLATE_CATEGORY_LABEL, renderTemplate, type TemplateVars } from "@/lib/lead-vocab";
import type { TemplateCategory } from "@prisma/client";
import { recordWhatsAppAction } from "@/app/(app)/crm-actions";
import { OptionalNext, type Opt } from "./forms";

type Tpl = { id: string; name: string; category: TemplateCategory; language: string; body: string };

/**
 * Manual WhatsApp: pick an approved template, check the filled-in text, open WhatsApp (wa.me) to send it from
 * your own phone/WhatsApp, then record the outcome here. Nothing is sent by the ERP itself.
 */
export function WhatsAppComposer({ leadId, waNumber, templates, baseVars, projectVars, projects, defaultProjectId, users, defaultAssigneeId, pendingCode }: {
  leadId: string; waNumber: string; templates: Tpl[]; baseVars: TemplateVars; projectVars: Record<string, TemplateVars>; projects: Opt[];
  defaultProjectId: string | null; users: Opt[]; defaultAssigneeId: string | null; pendingCode: string | null;
}) {
  const [templateId, setTemplateId] = useState("");
  const [projectId, setProjectId] = useState(defaultProjectId ?? "");
  const [edited, setEdited] = useState<string | null>(null);
  const tpl = templates.find((t) => t.id === templateId);
  const rendered = useMemo(() => (tpl ? renderTemplate(tpl.body, { ...baseVars, ...(projectVars[projectId] ?? {}) }) : ""), [tpl, baseVars, projectVars, projectId]);
  const message = edited ?? rendered;
  const unfilled = /\{\{\s*[a-z_]+\s*\}\}/i.test(message);
  if (!templates.length) return <p className="text-sm text-slate-500">No active templates yet. Add approved templates under Follow-ups → WhatsApp templates.</p>;
  return (
    <ActionForm action={recordWhatsAppAction} resetOnSuccess className="space-y-3">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            <input type="hidden" name="leadId" value={leadId} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Template" name="templateId" required error={e.templateId}>
                <Select id="templateId" name="templateId" value={templateId} onChange={(ev) => { setTemplateId(ev.target.value); setEdited(null); }}>
                  <option value="">Choose…</option>
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.name} · {TEMPLATE_CATEGORY_LABEL[t.category]} · {t.language}</option>)}
                </Select>
              </Field>
              <Field label="About project" name="projectId" error={e.projectId}>
                <Select id="projectId" name="projectId" value={projectId} onChange={(ev) => { setProjectId(ev.target.value); setEdited(null); }}>
                  <option value="">None</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Message" name="message" required error={e.message} hint={unfilled ? "Replace the remaining {{placeholders}} before sending." : "You can adjust the text; what is recorded is what you send."}>
              <Textarea id="message" name="message" rows={4} value={message} onChange={(ev) => setEdited(ev.target.value)} disabled={!tpl} />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <a href={tpl && !unfilled ? `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}` : undefined} target="_blank" rel="noopener noreferrer"
                aria-disabled={!tpl || unfilled} className={buttonClass("secondary", "sm", !tpl || unfilled ? "pointer-events-none opacity-50" : "text-emerald-700")}>
                <ExternalLink className="h-3.5 w-3.5" />1. Open in WhatsApp
              </a>
              <span className="text-xs text-slate-500">then record what happened:</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Outcome" name="outcome" required error={e.outcome}>
                <Select id="outcome" name="outcome" defaultValue="SENT">{MESSAGE_OUTCOMES.map((o) => <option key={o} value={o}>{MESSAGE_OUTCOME_LABEL[o]}</option>)}</Select>
              </Field>
              <Field label="Note / reply" name="note" error={e.note}><Input id="note" name="note" placeholder="Optional" /></Field>
            </div>
            {pendingCode && <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="completeFollowUp" defaultChecked className="h-4 w-4 rounded border-slate-300" />This message completes the pending follow-up {pendingCode}</label>}
            <OptionalNext users={users} defaultAssigneeId={defaultAssigneeId} e={e} />
            <div className="flex justify-end"><SubmitButton size="sm">2. Record in history</SubmitButton></div>
          </>
        );
      }}
    </ActionForm>
  );
}
