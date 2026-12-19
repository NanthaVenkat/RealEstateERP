"use client";
import { useEffect, useState, useTransition } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { fmtMoney } from "@/lib/format";
import { TRIGGER_EVENT } from "@/lib/finance-vocab";
import type { ActionState } from "@/lib/errors";
import { createBookingAction, previewCommissionAction, updateBookingAction } from "./actions";

type Preview = Awaited<ReturnType<typeof previewCommissionAction>>;
export type UnitGroup = { projectId: string; projectName: string; developer: string; units: { id: string; label: string; price: number | null }[] };

function CommissionPreview({ unitId, date, sale }: { unitId: string; date: string; sale: string }) {
  const [p, setP] = useState<Preview | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    const t = setTimeout(() => start(async () => setP(await previewCommissionAction(unitId, date, sale))), 300);
    return () => clearTimeout(t);
  }, [unitId, date, sale]);
  if (!p || p.state === "incomplete") return <p className="text-xs text-slate-500">Choose the unit, booking date and sale value to see the commission rule that applies.</p>;
  if (p.state === "none")
    return <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">No commission rule covers this unit on that date. The booking can be recorded, but it cannot be confirmed until the project has a rule.</p>;
  return (
    <div className={`rounded-md border border-navy-100 bg-navy-50/50 px-3 py-2 text-sm ${pending ? "opacity-60" : ""}`} aria-live="polite">
      <p className="font-medium text-navy-900">Expected commission: {p.expected != null ? fmtMoney(p.expected) : "—"}</p>
      <p className="mt-0.5 text-xs text-slate-600">
        Rule {p.ruleCode} v{p.version}: {p.type === "PERCENTAGE" ? `${p.rate}% of sale value` : `${fmtMoney(p.fixed)} fixed`} · due on {TRIGGER_EVENT[p.trigger]}
        {p.dueDays != null && ` · payable ${p.dueDays} days after invoice`}
      </p>
    </div>
  );
}

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

