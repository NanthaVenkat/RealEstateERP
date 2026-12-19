"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { fmtDate, fmtMoney } from "@/lib/format";
import { TRIGGER_EVENT } from "@/lib/finance-vocab";
import type { ActionState } from "@/lib/errors";
import { createInvoiceAction } from "../invoice-actions";

export type Invoiceable = {
  id: string; code: string; unit: string; customer: string; bookingDate: string; saleValue: number; expected: number; invoiced: number; remaining: number;
  earned: boolean; triggerDate: string | null; trigger: string | null;
};

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const num = (s: string) => { const n = Number(s.replace(/[,₹\s]/g, "")); return Number.isFinite(n) ? n : 0; };

export function InvoiceForm({ projects, project, bookings, preselect, defaultDueDays }: {
  projects: { id: string; name: string; developer: string }[]; project: string; bookings: Invoiceable[]; preselect?: string; defaultDueDays: number;
}) {
  const router = useRouter();
  const ready = bookings.filter((b) => b.earned && b.remaining > 0);
  const waiting = bookings.filter((b) => !b.earned && b.remaining > 0);
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(ready.map((b) => [b.id, !preselect || preselect === b.id ? String(b.remaining) : ""])));
  const [tax, setTax] = useState("");
  const subtotal = useMemo(() => Math.round(Object.values(amounts).reduce((a, v) => a + num(v), 0) * 100) / 100, [amounts]);
  return (
    <ActionForm action={createInvoiceAction} className="space-y-4">
      {(s: ActionState) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            <FormSection title="Project" description="An invoice bills one project's developer. Commission can be invoiced once its trigger (booking, agreement, registration or milestone) is reached.">
              <Field label="Project" name="projectId" required error={e.projectId} className="md:col-span-2">
                <Select id="projectId" name="projectId" value={project} onChange={(ev) => router.push(`/commission/invoices/new?project=${ev.target.value}`)}>
                  <option value="">— Select project —</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.developer}</option>)}
                </Select>
              </Field>
            </FormSection>
            {project && (
              <section className="rounded-lg border border-slate-200 bg-white shadow-card">
                <div className="border-b border-slate-100 px-5 py-3">
                  <h3 className="text-sm font-semibold text-navy-900">Bookings on this invoice</h3>
                  <p className="text-xs text-slate-500">Enter the commission to bill for each booking (up to what is left to invoice). Leave blank to skip a booking.</p>
                  {e.lines && <p className="mt-1 text-xs text-red-600">{e.lines}</p>}
                </div>
                {ready.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-slate-500">No earned commission is waiting to be invoiced for this project.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-4 py-2">Booking</th><th className="px-4 py-2">Customer / unit</th><th className="px-4 py-2 text-right">Sale value</th><th className="px-4 py-2 text-right">Expected</th><th className="px-4 py-2 text-right">Invoiced</th><th className="px-4 py-2 text-right">Left</th><th className="px-4 py-2 text-right">Bill now (₹)</th></tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {ready.map((b) => (
                          <tr key={b.id}>
                            <td className="px-4 py-2 font-mono text-xs">{b.code}<p className="font-sans text-slate-500">due {fmtDate(b.triggerDate, true)}</p></td>
                            <td className="px-4 py-2 text-xs">{b.customer}<p className="text-slate-500">Unit {b.unit} · booked {fmtDate(b.bookingDate, true)}</p></td>
                            <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(b.saleValue)}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(b.expected)}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(b.invoiced)}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(b.remaining)}</td>
                            <td className="px-4 py-2 text-right">
                              <input type="hidden" name="lineBooking" value={b.id} />
                              <Input name="lineAmount" inputMode="decimal" aria-label={`Commission to bill for ${b.code}`} className="ml-auto w-32 text-right" value={amounts[b.id] ?? ""} onChange={(ev) => setAmounts({ ...amounts, [b.id]: ev.target.value })} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {waiting.length > 0 && (
                  <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                    Not yet due: {waiting.map((b, i) => <span key={b.id}>{i > 0 && "; "}{b.code} ({b.customer}, {fmtMoney(b.remaining)}, due on {b.trigger ? TRIGGER_EVENT[b.trigger as keyof typeof TRIGGER_EVENT] : "its trigger"})</span>)}
                  </div>
                )}
              </section>
            )}
            {project && ready.length > 0 && (
              <FormSection title="Invoice" description="Use the number printed on the invoice sent to the developer. Amounts cannot be changed after the invoice is saved.">
                <Field label="Invoice number" name="invoiceNumber" required error={e.invoiceNumber}><Input id="invoiceNumber" name="invoiceNumber" maxLength={50} placeholder="e.g. BBIT/2026-27/014" /></Field>
                <Field label="Invoice date" name="invoiceDate" required error={e.invoiceDate}><Input id="invoiceDate" name="invoiceDate" type="date" max={today()} defaultValue={today()} /></Field>
                <Field label="Due date" name="dueDate" error={e.dueDate} hint={`Leave blank for ${defaultDueDays} days after the invoice date (the rule's payment terms).`}><Input id="dueDate" name="dueDate" type="date" /></Field>
                <Field label="Tax billed (₹)" name="taxAmount" error={e.taxAmount} hint="GST or other tax on the invoice, if any. Tax treatment is a BBIT Finance decision.">
                  <Input id="taxAmount" name="taxAmount" inputMode="decimal" value={tax} onChange={(ev) => setTax(ev.target.value)} />
                </Field>
                <Field label="Invoice copy" name="copy" hint="PDF or image of the invoice sent."><Input id="copy" name="copy" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="py-1.5" /></Field>
                <Field label="Notes" name="notes" error={e.notes}><Textarea id="notes" name="notes" maxLength={2000} className="min-h-[38px]" /></Field>
                <div className="rounded-md bg-slate-50 px-4 py-3 text-sm md:col-span-2 lg:col-span-3">
                  Commission <span className="font-medium tabular-nums">{fmtMoney(subtotal)}</span> + tax <span className="font-medium tabular-nums">{fmtMoney(num(tax))}</span> = invoice total <span className="font-semibold tabular-nums text-navy-900">{fmtMoney(Math.round((subtotal + num(tax)) * 100) / 100)}</span>
                </div>
              </FormSection>
            )}
            <div className="flex justify-end gap-2">
              <LinkButton href="/commission/invoices" variant="secondary">Cancel</LinkButton>
              {project && ready.length > 0 && <SubmitButton variant="accent">Save invoice</SubmitButton>}
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
