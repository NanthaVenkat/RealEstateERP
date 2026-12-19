"use client";
import { useEffect, useState, type ReactNode } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { CHANNEL_LABEL, FOLLOW_UP_CHANNELS, INTEREST_LABEL, INTEREST_LEVELS, RESPONSE_LABEL, SUGGESTION_RESPONSES, toIstLocal } from "@/lib/lead-vocab";
import {
  cancelFollowUpAction, closeFollowUpAction, closeVisitAction, completeVisitAction, postponeFollowUpAction, rescheduleVisitAction, scheduleFollowUpAction, scheduleVisitAction,
  suggestionResponseAction,
} from "@/app/(app)/crm-actions";

export type Opt = { id: string; name: string };
type Errors = Record<string, string>;
const nowLocal = () => toIstLocal(new Date());
const inLocal = (ms: number) => toIstLocal(new Date(Date.now() + ms));

/** Next follow-up: when, what, how, who. `prefix` "next" for forms that close an interaction. */
export function FollowUpFields({ users, defaultAssigneeId, e, prefix = "", required, defaultDue }: {
  users: Opt[]; defaultAssigneeId?: string | null; e: Errors; prefix?: "" | "next"; required?: boolean; defaultDue?: string;
}) {
  const n = (k: string) => (prefix ? `next${k[0].toUpperCase()}${k.slice(1)}` : k);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={prefix ? "Next follow-up (IST)" : "Due (IST)"} name={n("dueAt")} required={required} error={e[n("dueAt")]}>
        <Input id={n("dueAt")} name={n("dueAt")} type="datetime-local" min={nowLocal()} defaultValue={defaultDue} />
      </Field>
      <Field label="Channel" name={n("channel")} error={e[n("channel")]}>
        <Select id={n("channel")} name={n("channel")} defaultValue="CALL">{FOLLOW_UP_CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}</Select>
      </Field>
      <Field label={prefix ? "Next action" : "Action"} name={n("action")} required={required} error={e[n("action")]} className="sm:col-span-2">
        <Input id={n("action")} name={n("action")} placeholder="e.g. Call to confirm Saturday visit; send price sheet" maxLength={500} />
      </Field>
      <Field label="Owner" name={n("assigneeId")} error={e[n("assigneeId")]} hint="Blank = the lead's owner." className="sm:col-span-2">
        <Select id={n("assigneeId")} name={n("assigneeId")} defaultValue={defaultAssigneeId ?? ""}>
          <option value="">Lead owner</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </Select>
      </Field>
    </div>
  );
}

/** Optional "schedule the next follow-up" section, collapsed until ticked. */
export function OptionalNext({ users, defaultAssigneeId, e, label = "Schedule the next follow-up" }: { users: Opt[]; defaultAssigneeId?: string | null; e: Errors; label?: string }) {
  const [on, setOn] = useState(!!(e.nextDueAt || e.nextAction));
  return (
    <div className="rounded-md border border-slate-200 p-3">
      <label className="flex items-center gap-2 text-sm text-navy-900"><input type="checkbox" checked={on} onChange={(ev) => setOn(ev.target.checked)} className="h-4 w-4 rounded border-slate-300" />{label}</label>
      {on && <div className="mt-3"><FollowUpFields users={users} defaultAssigneeId={defaultAssigneeId} e={e} prefix="next" defaultDue={inLocal(86400_000)} /></div>}
    </div>
  );
}

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="mt-2 rounded-md border border-navy-100 bg-navy-50/40 p-3 text-left">
      <div className="mb-2 flex items-center justify-between"><p className="text-sm font-medium text-navy-900">{title}</p><button type="button" onClick={onClose} className="text-xs text-slate-500 hover:text-navy-800">Close</button></div>
      {children}
    </div>
  );
}

// ───────── Follow-ups ─────────

