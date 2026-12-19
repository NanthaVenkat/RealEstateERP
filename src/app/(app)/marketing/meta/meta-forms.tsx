"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmAction } from "@/components/confirm-action";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { dismissLeadEventAction, fetchLeadsAction, linkCampaignAction, retryLeadEventAction, syncSpendAction } from "./actions";

export function SyncForm({ from, to }: { from: string; to: string }) {
  return (
    <ActionForm action={syncSpendAction} className="space-y-3">
      {(s) => (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From" name="sync-from" error={s.fieldErrors?.from}><Input id="sync-from" name="from" type="date" defaultValue={from} max={to} /></Field>
          <Field label="To" name="sync-to" error={s.fieldErrors?.to}><Input id="sync-to" name="to" type="date" defaultValue={to} max={to} /></Field>
          <SubmitButton>Sync spend now</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

/** Link a Meta campaign to an ERP campaign (or unlink). One form per Meta campaign row. */
export function LinkForm({ externalId, current, options }: { externalId: string; current: string | null; options: { id: string; label: string }[] }) {
  return (
    <ActionForm action={linkCampaignAction}>
      {(s) => (
        <div className="flex items-center gap-2">
          <input type="hidden" name="externalId" value={externalId} />
          <Select name="campaignId" defaultValue={current ?? ""} aria-label="ERP campaign" className="min-w-[220px]">
            <option value="">— Not linked —</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </Select>
          <SubmitButton size="sm" variant="secondary">Link</SubmitButton>
          {s.error && <span className="text-xs text-red-600">{s.error}</span>}
        </div>
      )}
    </ActionForm>
  );
}

export function UnlinkButton({ campaignId, code }: { campaignId: string; code: string }) {
  return (
    <ConfirmAction action={linkCampaignAction} fields={{ campaignId, externalId: "" }} label="Unlink" title={`Unlink ${code} from Meta?`} confirmLabel="Unlink"
      message="Spend stops syncing for this campaign. Synced days already stored are kept and still count." />
  );
}

export function FetchLeadsForm() {
  return (
    <ActionForm action={fetchLeadsAction}>
      {(s) => (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Fetch submissions from the last (days)" name="days" error={s.fieldErrors?.days}><Input id="days" name="days" type="number" min={1} max={90} defaultValue="7" className="w-28" /></Field>
          <SubmitButton variant="secondary">Fetch from Meta</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function RetryButton({ id }: { id: string }) {
  return <ConfirmAction action={retryLeadEventAction} fields={{ id }} label="Retry" title="Try capturing this lead again?" confirmLabel="Retry" message="The lead is fetched from Meta again if needed and captured with the usual duplicate checks." />;
}

export function DismissButton({ id }: { id: string }) {
  return (
    <ConfirmAction action={dismissLeadEventAction} fields={{ id }} label="Dismiss" title="Dismiss this lead notification?" confirmLabel="Dismiss" danger
      message="Use this when the lead was entered by hand or is not genuine. The notification stays in the history.">
      <Field label="Reason" name="reason" required><Textarea id="reason" name="reason" rows={2} /></Field>
    </ConfirmAction>
  );
}
