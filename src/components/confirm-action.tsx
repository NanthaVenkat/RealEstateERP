"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import type { ActionState } from "@/lib/errors";
import { buttonClass } from "./ui/button";
import { SubmitButton } from "./action-form";
import { Alert } from "./ui/form";

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/** A button that opens a confirmation dialog, then submits a server action with hidden fields (and optional extra inputs). */
export function ConfirmAction({ action, fields, label, title, message, confirmLabel = "Confirm", variant = "secondary", danger, size = "sm", children }: {
  action: Act; fields: Record<string, string>; label: ReactNode; title: string; message: ReactNode; confirmLabel?: string;
  variant?: "primary" | "secondary" | "danger" | "ghost" | "accent"; danger?: boolean; size?: "sm" | "md"; children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, formAction] = useActionState(action, {} as ActionState);
  useEffect(() => {
    if (state.ok) ref.current?.close();
  }, [state]);
  return (
    <>
      <button type="button" className={buttonClass(variant, size)} onClick={() => ref.current?.showModal()}>{label}</button>
      <dialog ref={ref} className="w-[92vw] max-w-md rounded-lg p-0 shadow-xl backdrop:bg-navy-950/40">
        <form action={formAction} className="p-5">
          <h2 className="text-base font-semibold text-navy-950">{title}</h2>
          <div className="mt-2 text-sm text-slate-600">{message}</div>
          {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          {children && <div className="mt-4 space-y-3">{children}</div>}
          {state.error && <div className="mt-3"><Alert>{state.error}</Alert></div>}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={buttonClass("secondary")} onClick={() => ref.current?.close()}>Cancel</button>
            <SubmitButton variant={danger ? "danger" : "primary"}>{confirmLabel}</SubmitButton>
          </div>
        </form>
      </dialog>
    </>
  );
}
