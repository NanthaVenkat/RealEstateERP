"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmAction } from "@/components/confirm-action";
import { Field, Input } from "@/components/ui/form";
import { runAllAction, runRuleAction, saveRuleAction } from "../phase4-actions";

type Rule = { key: string; title: string; enabled: boolean; params: Record<string, unknown> };
type User = { id: string; name: string; role: string };

function UserChecks({ name, users, selected, error, hint }: { name: string; users: User[]; selected: string[]; error?: string; hint: string }) {
  return (
    <Field label={name === "userIds" ? "Rotation (in the order listed)" : "Alert recipients"} error={error} hint={hint} className="md:col-span-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-md border border-slate-200 p-2">
        {users.map((u) => (
          <label key={u.id} className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" name={name} value={u.id} defaultChecked={selected.includes(u.id)} className="h-4 w-4 rounded border-slate-300" />
            {u.name}{u.role === "SUPER_ADMIN" && <span className="text-[11px] text-slate-500">(Super Admin)</span>}
          </label>
        ))}
      </div>
    </Field>
  );
}

export function RuleForm({ rule, users, canEdit }: { rule: Rule; users: User[]; canEdit: boolean }) {
  const p = rule.params;
  return (
    <ActionForm action={saveRuleAction} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="key" value={rule.key} />
          <fieldset disabled={!canEdit} className="grid gap-3 md:grid-cols-2">
            <label className="flex items-center gap-2 text-sm font-medium text-navy-900 md:col-span-2">
              <input type="checkbox" name="enabled" defaultChecked={rule.enabled} className="h-4 w-4 rounded border-slate-300" /> Rule is on
            </label>
            {"userIds" in p && <UserChecks name="userIds" users={users} selected={(p.userIds as string[]) ?? []} error={s.fieldErrors?.userIds} hint="New leads go to these users in turn." />}
            {"dueMinutes" in p && (
              <Field label="First call due after (minutes)" name={`${rule.key}-dueMinutes`} error={s.fieldErrors?.dueMinutes}>
                <Input id={`${rule.key}-dueMinutes`} name="dueMinutes" type="number" min={5} max={1440} defaultValue={String(p.dueMinutes)} />
              </Field>
            )}
            {"afterHours" in p && (
              <Field label="After (hours)" name={`${rule.key}-afterHours`} error={s.fieldErrors?.afterHours}>
                <Input id={`${rule.key}-afterHours`} name="afterHours" type="number" min={1} max={720} defaultValue={String(p.afterHours)} />
              </Field>
            )}
            {"withinDays" in p && (
              <Field label="Warn this many days ahead" name={`${rule.key}-withinDays`} error={s.fieldErrors?.withinDays}>
                <Input id={`${rule.key}-withinDays`} name="withinDays" type="number" min={1} max={180} defaultValue={String(p.withinDays)} />
              </Field>
            )}
            {"recipientIds" in p && <UserChecks name="recipientIds" users={users} selected={(p.recipientIds as string[]) ?? []} error={s.fieldErrors?.recipientIds} hint="Leave all unticked to notify every active Super Admin." />}
          </fieldset>
          {canEdit && (
            <div className="flex flex-wrap justify-end gap-2">
              <RunRuleButton rule={rule} />
              <SubmitButton size="sm">Save</SubmitButton>
            </div>
          )}
        </>
      )}
    </ActionForm>
  );
}

function RunRuleButton({ rule }: { rule: Rule }) {
  return (
    <ConfirmAction action={runRuleAction} fields={{ key: rule.key }} label="Run now" title={`Run "${rule.title}" now?`} confirmLabel="Run now"
      message={rule.key === "AUTO_ASSIGN" || rule.key === "FIRST_FOLLOW_UP" ? "Uses the saved settings and acts on leads captured since the rule was switched on." : "Uses the saved settings. Notifications already sent are not repeated."} />
  );
}

export function RunAllButton() {
  return (
    <ConfirmAction action={runAllAction} fields={{}} label="Run all switched-on rules" variant="secondary" title="Run all switched-on rules now?" confirmLabel="Run now"
      message="The scheduler does this every 15 minutes; running now just doesn't wait." />
  );
}
