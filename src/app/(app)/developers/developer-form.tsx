"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { humanize, toInputDate } from "@/lib/format";
import type { ActionState } from "@/lib/errors";

type Dev = Record<string, unknown> & { id: string };
const STATUSES = ["PROSPECT", "UNDER_DISCUSSION", "AGREEMENT_PENDING", "ACTIVE", "INACTIVE", "SUSPENDED"];

export function DeveloperForm({ action, dev, users }: { action: (s: ActionState, f: FormData) => Promise<ActionState>; dev?: Dev; users: { id: string; name: string }[] }) {
  const v = (k: string) => (dev?.[k] as string | null | undefined) ?? "";
  return (
    <ActionForm action={action} className="space-y-4">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            {dev && <input type="hidden" name="id" value={dev.id} />}
            <FormSection title="Company">
              <Field label="Company name" name="companyName" required error={e.companyName}><Input id="companyName" name="companyName" defaultValue={v("companyName")} /></Field>
              <Field label="Display name" name="displayName" error={e.displayName}><Input id="displayName" name="displayName" defaultValue={v("displayName")} /></Field>
              <Field label="Onboarding status" name="status" required error={e.status}>
                <Select id="status" name="status" defaultValue={v("status") || "PROSPECT"}>{STATUSES.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}</Select>
              </Field>
              <Field label="GSTIN" name="gstNumber" error={e.gstNumber} hint="15 characters, e.g. 29ABCDE1234F1Z5"><Input id="gstNumber" name="gstNumber" defaultValue={v("gstNumber")} className="uppercase" /></Field>
              <Field label="Registration details (CIN / RERA promoter ID)" name="registrationDetails" error={e.registrationDetails} className="lg:col-span-2"><Input id="registrationDetails" name="registrationDetails" defaultValue={v("registrationDetails")} /></Field>
            </FormSection>
            <FormSection title="Primary contact">
              <Field label="Contact person" name="contactPerson" required error={e.contactPerson}><Input id="contactPerson" name="contactPerson" defaultValue={v("contactPerson")} /></Field>
              <Field label="Designation" name="designation" error={e.designation}><Input id="designation" name="designation" defaultValue={v("designation")} /></Field>
              <Field label="Mobile number" name="mobile" required error={e.mobile}><Input id="mobile" name="mobile" inputMode="tel" defaultValue={v("mobile")} /></Field>
              <Field label="Email" name="email" error={e.email}><Input id="email" name="email" type="email" defaultValue={v("email")} /></Field>
              <Field label="City" name="city" required error={e.city}><Input id="city" name="city" defaultValue={v("city")} /></Field>
              <Field label="Office address" name="officeAddress" error={e.officeAddress} className="md:col-span-2 lg:col-span-3"><Textarea id="officeAddress" name="officeAddress" rows={2} defaultValue={v("officeAddress")} /></Field>
            </FormSection>
            <FormSection title="BBIT relationship & agreement">
              <Field label="BBIT relationship owner" name="relationshipOwnerId" error={e.relationshipOwnerId}>
                <Select id="relationshipOwnerId" name="relationshipOwnerId" defaultValue={v("relationshipOwnerId")}>
                  <option value="">— Unassigned —</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </Select>
              </Field>
              <Field label="Agreement start date" name="agreementStartDate" error={e.agreementStartDate}><Input id="agreementStartDate" name="agreementStartDate" type="date" defaultValue={toInputDate(dev?.agreementStartDate as Date)} /></Field>
              <Field label="Agreement expiry date" name="agreementExpiryDate" error={e.agreementExpiryDate}><Input id="agreementExpiryDate" name="agreementExpiryDate" type="date" defaultValue={toInputDate(dev?.agreementExpiryDate as Date)} /></Field>
              {!dev && (
                <Field label="Agreement document" name="agreement" hint="Optional. More files can be added later." className="lg:col-span-3">
                  <input id="agreement" type="file" name="agreement" accept=".pdf,.png,.jpg,.jpeg,.docx" className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-1.5 file:text-sm file:text-navy-700" />
                </Field>
              )}
            </FormSection>
            <div className="flex justify-end gap-2">
              <LinkButton href={dev ? `/developers/${dev.id}` : "/developers"} variant="secondary">Cancel</LinkButton>
              <SubmitButton>{dev ? "Save changes" : "Create developer"}</SubmitButton>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
