"use client";
import { Download, FileText, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "./action-form";
import { ConfirmAction } from "./confirm-action";
import { Select } from "./ui/form";
import { Card } from "./ui/card";
import { Badge } from "./ui/badge";
import { archiveDocumentAction, uploadDocumentAction } from "@/app/(app)/document-actions";

type Doc = { id: string; kind: string; fileName: string; sizeBytes: number; uploadedAt: string; uploadedBy: string | null };
const LABEL: Record<string, string> = {
  AGREEMENT: "Agreement", BROCHURE: "Brochure", IMAGE: "Image", FLOOR_PLAN: "Floor plan", LAYOUT_PLAN: "Layout plan",
  PRICE_LIST: "Price list", APPROVAL: "Approval", VISIT_EVIDENCE: "Visit evidence", BOOKING_PROOF: "Booking confirmation", INVOICE: "Invoice copy", PAYMENT_PROOF: "Payment proof", EXPENSE_BILL: "Bill / receipt", OTHER: "Other",
};

export function DocumentsPanel({ ownerType, ownerId, path, docs, kinds, canEdit, title = "Documents" }: {
  ownerType: "developer" | "project" | "commission" | "siteVisit" | "booking" | "invoice" | "receipt" | "expense"; ownerId: string; path: string; docs: Doc[]; kinds: string[]; canEdit: boolean; title?: string;
}) {
  return (
    <Card title={title} bodyClass="p-0">
      {docs.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">No documents uploaded yet.</p> : (
        <ul className="divide-y divide-slate-100">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-5 py-3">
              <FileText className="h-5 w-5 shrink-0 text-navy-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-navy-900">{d.fileName}</p>
                <p className="text-xs text-slate-500">{(d.sizeBytes / 1024).toFixed(0)} KB · {d.uploadedAt}{d.uploadedBy ? ` · ${d.uploadedBy}` : ""}</p>
              </div>
              <Badge tone="blue">{LABEL[d.kind] ?? d.kind}</Badge>
              <a href={`/api/files/${d.id}`} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy-800" title="Download" aria-label={`Download ${d.fileName}`}><Download className="h-4 w-4" /></a>
              {canEdit && (
                <ConfirmAction action={archiveDocumentAction} fields={{ id: d.id, path }} variant="ghost" danger label={<Trash2 className="h-4 w-4" />}
                  title="Remove this document?" message={`"${d.fileName}" will be archived and hidden from this record. The file is retained for audit.`} confirmLabel="Remove" />
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="border-t border-slate-100 px-5 py-4">
          <ActionForm action={uploadDocumentAction} resetOnSuccess className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {() => (
              <>
                <input type="hidden" name="ownerType" value={ownerType} />
                <input type="hidden" name="ownerId" value={ownerId} />
                <input type="hidden" name="path" value={path} />
                <Select name="kind" defaultValue={kinds[0]} className="sm:w-40" aria-label="Document type">
                  {kinds.map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}
                </Select>
                <input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx" aria-label="File"
                  className="flex-1 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-navy-700 hover:file:bg-navy-100" />
                <SubmitButton variant="secondary">Upload</SubmitButton>
              </>
            )}
          </ActionForm>
          <p className="mt-1 text-xs text-slate-400">PDF, images, DOCX or XLSX up to 15 MB.</p>
        </div>
      )}
    </Card>
  );
}
