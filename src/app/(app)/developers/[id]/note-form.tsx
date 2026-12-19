"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Select, Textarea } from "@/components/ui/form";
import { addDeveloperNoteAction } from "../actions";

export function NoteForm({ developerId }: { developerId: string }) {
  return (
    <ActionForm action={addDeveloperNoteAction} resetOnSuccess className="space-y-2">
      {() => (
        <>
          <input type="hidden" name="developerId" value={developerId} />
          <Select name="kind" defaultValue="NOTE" aria-label="Note type">
            <option value="NOTE">Note</option><option value="MEETING">Meeting</option><option value="COMMITMENT">Commitment</option><option value="CONTACT">Contact</option>
          </Select>
          <Textarea name="body" rows={3} placeholder="Add a note. Notes are permanent and cannot be edited." aria-label="Note" />
          <div className="flex justify-end"><SubmitButton variant="secondary">Add note</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}
