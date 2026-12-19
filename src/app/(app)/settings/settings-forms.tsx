"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input } from "@/components/ui/form";
import { changePasswordAction, saveSettingsAction } from "./actions";

export function SettingsForms({ settings, canEdit }: { settings: { organisationName: string; verificationStaleDays: number; agreementExpiryWarningDays: number }; canEdit: boolean }) {
  return (
    <div className="space-y-6">
      <ActionForm action={changePasswordAction} resetOnSuccess className="space-y-3">
        {(s) => (
          <>
            <FormSection title="My password" description="Changing your password signs out your other sessions.">
              <Field label="Current password" name="current" error={s.fieldErrors?.current}><Input id="current" name="current" type="password" autoComplete="current-password" /></Field>
              <Field label="New password" name="password" error={s.fieldErrors?.password} hint="10+ characters, letters and numbers"><Input id="password" name="password" type="password" autoComplete="new-password" /></Field>
              <Field label="Confirm new password" name="confirm" error={s.fieldErrors?.confirm}><Input id="confirm" name="confirm" type="password" autoComplete="new-password" /></Field>
            </FormSection>
            <div className="flex justify-end"><SubmitButton>Change password</SubmitButton></div>
          </>
        )}
      </ActionForm>
      <ActionForm action={saveSettingsAction} className="space-y-3">
        {() => (
          <>
            <fieldset disabled={!canEdit} className="contents">
              <FormSection title="System" description={canEdit ? undefined : "Only Super Admins can change system settings."}>
                <Field label="Organisation name" name="organisationName"><Input id="organisationName" name="organisationName" defaultValue={settings.organisationName} /></Field>
                <Field label="Project verification is stale after (days)" name="verificationStaleDays" hint="Projects not re-verified within this period are flagged."><Input id="verificationStaleDays" name="verificationStaleDays" type="number" min={1} defaultValue={settings.verificationStaleDays} /></Field>
                <Field label="Warn before agreement expiry (days)" name="agreementExpiryWarningDays"><Input id="agreementExpiryWarningDays" name="agreementExpiryWarningDays" type="number" min={1} defaultValue={settings.agreementExpiryWarningDays} /></Field>
              </FormSection>
            </fieldset>
            {canEdit && <div className="flex justify-end"><SubmitButton>Save settings</SubmitButton></div>}
          </>
        )}
      </ActionForm>
    </div>
  );
}
