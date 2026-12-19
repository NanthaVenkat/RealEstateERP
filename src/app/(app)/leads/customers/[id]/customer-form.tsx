"use client";
import { useRef } from "react";
import { Pencil } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input } from "@/components/ui/form";
import { buttonClass } from "@/components/ui/button";
import type { ActionState } from "@/lib/errors";
import { updateCustomerAction } from "../../actions";

export function EditCustomer({ c }: { c: { id: string; name: string; mobile: string; altMobile: string | null; email: string | null; city: string | null } }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={buttonClass("secondary")} onClick={() => ref.current?.showModal()}><Pencil className="h-4 w-4" />Edit profile</button>
      <dialog ref={ref} className="w-[95vw] max-w-lg rounded-lg p-0 shadow-xl backdrop:bg-navy-950/40">
        <ActionForm action={async (s: ActionState, f: FormData) => { const r = await updateCustomerAction(s, f); if (r.ok) ref.current?.close(); return r; }} className="space-y-3 p-5">
          {(s) => {
            const e = s.fieldErrors ?? {};
            return (
              <>
                <h2 className="text-base font-semibold text-navy-950">Edit customer profile</h2>
                <input type="hidden" name="id" value={c.id} />
                <Field label="Name" name="cname" required error={e.name}><Input id="cname" name="name" defaultValue={c.name} /></Field>
                <Field label="Mobile" name="cmobile" required error={e.mobile} hint="Must not belong to another customer."><Input id="cmobile" name="mobile" defaultValue={c.mobile} /></Field>
                <Field label="Alternate number" name="calt" error={e.altMobile}><Input id="calt" name="altMobile" defaultValue={c.altMobile ?? ""} /></Field>
                <Field label="Email" name="cemail" error={e.email}><Input id="cemail" name="email" type="email" defaultValue={c.email ?? ""} /></Field>
                <Field label="City" name="ccity" error={e.city}><Input id="ccity" name="city" defaultValue={c.city ?? ""} /></Field>
                <div className="flex justify-end gap-2"><button type="button" className={buttonClass("secondary")} onClick={() => ref.current?.close()}>Cancel</button><SubmitButton>Save</SubmitButton></div>
              </>
            );
          }}
        </ActionForm>
      </dialog>
    </>
  );
}
