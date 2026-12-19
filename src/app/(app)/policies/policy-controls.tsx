"use client";
import { Download, FileText, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmAction } from "@/components/confirm-action";
import { Field, Input, Textarea } from "@/components/ui/form";
import { archiveDocumentAction } from "../document-actions";
import {
  archivePolicyAction, attachPolicyFileAction, discardDraftAction, publishAction, reviewAction, saveDraftAction, startVersionAction, withdrawAction,
} from "./actions";

export function StartVersionButton({ id, hasPublished }: { id: string; hasPublished: boolean }) {
  return (
    <ConfirmAction action={startVersionAction} fields={{ id }} label="Write a new version" variant="primary" title="Start a new version?" confirmLabel="Start draft"
      message={hasPublished ? "A draft is created from the wording in force. The version in force stays in force until the draft is published." : "A draft is created from the latest wording."} />
  );
}

export function PublishButton({ id, versionId, version, today, defaultReview, needsNote }: { id: string; versionId: string; version: number; today: string; defaultReview: string; needsNote: boolean }) {
  return (
    <ConfirmAction action={publishAction} fields={{ id, versionId }} label={`Publish v${version}`} variant="accent" title={`Publish version ${version}?`} confirmLabel="Publish"
      message={<>Its wording and attachments are fixed once published{version > 1 ? ", and the version in force now is superseded" : ""}. Everyone can then read it.{needsNote ? <b className="mt-2 block text-red-700">Add a change note to the draft first.</b> : null}</>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="In force from" name="effectiveFrom" required><Input id="effectiveFrom" name="effectiveFrom" type="date" defaultValue={today} /></Field>
        <Field label="Next review" name="reviewDue" hint={defaultReview ? "From the policy's review interval." : "Optional."}><Input id="reviewDue" name="reviewDue" type="date" defaultValue={defaultReview} /></Field>
      </div>
    </ConfirmAction>
  );
}

export function DiscardDraftButton({ id, versionId, version }: { id: string; versionId: string; version: number }) {
  return (
    <ConfirmAction action={discardDraftAction} fields={{ id, versionId }} label="Discard draft" danger title={`Discard draft v${version}?`} confirmLabel="Discard"
      message="The draft is kept in the history as discarded and can't be published.">
      <Field label="Reason" name="reason" required><Textarea id="reason" name="reason" rows={2} /></Field>
    </ConfirmAction>
  );
}

export function WithdrawButton({ id }: { id: string }) {
  return (
    <ConfirmAction action={withdrawAction} fields={{ id }} label="Withdraw" danger title="Withdraw this policy?" confirmLabel="Withdraw"
      message="It stops being in force with no replacement. The wording stays readable in the history.">
      <Field label="Reason" name="reason" required><Textarea id="reason" name="reason" rows={2} /></Field>
    </ConfirmAction>
  );
}

export function ReviewButton({ id, suggested }: { id: string; suggested: string }) {
  return (
    <ConfirmAction action={reviewAction} fields={{ id }} label="Record review" title="Record a review with no change?" confirmLabel="Record review"
      message="Use this when the policy was reviewed and still applies as written. To change the wording, write a new version instead.">
      <div className="space-y-3">
        <Field label="Next review" name="reviewDue" required><Input id="reviewDue-next" name="reviewDue" type="date" defaultValue={suggested} /></Field>
        <Field label="Note" name="note"><Input id="review-note" name="note" maxLength={1000} /></Field>
      </div>
    </ConfirmAction>
  );
}

export function ArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  return (
    <ConfirmAction action={archivePolicyAction} fields={{ id, archived: archived ? "0" : "1" }} label={archived ? "Restore" : "Archive"} variant="ghost"
      title={archived ? "Restore this policy?" : "Archive this policy?"} confirmLabel={archived ? "Restore" : "Archive"}
      message={archived ? "It returns to the policy list." : "It leaves the policy list. Its history is kept."} />
  );
}

type Doc = { id: string; fileName: string; sizeBytes: number; uploaded: string };

export function DraftEditor({ id, versionId, body, changeNote, needsNote, docs, path }: { id: string; versionId: string; body: string; changeNote: string; needsNote: boolean; docs: Doc[]; path: string }) {
  return (
    <div className="space-y-5">
      <ActionForm action={saveDraftAction} className="space-y-3">
        {(s) => (
          <>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="versionId" value={versionId} />
            <Field label="What changed" name="changeNote" error={s.fieldErrors?.changeNote} hint={needsNote ? "Required before publishing: a short summary for readers." : "Optional for the first version."}>
              <Input id="changeNote" name="changeNote" defaultValue={changeNote} maxLength={1000} />
            </Field>
            <Field label="Policy text" name="body" required error={s.fieldErrors?.body} hint="Plain text. Blank lines separate paragraphs.">
              <Textarea id="body" name="body" rows={24} defaultValue={body} className="font-mono text-[13px]" />
            </Field>
            <div className="flex justify-end"><SubmitButton>Save draft</SubmitButton></div>
          </>
        )}
      </ActionForm>
      <div className="rounded-lg border border-slate-200 bg-white">
        <p className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-navy-900">Attachments</p>
        {docs.length === 0 ? <p className="px-4 py-3 text-sm text-slate-500">None. Attach a signed copy or a form if the policy refers to one.</p> : (
          <ul className="divide-y divide-slate-100">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-2">
                <FileText className="h-4 w-4 text-navy-400" />
                <span className="min-w-0 flex-1 truncate text-sm">{d.fileName} <span className="text-xs text-slate-500">· {(d.sizeBytes / 1024).toFixed(0)} KB · {d.uploaded}</span></span>
                <a href={`/api/files/${d.id}`} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" aria-label={`Download ${d.fileName}`}><Download className="h-4 w-4" /></a>
                <ConfirmAction action={archiveDocumentAction} fields={{ id: d.id, path }} variant="ghost" danger label={<Trash2 className="h-4 w-4" />} title="Remove this attachment?" message={`"${d.fileName}" is removed from the draft.`} confirmLabel="Remove" />
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-slate-100 px-4 py-3">
          <ActionForm action={attachPolicyFileAction} resetOnSuccess className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {() => (
              <>
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="versionId" value={versionId} />
                <input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx" aria-label="File"
                  className="flex-1 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-navy-700 hover:file:bg-navy-100" />
                <SubmitButton variant="secondary">Attach</SubmitButton>
              </>
            )}
          </ActionForm>
          <p className="mt-1 text-xs text-slate-400">PDF, images, DOCX or XLSX up to 15 MB.</p>
        </div>
      </div>
    </div>
  );
}
