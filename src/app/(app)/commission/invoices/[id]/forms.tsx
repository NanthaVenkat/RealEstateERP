"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { PAYMENT_MODES, PAYMENT_MODE_LABEL } from "@/lib/finance-vocab";
import type { ActionState } from "@/lib/errors";
import { recordReceiptAction, updateInvoiceAction } from "../../invoice-actions";

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

export function ReceiptForm({ invoiceId, outstanding, minDate }: { invoiceId: string; outstanding: number; minDate: string }) {
  const [mode, setMode] = useState("BANK_TRANSFER");
  return (
    <ActionForm action={recordReceiptAction} resetOnSuccess className="space-y-3">
      {(s: ActionState) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            <input type="hidden" name="invoiceId" value={invoiceId} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount received (₹)" name="amount" required error={e.amount} hint={`Up to ${new Intl.NumberFormat("en-IN").format(outstanding)} outstanding.`}><Input id="amount" name="amount" inputMode="decimal" defaultValue={String(outstanding)} /></Field>
              <Field label="Date received" name="receivedDate" required error={e.receivedDate}><Input id="receivedDate" name="receivedDate" type="date" min={minDate} max={today()} defaultValue={today()} /></Field>
              <Field label="Mode" name="mode" required error={e.mode}>
                <Select id="mode" name="mode" value={mode} onChange={(ev) => setMode(ev.target.value)}>{PAYMENT_MODES.map((m) => <option key={m} value={m}>{PAYMENT_MODE_LABEL[m]}</option>)}</Select>
              </Field>
              <Field label={mode === "CHEQUE" ? "Cheque number" : "UTR / transaction reference"} name="reference" required={mode !== "CASH"} error={e.reference}><Input id="reference" name="reference" maxLength={120} /></Field>
              <Field label="Payment proof" name="proof" hint="Bank advice, cheque scan or screenshot."><Input id="proof" name="proof" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="py-1.5" /></Field>
              <Field label="Notes" name="notes" error={e.notes}><Input id="notes" name="notes" maxLength={1000} /></Field>
            </div>
            <div className="flex justify-end"><SubmitButton variant="accent" size="sm">Record receipt</SubmitButton></div>
          </>
        );
      }}
    </ActionForm>
  );
}

export function InvoiceMetaForm({ id, dueDate, notes, minDate }: { id: string; dueDate: string; notes: string; minDate: string }) {
  return (
    <ActionForm action={updateInvoiceAction} className="space-y-3">
      {(s: ActionState) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            <input type="hidden" name="id" value={id} />
            <Field label="Due date" name="dueDate" required error={e.dueDate}><Input id="dueDate" name="dueDate" type="date" min={minDate} defaultValue={dueDate} /></Field>
            <Field label="Notes" name="notes" error={e.notes}><Textarea id="notes" name="notes" maxLength={2000} defaultValue={notes} /></Field>
            <div className="flex justify-end"><SubmitButton size="sm" variant="secondary">Save</SubmitButton></div>
          </>
        );
      }}
    </ActionForm>
  );
}
