"use client";
import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import type { ActionState } from "@/lib/errors";
import { Alert } from "./ui/form";
import { buttonClass } from "./ui/button";

type Act = (prev: ActionState, fd: FormData) => Promise<ActionState>;

const PendingCtx = createContext<boolean | null>(null);

export function SubmitButton({ children, variant = "primary", size = "md", className, name, value }: { children: ReactNode; variant?: "primary" | "accent" | "danger" | "secondary"; size?: "sm" | "md"; className?: string; name?: string; value?: string }) {
  const ctx = useContext(PendingCtx);
  const { pending: formPending } = useFormStatus();
  const pending = ctx ?? formPending;
  return (
    <button type="submit" name={name} value={value} disabled={pending} className={buttonClass(variant, size, className)}>
      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

/**
 * Client wrapper around a server action. Calls the action directly (not via the `action` prop) so React does not
 * reset the form: on a validation error the user's input stays in place. Resets only on success when asked.
 * Pending state is tracked here from the action's own promise, so the button is released as soon as the server
 * answers and a second click cannot submit twice.
 * If the action redirects, the router navigates away and this form unmounts.
 */
export function ActionForm({ action, children, className, resetOnSuccess }: {
  action: Act; children: (s: ActionState) => ReactNode; className?: string; resetOnSuccess?: boolean;
}) {
  const [state, setState] = useState<ActionState>({});
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && resetOnSuccess) ref.current?.reset();
    if (state.error) ref.current?.querySelector<HTMLElement>("[role=alert]")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [state, resetOnSuccess]);
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy.current) return; // no double submits
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const fd = new FormData(e.currentTarget, submitter?.form === e.currentTarget ? submitter : undefined);
    busy.current = true;
    setPending(true);
    try {
      setState((await action(state, fd)) ?? {});
    } catch (err) {
      // Next.js signals redirect()/notFound() by throwing; let the router handle those.
      const digest = (err as { digest?: unknown })?.digest;
      if (typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK"))) throw err;
      setState({ error: "The request could not be completed. Check your connection and try again." });
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  return (
    <PendingCtx.Provider value={pending}>
      <form ref={ref} method="post" onSubmit={onSubmit} className={className} noValidate>
        {state.error && <div className="mb-4"><Alert>{state.error}</Alert></div>}
        {state.ok && state.message && <div className="mb-4"><Alert kind="success">{state.message}</Alert></div>}
        {children(state)}
      </form>
    </PendingCtx.Provider>
  );
}
