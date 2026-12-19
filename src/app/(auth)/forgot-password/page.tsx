"use client";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input } from "@/components/ui/form";
import { forgotPasswordAction } from "../actions";

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold text-navy-950">Reset your password</h1>
      <p className="mt-1 text-sm text-slate-500">Enter your account email and we&apos;ll send a reset link.</p>
      <ActionForm action={forgotPasswordAction} className="mt-6 space-y-4">
        {() => (
          <>
            <Field label="Email" name="email"><Input id="email" name="email" type="email" required /></Field>
            <SubmitButton className="w-full">Send reset link</SubmitButton>
            <p className="text-center text-sm"><Link href="/login" className="text-navy-700 hover:underline">Back to sign in</Link></p>
          </>
        )}
      </ActionForm>
    </>
  );
}
