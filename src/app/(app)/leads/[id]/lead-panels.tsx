"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { ACTIVITY_LABEL, CALL_OUTCOMES, CALL_TYPES, CLOSED_STATUSES, LEAD_STATUSES, OUTCOME_LABEL, PROJECT_ACTIVITY_TYPES, REASON_REQUIRED, STATUS_LABEL, USER_ACTIVITY_TYPES, toIstLocal } from "@/lib/lead-vocab";
import type { ActivityType, LeadStatus } from "@prisma/client";
import { addActivityAction, assignLeadsAction, changeStatusAction } from "../actions";
import { OptionalNext } from "@/components/crm/forms";

type Opt = { id: string; name: string };

export function ActivityForm({ leadId, status, projects, defaultProjectId, users, assigneeId, pending }: {
  leadId: string; status: LeadStatus; projects: Opt[]; defaultProjectId: string | null; users: Opt[]; assigneeId: string | null; pending: { code: string; due: string } | null;
}) {
  const [type, setType] = useState<ActivityType>("CALL_OUTBOUND");
  const [newStatus, setNewStatus] = useState("");
  const isCall = CALL_TYPES.includes(type);
  const isProject = PROJECT_ACTIVITY_TYPES.includes(type);
  const isWhatsApp = type === "WHATSAPP_SENT";
  const needReason = !!newStatus && (REASON_REQUIRED.includes(newStatus as LeadStatus) || CLOSED_STATUSES.includes(status));
  return (
    <ActionForm action={addActivityAction} resetOnSuccess className="space-y-3">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            <input type="hidden" name="leadId" value={leadId} />
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Interaction" name="type" required error={e.type}>
                <Select id="type" name="type" value={type} onChange={(ev) => setType(ev.target.value as ActivityType)}>{USER_ACTIVITY_TYPES.map((t) => <option key={t} value={t}>{ACTIVITY_LABEL[t]}</option>)}</Select>
              </Field>
              <Field label="When (IST)" name="occurredAt" error={e.occurredAt} hint="Leave blank for now.">
                <Input id="occurredAt" name="occurredAt" type="datetime-local" max={toIstLocal(new Date())} />
              </Field>
              {isCall && (
                <Field label="Call outcome" name="callOutcome" required error={e.callOutcome}>
                  <Select id="callOutcome" name="callOutcome" defaultValue=""><option value="" disabled>Choose…</option>{CALL_OUTCOMES.map((o) => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}</Select>
                </Field>
              )}
              {isProject && (
                <Field label="Project" name="projectId" required error={e.projectId}>
                  <Select id="projectId" name="projectId" defaultValue={defaultProjectId ?? ""}><option value="">Choose…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
                </Field>
              )}
              {isWhatsApp && <Field label="Template used" name="templateName" error={e.templateName} hint="For a free-text message. Use the WhatsApp card to send from a template."><Input id="templateName" name="templateName" /></Field>}
            </div>
            <Field label={isCall ? "Call notes" : "Notes"} name="body" error={e.body}><Textarea id="body" name="body" rows={3} placeholder="What was discussed? Entries are permanent; add a new entry to correct one." /></Field>
            {(isProject || type === "NEGOTIATION" || type === "MEETING") && <Field label="Customer response" name="customerResponse" error={e.customerResponse}><Input id="customerResponse" name="customerResponse" placeholder="e.g. Liked the layout, concerned about distance" /></Field>}
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Update status (optional)" name="newStatus" error={e.newStatus}>
                <Select id="newStatus" name="newStatus" value={newStatus} onChange={(ev) => setNewStatus(ev.target.value)}>
                  <option value="">Keep {STATUS_LABEL[status]}</option>
                  {LEAD_STATUSES.filter((x) => x !== status && x !== "BOOKED").map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
                </Select>
              </Field>
              {needReason && <Field label="Reason" name="reason" required error={e.reason}><Input id="reason" name="reason" /></Field>}
            </div>
            {pending && (
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" name="completeFollowUp" defaultChecked className="h-4 w-4 rounded border-slate-300" />
                This interaction completes the pending follow-up {pending.code} <span className="text-xs text-slate-500">(due {pending.due})</span>
              </label>
            )}
            {!CLOSED_STATUSES.includes(status) && <OptionalNext users={users} defaultAssigneeId={assigneeId} e={e} />}
            <div className="flex justify-end"><SubmitButton>Save to timeline</SubmitButton></div>
          </>
        );
      }}
    </ActionForm>
  );
}

export function StatusForm({ leadId, status }: { leadId: string; status: LeadStatus }) {
  const [to, setTo] = useState<string>(status);
  const needReason = to !== status && (REASON_REQUIRED.includes(to as LeadStatus) || CLOSED_STATUSES.includes(status));
  return (
    <ActionForm action={changeStatusAction} className="space-y-2">
      {(s) => (
        <>
          <input type="hidden" name="leadId" value={leadId} />
          <Select name="status" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Lead status">
            {LEAD_STATUSES.filter((x) => x !== "BOOKED" || x === status).map((x) => <option key={x} value={x} disabled={x === "BOOKED"}>{STATUS_LABEL[x]}</option>)}
          </Select>
          <p className="text-xs text-slate-500">Booked is set by confirming a booking under Bookings &amp; Sales.</p>
          {needReason && <><Input name="reason" placeholder={CLOSED_STATUSES.includes(status) ? "Reason for reopening" : "Reason (required)"} aria-label="Reason" />{s.fieldErrors?.reason && <p className="text-xs text-red-600">{s.fieldErrors.reason}</p>}</>}
          <SubmitButton variant="secondary" size="sm" className="w-full">Update status</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function AssignForm({ leadId, assigneeId, users }: { leadId: string; assigneeId: string | null; users: Opt[] }) {
  return (
    <ActionForm action={assignLeadsAction} className="space-y-2">
      {() => (
        <>
          <input type="hidden" name="ids" value={leadId} />
          <Select name="toUserId" defaultValue={assigneeId ?? "none"} aria-label="Owner">
            <option value="none">— Unassigned —</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </Select>
          <Input name="note" placeholder="Note (optional)" aria-label="Assignment note" />
          <SubmitButton variant="secondary" size="sm" className="w-full">Change owner</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
