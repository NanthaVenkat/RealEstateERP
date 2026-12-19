"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmAction } from "@/components/confirm-action";
import { Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { disableMetaAction, enableMetaAction, regenerateVerifyTokenAction, saveMetaConfigAction, testMetaAction } from "../phase4-actions";

type Cfg = { adAccountId: string | null; apiVersion: string; pageIds: string[]; leadAds: boolean; syncHourIst: number; syncDays: number };

export function MetaConfigForm({ config, hasAccessToken, accessTokenHint, hasAppSecret, canEdit }: { config: Cfg; hasAccessToken: boolean; accessTokenHint: string | null; hasAppSecret: boolean; canEdit: boolean }) {
  return (
    <ActionForm action={saveMetaConfigAction} className="space-y-3">
      {(s) => (
        <>
          <fieldset disabled={!canEdit} className="contents">
            <FormSection title="Ad account" description="The Meta ad account to read spend and performance from, using a long-lived (system user) access token with ads_read.">
              <Field label="Ad account ID" name="adAccountId" required error={s.fieldErrors?.adAccountId} hint="Digits from Ads Manager; the act_ prefix is optional.">
                <Input id="adAccountId" name="adAccountId" defaultValue={config.adAccountId ?? ""} inputMode="numeric" autoComplete="off" />
              </Field>
              <Field label="Access token" name="accessToken" error={s.fieldErrors?.accessToken} hint={hasAccessToken ? `Stored (${accessTokenHint}). Leave blank to keep it.` : "Required. Stored encrypted; never shown again."}>
                <Input id="accessToken" name="accessToken" type="password" autoComplete="off" placeholder={hasAccessToken ? "•••••••• (unchanged)" : ""} />
              </Field>
              <Field label="Graph API version" name="apiVersion" required error={s.fieldErrors?.apiVersion} hint="Change only when Meta retires the version.">
                <Input id="apiVersion" name="apiVersion" defaultValue={config.apiVersion} />
              </Field>
              <Field label="Daily sync after (IST)" name="syncHourIst" error={s.fieldErrors?.syncHourIst}>
                <Select id="syncHourIst" name="syncHourIst" defaultValue={String(config.syncHourIst)}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
                </Select>
              </Field>
              <Field label="Days re-synced each time" name="syncDays" error={s.fieldErrors?.syncDays} hint="Meta revises recent days; 7 catches late corrections.">
                <Input id="syncDays" name="syncDays" type="number" min={1} max={28} defaultValue={config.syncDays} />
              </Field>
            </FormSection>
            <FormSection title="Lead Ads capture" description="New Facebook / Instagram lead-form submissions become ERP enquiries automatically (with the usual duplicate checks).">
              <Field label="Capture Lead Ads" name="leadAds">
                <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" id="leadAds" name="leadAds" defaultChecked={config.leadAds} className="h-4 w-4 rounded border-slate-300" /> Create enquiries from lead forms</label>
              </Field>
              <Field label="Facebook Page IDs" name="pageIds" error={s.fieldErrors?.pageIds} hint="The pages that own the lead forms, separated by commas.">
                <Input id="pageIds" name="pageIds" defaultValue={config.pageIds.join(", ")} autoComplete="off" />
              </Field>
              <Field label="App secret" name="appSecret" error={s.fieldErrors?.appSecret} hint={hasAppSecret ? "Stored. Leave blank to keep it." : "From the Meta app (Settings → Basic). Used to verify webhook signatures."}>
                <Input id="appSecret" name="appSecret" type="password" autoComplete="off" placeholder={hasAppSecret ? "•••••••• (unchanged)" : ""} />
              </Field>
            </FormSection>
          </fieldset>
          {canEdit && <div className="flex justify-end"><SubmitButton>Save Meta settings</SubmitButton></div>}
        </>
      )}
    </ActionForm>
  );
}

export function TestConnectionButton() {
  return (
    <ActionForm action={testMetaAction} className="space-y-2">
      {() => <SubmitButton variant="secondary" size="sm">Test connection</SubmitButton>}
    </ActionForm>
  );
}

export function EnableControls({ enabled }: { enabled: boolean }) {
  return enabled ? (
    <ConfirmAction action={disableMetaAction} fields={{}} label="Switch off" title="Switch off the Meta Ads integration?" danger confirmLabel="Switch off"
      message="Spend stops syncing and Lead Ads notifications are ignored until it is switched on again. Synced figures already stored are kept." />
  ) : (
    <ConfirmAction action={enableMetaAction} fields={{}} label="Switch on" variant="accent" title="Switch on the Meta Ads integration?" confirmLabel="Switch on"
      message="The requirements make this a business decision: record who approved the Meta access and any cost.">
      <Field label="Approval" name="approvalNote" required hint="Who approved it, when and any conditions.">
        <Textarea id="approvalNote" name="approvalNote" rows={3} placeholder="e.g. Approved by the Director on 18 Dec 2026; read-only access via the BBIT Business Manager system user." />
      </Field>
    </ConfirmAction>
  );
}

export function RegenerateTokenButton() {
  return (
    <ConfirmAction action={regenerateVerifyTokenAction} fields={{}} label="Generate new token" title="Generate a new verify token?" confirmLabel="Generate"
      message="Meta checks this token only when the webhook is (re)registered. After generating, paste the new token into the Meta app's webhook settings." />
  );
}
