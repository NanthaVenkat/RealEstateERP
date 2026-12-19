"use client";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input } from "@/components/ui/form";
import { resetPasswordAction } from "../actions";

export function ResetForm({ token }: { token: string }) {
  return (
    <ActionForm action={resetPasswordAction} className="space-y-4">
      {(s) => s.ok ? (
        <Link href="/login" className="block text-center text-sm font-medium text-navy-700 hover:underline">Go to sign in</Link>
      ) : (
        <>
          <input type="hidden" name="token" value={token} />
          <Field label="New password" name="password" error={s.fieldErrors?.password}><Input id="password" name="password" type="password" autoComplete="new-password" /></Field>
          <Field label="Confirm password" name="confirm" error={s.fieldErrors?.confirm}><Input id="confirm" name="confirm" type="password" autoComplete="new-password" /></Field>
          <SubmitButton className="w-full">Update password</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