export function ScheduleFollowUpForm({ leadId, users, defaultAssigneeId }: { leadId: string; users: Opt[]; defaultAssigneeId?: string | null }) {
  return (
    <ActionForm action={scheduleFollowUpAction} resetOnSuccess className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="leadId" value={leadId} />
          <FollowUpFields users={users} defaultAssigneeId={defaultAssigneeId} e={s.fieldErrors ?? {}} required defaultDue={inLocal(86400_000)} />
          <div className="flex justify-end"><SubmitButton size="sm">Schedule follow-up</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}

type FuMode = "complete" | "missed" | "postpone" | "cancel" | null;
/** Complete / missed / postpone / cancel controls for one pending follow-up. */
export function FollowUpControls({ id, code, users, defaultAssigneeId, compact }: { id: string; code: string; users: Opt[]; defaultAssigneeId?: string | null; compact?: boolean }) {
  const [mode, setMode] = useState<FuMode>(null);
  const btn = (m: Exclude<FuMode, null>, label: string, variant: "primary" | "secondary" = "secondary") => (
    <Button type="button" size="sm" variant={mode === m ? "primary" : variant} onClick={() => setMode(mode === m ? null : m)} aria-expanded={mode === m}>{label}</Button>
  );
  return (
    <div>
      <div className={`flex flex-wrap gap-1.5 ${compact ? "justify-end" : ""}`}>
        {btn("complete", "Complete")}{btn("postpone", "Postpone")}{btn("missed", "Missed")}{btn("cancel", "Cancel")}
      </div>
      {mode === "complete" && (
        <Panel title={`Complete ${code}`} onClose={() => setMode(null)}>
          <ActionForm action={closeFollowUpAction} className="space-y-3">
            {(s) => (
              <>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="COMPLETED" />
                <Field label="What happened" name="outcome" required error={s.fieldErrors?.outcome}><Textarea id="outcome" name="outcome" rows={2} placeholder="e.g. Spoke to customer, wants a Saturday visit" /></Field>
                <OptionalNext users={users} defaultAssigneeId={defaultAssigneeId} e={s.fieldErrors ?? {}} />
                <div className="flex justify-end"><SubmitButton size="sm">Mark completed</SubmitButton></div>
              </>
            )}
          </ActionForm>
        </Panel>
      )}
      {mode === "missed" && (
        <Panel title={`Mark ${code} as missed`} onClose={() => setMode(null)}>
          <ActionForm action={closeFollowUpAction} className="space-y-3">
            {(s) => (
              <>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="MISSED" />
                <Field label="Why it was missed" name="outcome" required error={s.fieldErrors?.outcome}><Input id="outcome" name="outcome" placeholder="e.g. On leave; customer unreachable all day" /></Field>
                <OptionalNext users={users} defaultAssigneeId={defaultAssigneeId} e={s.fieldErrors ?? {}} label="Reschedule as a new follow-up" />
                <div className="flex justify-end"><SubmitButton size="sm" variant="secondary">Mark missed</SubmitButton></div>
              </>
            )}
          </ActionForm>
        </Panel>
      )}
      {mode === "postpone" && (
        <Panel title={`Postpone ${code}`} onClose={() => setMode(null)}>
          <ActionForm action={postponeFollowUpAction} className="grid gap-3 sm:grid-cols-2">
            {(s) => (
              <>
                <input type="hidden" name="id" value={id} />
                <Field label="New date/time (IST)" name="dueAt" required error={s.fieldErrors?.dueAt}><Input id="dueAt" name="dueAt" type="datetime-local" min={nowLocal()} defaultValue={inLocal(86400_000)} /></Field>
                <Field label="Reason" name="reason" required error={s.fieldErrors?.reason}><Input id="reason" name="reason" placeholder="e.g. Customer travelling" /></Field>
                <div className="flex justify-end sm:col-span-2"><SubmitButton size="sm">Postpone</SubmitButton></div>
              </>
            )}
          </ActionForm>
        </Panel>
      )}
      {mode === "cancel" && (
        <Panel title={`Cancel ${code}`} onClose={() => setMode(null)}>
          <ActionForm action={cancelFollowUpAction} className="space-y-3">
            {(s) => (
              <>
                <input type="hidden" name="id" value={id} />
                <Field label="Reason" name="reason" required error={s.fieldErrors?.reason}><Input id="reason" name="reason" placeholder="e.g. Customer asked not to call this month" /></Field>
                <div className="flex justify-end"><SubmitButton size="sm" variant="danger">Cancel follow-up</SubmitButton></div>
              </>
            )}
          </ActionForm>
        </Panel>
      )}
    </div>
  );
}

// ───────── Site visits ─────────

type UnitOpt = { id: string; unitNumber: string; label: string };
export function ScheduleVisitForm({ leadId, projects, users, defaultProjectId, defaultCoordinatorId }: {
  leadId: string; projects: Opt[]; users: Opt[]; defaultProjectId?: string | null; defaultCoordinatorId?: string | null;
}) {
  const [projectId, setProjectId] = useState(defaultProjectId ?? "");
  const [units, setUnits] = useState<UnitOpt[] | null>(null);
  useEffect(() => {
    setUnits(null);
    if (!projectId) return;
    let live = true;
    fetch(`/api/projects/${projectId}/units`).then((r) => (r.ok ? r.json() : [])).then((u: UnitOpt[]) => live && setUnits(u)).catch(() => live && setUnits([]));
    return () => { live = false; };
  }, [projectId]);
  return (
    <ActionForm action={scheduleVisitAction} resetOnSuccess className="space-y-3">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            <input type="hidden" name="leadId" value={leadId} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Project" name="projectId" required error={e.projectId}>
                <Select id="projectId" name="projectId" value={projectId} onChange={(ev) => setProjectId(ev.target.value)}>
                  <option value="">Choose…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Field>
              <Field label="Unit / plot" name="unitId" error={e.unitId} hint={projectId && units?.length === 0 ? "No units in the register." : "Optional."}>
                <Select id="unitId" name="unitId" defaultValue="" disabled={!units?.length}>
                  <option value="">{projectId && !units ? "Loading…" : "Not specific"}</option>
                  {units?.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
                </Select>
              </Field>
              <Field label="Date & time (IST)" name="scheduledAt" required error={e.scheduledAt}><Input id="scheduledAt" name="scheduledAt" type="datetime-local" defaultValue={inLocal(86400_000)} /></Field>
              <Field label="Coordinator" name="coordinatorId" error={e.coordinatorId} hint="Blank = the lead's owner.">
                <Select id="coordinatorId" name="coordinatorId" defaultValue={defaultCoordinatorId ?? ""}><option value="">Lead owner</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
              </Field>
            </div>
            <Field label="Notes" name="notes" error={e.notes}><Input id="notes" name="notes" placeholder="e.g. Pickup from Whitefield metro, bring family" /></Field>
            <div className="flex justify-end"><SubmitButton size="sm">Schedule visit</SubmitButton></div>
          </>
        );
      }}
    </ActionForm>
  );
}

