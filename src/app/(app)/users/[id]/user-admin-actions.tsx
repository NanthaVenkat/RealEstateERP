"use client";
import { useActionState } from "react";
import { KeyRound } from "lucide-react";
import { ConfirmAction } from "@/components/confirm-action";
import { buttonClass } from "@/components/ui/button";
import { Alert } from "@/components/ui/form";
import { issueResetLinkAction, setUserActiveAction } from "../actions";
import type { ActionState } from "@/lib/errors";

export function UserAdminActions({ id, active, self }: { id: string; active: boolean; self: boolean }) {
  const [reset, resetAction, pending] = useActionState(issueResetLinkAction, {} as ActionState);
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2">
        {active && (
          <form action={resetAction}>
            <input type="hidden" name="id" value={id} />
            <button className={buttonClass("secondary", "sm")} disabled={pending}><KeyRound className="h-3.5 w-3.5" />Issue reset link</button>
          </form>
        )}
        {!self && (
          <ConfirmAction action={setUserActiveAction} fields={{ id, active: String(!active) }} variant={active ? "danger" : "primary"} danger={active}
            label={active ? "Deactivate" : "Reactivate"} title={active ? "Deactivate this user?" : "Reactivate this user?"}
            message={active ? "They will be signed out immediately and cannot sign in. Their records and history are kept." : "They will be able to sign in again with their existing password."}
            confirmLabel={active ? "Deactivate" : "Reactivate"} />
        )}
      </div>
      {reset.error && <Alert>{reset.error}</Alert>}
      {reset.ok && (
        <div className="max-w-xl"><Alert kind="info">One-time link (valid 30 min). Share it with the user privately:<br /><code className="break-all text-xs">{reset.message}</code></Alert></div>
      )}
    </div>
  );
}
