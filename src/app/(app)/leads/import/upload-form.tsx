"use client";
import { Upload } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { previewImportAction } from "../actions";

export function UploadForm() {
  return (
    <ActionForm action={previewImportAction} className="space-y-3">
      {() => (
        <>
          <input type="file" name="file" accept=".xlsx" aria-label="Leads workbook" className="block text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-1.5 file:text-sm file:text-navy-700" />
          <SubmitButton variant="accent"><Upload className="h-4 w-4" />Upload & preview</SubmitButton>
          <p className="text-xs text-slate-500">Nothing is saved to the CRM until you review the preview and confirm.</p>
        </>
      )}
    </ActionForm>
  );
}
