"use client";
import { ConfirmAction } from "@/components/confirm-action";
import { Field, Input } from "@/components/ui/form";
import { updateRegisterAction } from "../actions";

export function RegisterEditButton({ id, fileName, title, reference, expiryDate, suggestedExpiry }: { id: string; fileName: string; title: string; reference: string; expiryDate: string; suggestedExpiry?: string }) {
  return (
    <ConfirmAction action={updateRegisterAction} fields={{ id }} label="Edit" variant="ghost" title="Register details" confirmLabel="Save"
      message={<>For <b className="break-all">{fileName}</b>. The file itself is not changed.</>}>
      <div className="space-y-3">
        <Field label="Title" name="title" hint="A readable name, e.g. “Sunrise Builders channel partner agreement 2026”."><Input id={`t-${id}`} name="title" defaultValue={title} maxLength={200} /></Field>
        <Field label="Reference" name="reference" hint="Agreement, approval or RERA number."><Input id={`r-${id}`} name="reference" defaultValue={reference} maxLength={100} /></Field>
        <Field label="Expiry date" name="expiryDate" hint={suggestedExpiry && !expiryDate ? `The developer's agreement expiry on record is ${suggestedExpiry}; enter it here if this file is that agreement.` : "Leave blank if it does not expire."}>
          <Input id={`e-${id}`} name="expiryDate" type="date" defaultValue={expiryDate} />
        </Field>
      </div>
    </ConfirmAction>
  );
}
