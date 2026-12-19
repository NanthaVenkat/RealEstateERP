"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import type { ActionState } from "@/lib/errors";

type U = { id: string; name: string; email: string; phone: string | null; designation: string | null; role: string };

export function UserForm({ action, user, canEdit = true }: { action: (s: ActionState, f: FormData) => Promise<ActionState>; user?: U; canEdit?: boolean }) {
  return (
    <ActionForm action={action} className="space-y-4">
      {(s) => (
        <>
          {user && <input type="hidden" name="id" value={user.id} />}
          <FormSection title="Account">
            <Field label="Full name" name="name" required error={s.fieldErrors?.name}><Input id="name" name="name" defaultValue={user?.name} disabled={!canEdit} /></Field>
            <Field label="Email (login)" name="email" required error={s.fieldErrors?.email}><Input id="email" name="email" type="email" defaultValue={user?.email} disabled={!canEdit} /></Field>
            <Field label="Role" name="role" required error={s.fieldErrors?.role}>
              <Select id="role" name="role" defaultValue={user?.role ?? "ADMIN"} disabled={!canEdit}>
                <option value="ADMIN">Admin</option>
                <option value="SUPER_ADMIN">Super Admin</option>
              </Select>
            </Field>
            <Field label="Mobile" name="phone" error={s.fieldErrors?.phone}><Input id="phone" name="phone" defaultValue={user?.phone ?? ""} disabled={!canEdit} /></Field>
            <Field label="Designation" name="designation" error={s.fieldErrors?.designation}><Input id="designation" name="designation" defaultValue={user?.designation ?? ""} disabled={!canEdit} /></Field>
            {!user && (
              <Field label="Initial password" name="password" required error={s.fieldErrors?.password} hint="At least 10 characters with letters and numbers. Share it securely.">
                <Input id="password" name="password" type="password" autoComplete="new-password" />
              </Field>
            )}
          </FormSection>
          {canEdit && (
            <div className="flex justify-end gap-2">
              <LinkButton href="/users" variant="secondary">Cancel</LinkButton>
              <SubmitButton>{user ? "Save changes" : "Create user"}</SubmitButton>
            </div>
          )}
        </>
      )}
    </ActionForm>
  );
}
