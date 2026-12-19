"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { markReadAction } from "./actions";

export function MarkRead({ id, label = "Mark read" }: { id?: string; label?: string }) {
  return (
    <ActionForm action={markReadAction}>
      {() => (
        <>
          {id ? <input type="hidden" name="id" value={id} /> : <input type="hidden" name="all" value="1" />}
          <SubmitButton size="sm" variant="secondary">{label}</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