type VMode = "complete" | "reschedule" | "noshow" | "cancel" | null;
/** Outcome controls for one scheduled visit. `follow` sends the user to the new visit after rescheduling. */
export function VisitControls({ id, code, users, defaultAssigneeId, started, follow, compact }: {
  id: string; code: string; users: Opt[]; defaultAssigneeId?: string | null; started: boolean; follow?: boolean; compact?: boolean;
}) {
  const [mode, setMode] = useState<VMode>(null);
  const btn = (m: Exclude<VMode, null>, label: string, disabled?: boolean, title?: string) => (
    <Button type="button" size="sm" variant={mode === m ? "primary" : "secondary"} onClick={() => setMode(mode === m ? null : m)} aria-expanded={mode === m} disabled={disabled} title={title}>{label}</Button>
  );
  return (
    <div>
      <div className={`flex flex-wrap gap-1.5 ${compact ? "justify-end" : ""}`}>
        {btn("complete", "Record outcome")}{btn("reschedule", "Reschedule")}{btn("noshow", "No show", !started, "Available after the visit time")}{btn("cancel", "Cancel")}
      </div>
      {mode === "complete" && (
        <Panel title={`Visit outcome · ${code}`} onClose={() => setMode(null)}>
          <ActionForm action={completeVisitAction} className="space-y-3">
            {(s) => {
              const e = s.fieldErrors ?? {};
              return (
                <>
                  <input type="hidden" name="id" value={id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Visited at (IST)" name="visitedAt" required error={e.visitedAt}><Input id="visitedAt" name="visitedAt" type="datetime-local" max={nowLocal()} defaultValue={nowLocal()} /></Field>
                    <Field label="Interest level" name="interestLevel" required error={e.interestLevel}>
                      <Select id="interestLevel" name="interestLevel" defaultValue=""><option value="" disabled>Choose…</option>{INTEREST_LEVELS.map((l) => <option key={l} value={l}>{INTEREST_LABEL[l]}</option>)}</Select>
                    </Field>
                  </div>
                  <Field label="Customer response" name="feedback" required error={e.feedback}><Textarea id="feedback" name="feedback" rows={2} placeholder="What did the customer say about the project?" /></Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Objections" name="objections" error={e.objections}><Input id="objections" name="objections" placeholder="e.g. Price, distance to office" /></Field>
                    <Field label="Preferred unit" name="preferredUnit" error={e.preferredUnit}><Input id="preferredUnit" name="preferredUnit" placeholder="e.g. Plot 14, east facing" /></Field>
                  </div>
                  <Field label="Evidence / confirmation note" name="evidenceNote" error={e.evidenceNote} hint="Upload photos on the visit page."><Input id="evidenceNote" name="evidenceNote" placeholder="e.g. Selfie at site office, developer register signed" /></Field>
                  <div className="rounded-md border border-slate-200 p-3">
                    <p className="mb-2 text-xs font-medium text-slate-600">Next step (required)</p>
                    <FollowUpFields users={users} defaultAssigneeId={defaultAssigneeId} e={e} prefix="next" required defaultDue={inLocal(86400_000)} />
                  </div>
                  <div className="flex justify-end"><SubmitButton size="sm">Save outcome</SubmitButton></div>
                </>
              );
            }}
          </ActionForm>
        </Panel>
      )}
      {mode === "reschedule" && (
        <Panel title={`Reschedule ${code}`} onClose={() => setMode(null)}>
          <ActionForm action={rescheduleVisitAction} className="grid gap-3 sm:grid-cols-2">
            {(s) => (
              <>
                <input type="hidden" name="id" value={id} />{follow && <input type="hidden" name="follow" value="1" />}
                <Field label="New date & time (IST)" name="scheduledAt" required error={s.fieldErrors?.scheduledAt}><Input id="scheduledAt" name="scheduledAt" type="datetime-local" min={nowLocal()} defaultValue={inLocal(86400_000)} /></Field>
                <Field label="Coordinator" name="coordinatorId" error={s.fieldErrors?.coordinatorId}>
                  <Select id="coordinatorId" name="coordinatorId" defaultValue=""><option value="">Keep current</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
                </Field>
                <Field label="Reason" name="reason" required error={s.fieldErrors?.reason} className="sm:col-span-2"><Input id="reason" name="reason" placeholder="e.g. Customer asked for Sunday" /></Field>
                <div className="flex justify-end sm:col-span-2"><SubmitButton size="sm">Reschedule</SubmitButton></div>
              </>
            )}
          </ActionForm>
        </Panel>
      )}
      {(mode === "noshow" || mode === "cancel") && (
        <Panel title={mode === "noshow" ? `No show · ${code}` : `Cancel ${code}`} onClose={() => setMode(null)}>
          <ActionForm action={closeVisitAction} className="space-y-3">
            {(s) => (
              <>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={mode === "noshow" ? "NO_SHOW" : "CANCELLED"} />
                <Field label="Reason" name="reason" required error={s.fieldErrors?.reason}><Input id="reason" name="reason" placeholder={mode === "noshow" ? "e.g. Customer did not answer on the day" : "e.g. Customer postponed purchase"} /></Field>
                <OptionalNext users={users} defaultAssigneeId={defaultAssigneeId} e={s.fieldErrors ?? {}} />
                <div className="flex justify-end"><SubmitButton size="sm" variant={mode === "cancel" ? "danger" : "secondary"}>{mode === "noshow" ? "Record no-show" : "Cancel visit"}</SubmitButton></div>
              </>
            )}
          </ActionForm>
        </Panel>
      )}
    </div>
  );
}

// ───────── Project responses ─────────

export function SuggestionResponseForm({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>Record response</Button>;
  return (
    <ActionForm action={suggestionResponseAction} className="mt-2 space-y-2">
      {(s) => (
        <>
          <input type="hidden" name="id" value={id} />
          <Select name="response" defaultValue="" aria-label="Customer response"><option value="" disabled>Customer response…</option>{SUGGESTION_RESPONSES.filter((r) => r !== "AWAITING").map((r) => <option key={r} value={r}>{RESPONSE_LABEL[r]}</option>)}</Select>
          {s.fieldErrors?.response && <p className="text-xs text-red-600">{s.fieldErrors.response}</p>}
          <Input name="note" placeholder="What did they say? (required if not interested)" aria-label="Response note" />
          {s.fieldErrors?.note && <p className="text-xs text-red-600">{s.fieldErrors.note}</p>}
          <div className="flex justify-end gap-2"><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Close</Button><SubmitButton size="sm">Save</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}