export function NewBookingForm({ leads, groups, defaultLead, defaultProject }: {
  leads: { id: string; label: string; projectId: string | null }[]; groups: UnitGroup[]; defaultLead?: string; defaultProject?: string;
}) {
  const initialLead = leads.find((l) => l.id === defaultLead);
  const [project, setProject] = useState(defaultProject ?? (initialLead?.projectId && groups.some((g) => g.projectId === initialLead.projectId) ? initialLead.projectId : ""));
  const [unitId, setUnitId] = useState("");
  const [date, setDate] = useState(today());
  const [sale, setSale] = useState("");
  const group = groups.find((g) => g.projectId === project);
  return (
    <ActionForm action={createBookingAction} className="space-y-4">
      {(s: ActionState) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            <FormSection title="Customer & unit" description="The unit is held for this customer as soon as the booking is recorded. Only available or on-hold units can be booked.">
              <Field label="Customer enquiry" name="leadId" required error={e.leadId} className="md:col-span-2 lg:col-span-3">
                <Select id="leadId" name="leadId" defaultValue={defaultLead ?? ""}
                  onChange={(ev) => { const l = leads.find((x) => x.id === ev.target.value); if (l?.projectId && !project && groups.some((g) => g.projectId === l.projectId)) setProject(l.projectId); }}>
                  <option value="">— Select the enquiry —</option>
                  {leads.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </Select>
              </Field>
              <Field label="Project" name="projectPick" required>
                <Select id="projectPick" value={project} onChange={(ev) => { setProject(ev.target.value); setUnitId(""); }}>
                  <option value="">— Select project —</option>
                  {groups.map((g) => <option key={g.projectId} value={g.projectId}>{g.projectName} · {g.developer} ({g.units.length} open)</option>)}
                </Select>
              </Field>
              <Field label="Unit / plot" name="unitId" required error={e.unitId}>
                <Select id="unitId" name="unitId" value={unitId} disabled={!group}
                  onChange={(ev) => { setUnitId(ev.target.value); const u = group?.units.find((x) => x.id === ev.target.value); if (u?.price && !sale) setSale(String(u.price)); }}>
                  <option value="">{group ? "— Select unit —" : "Choose a project first"}</option>
                  {group?.units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
                </Select>
              </Field>
            </FormSection>
            <FormSection title="Sale" description="Commission is calculated on the sale value using the project's rule in force on the booking date.">
              <Field label="Booking date" name="bookingDate" required error={e.bookingDate}>
                <Input id="bookingDate" name="bookingDate" type="date" max={today()} value={date} onChange={(ev) => setDate(ev.target.value)} />
              </Field>
              <Field label="Sale value (₹)" name="saleValue" required error={e.saleValue} hint="Agreement value of the unit, in INR.">
                <Input id="saleValue" name="saleValue" inputMode="decimal" value={sale} onChange={(ev) => setSale(ev.target.value)} />
              </Field>
              <div className="md:col-span-2 lg:col-span-1"><CommissionPreview unitId={unitId} date={date} sale={sale} /></div>
              <Field label="Booking amount paid (₹)" name="bookingAmount" error={e.bookingAmount}><Input id="bookingAmount" name="bookingAmount" inputMode="decimal" /></Field>
              <Field label="Payment date" name="paymentDate" error={e.paymentDate}><Input id="paymentDate" name="paymentDate" type="date" max={today()} /></Field>
            </FormSection>
            <FormSection title="Developer confirmation" description="A booking can be confirmed only with the developer's reference or the booking confirmation document.">
              <Field label="Developer booking reference" name="developerRef" error={e.developerRef} hint="Booking form / allotment number from the developer.">
                <Input id="developerRef" name="developerRef" maxLength={120} />
              </Field>
              <Field label="Booking confirmation document" name="proof" hint="PDF or image, up to 15 MB.">
                <Input id="proof" name="proof" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="py-1.5" />
              </Field>
              <Field label="Sale agreement date" name="agreementDate" error={e.agreementDate}><Input id="agreementDate" name="agreementDate" type="date" max={today()} /></Field>
              <Field label="Notes" name="notes" error={e.notes} className="md:col-span-2 lg:col-span-3"><Textarea id="notes" name="notes" maxLength={2000} /></Field>
            </FormSection>
            <div className="flex justify-end gap-2">
              <LinkButton href="/bookings" variant="secondary">Cancel</LinkButton>
              <SubmitButton variant="accent">Record booking</SubmitButton>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}

/** Edit form on the booking page. Initiated bookings can change date and value; confirmed ones only payment and agreement details. */
export function EditBookingForm({ b, unitId, locked }: {
  b: { id: string; bookingDate: string; saleValue: string; bookingAmount: string; paymentDate: string; developerRef: string; agreementDate: string; notes: string };
  unitId: string; locked: boolean;
}) {
  const [date, setDate] = useState(b.bookingDate);
  const [sale, setSale] = useState(b.saleValue);
  return (
    <ActionForm action={updateBookingAction} className="space-y-3">
      {(s: ActionState) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            <input type="hidden" name="id" value={b.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              {!locked && (
                <>
                  <Field label="Booking date" name="bookingDate" required error={e.bookingDate}><Input id="bookingDate" name="bookingDate" type="date" max={today()} value={date} onChange={(ev) => setDate(ev.target.value)} /></Field>
                  <Field label="Sale value (₹)" name="saleValue" required error={e.saleValue}><Input id="saleValue" name="saleValue" inputMode="decimal" value={sale} onChange={(ev) => setSale(ev.target.value)} /></Field>
                  <div className="sm:col-span-2"><CommissionPreview unitId={unitId} date={date} sale={sale} /></div>
                </>
              )}
              <Field label="Booking amount paid (₹)" name="bookingAmount" error={e.bookingAmount}><Input id="bookingAmount" name="bookingAmount" inputMode="decimal" defaultValue={b.bookingAmount} /></Field>
              <Field label="Payment date" name="paymentDate" error={e.paymentDate}><Input id="paymentDate" name="paymentDate" type="date" max={today()} defaultValue={b.paymentDate} /></Field>
              <Field label="Developer booking reference" name="developerRef" error={e.developerRef}><Input id="developerRef" name="developerRef" maxLength={120} defaultValue={b.developerRef} /></Field>
              <Field label="Sale agreement date" name="agreementDate" error={e.agreementDate}><Input id="agreementDate" name="agreementDate" type="date" max={today()} defaultValue={b.agreementDate} /></Field>
              <Field label="Notes" name="notes" error={e.notes} className="sm:col-span-2"><Textarea id="notes" name="notes" maxLength={2000} defaultValue={b.notes} /></Field>
            </div>
            <div className="flex justify-end"><SubmitButton size="sm">Save details</SubmitButton></div>
          </>
        );
      }}
    </ActionForm>
  );
}
