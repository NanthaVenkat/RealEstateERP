"use client";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input } from "@/components/ui/form";
import { loginAction } from "../actions";

export function LoginForm({ next }: { next?: string }) {
  return (
    <ActionForm action={loginAction} className="space-y-4">
      {() => (
        <>
          <input type="hidden" name="next" value={next ?? ""} />
          <Field label="Email" name="email"><Input id="email" name="email" type="email" autoComplete="username" required autoFocus /></Field>
          <Field label="Password" name="password"><Input id="password" name="password" type="password" autoComplete="current-password" required /></Field>
          <SubmitButton className="w-full">Sign in</SubmitButton>
          <p className="text-center text-sm"><Link href="/forgot-password" className="text-navy-700 hover:underline">Forgot password?</Link></p>
        </>
      )}
    </ActionForm>
  );
}
