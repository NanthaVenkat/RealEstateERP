import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getBooking } from "@/lib/services/bookings";
import { commissionValue } from "@/lib/services/commission-format";
import { BOOKING_STATUS_LABEL, INVOICE_STATUS_LABEL, TRIGGER_EVENT } from "@/lib/finance-vocab";
import { STATUS_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Field, Input, Textarea } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { ConfirmAction } from "@/components/confirm-action";
import { DocumentsPanel } from "@/components/documents-panel";
import { fmtDate, fmtDateTime, fmtMoney, humanize, istToday } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { Timeline } from "../../leads/timeline";
import { EditBookingForm } from "../booking-form";
import { cancelBookingAction, confirmBookingAction, registerBookingAction, triggerAction } from "../actions";

export const metadata = { title: "Booking" };
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("bookings");
  const { id } = await params;
  const b = await getBooking(id).catch(() => null);
  if (!b) notFound();
  const canEdit = can(user.role, "bookings", "edit");
  const canApprove = can(user.role, "bookings", "approve");
  const sale = b.status === "CONFIRMED" || b.status === "REGISTERED";
  const today = ymd(istToday());
  const liveInvoices = b.invoiceLines.filter((l) => l.invoice.status !== "CANCELLED");
  const rule = b.commissionRule;
  const needsTrigger = sale && !b.triggerDate;
  return (
    <>
      <PageHeader
        title={`${b.code} · ${b.project.name} ${b.unit.unitNumber}`}
        crumbs={[["Bookings & Sales", "/bookings"], [b.code]]}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge value={b.status} label={BOOKING_STATUS_LABEL[b.status]} /><span className="text-xs">Booked {fmtDate(b.bookingDate, true)} · {fmtMoney(b.saleValue)}</span></span>}
        actions={canEdit && b.status !== "CANCELLED" && (
          <>
            {b.status === "INITIATED" && canApprove && (
              <ConfirmAction action={confirmBookingAction} fields={{ id: b.id }} label="Confirm booking" variant="accent" size="md" title={`Confirm ${b.code}?`} confirmLabel="Confirm booking"
                message={<>The developer has confirmed this booking. Unit {b.unit.unitNumber} becomes <b>Booked</b>, the enquiry is marked <b>Booked</b>, and the expected commission is fixed under the rule in force on {fmtDate(b.bookingDate, true)}.</>} />
            )}
            {b.status === "CONFIRMED" && (
              <ConfirmAction action={registerBookingAction} fields={{ id: b.id }} label="Mark registered" size="md" title={`Mark ${b.code} registered`} confirmLabel="Mark registered"
                message={<>Record the sale deed registration. Unit {b.unit.unitNumber} becomes <b>Sold</b>.</>}>
                <Field label="Registration date" name="registrationDate" required><Input id="registrationDate" name="registrationDate" type="date" max={today} min={ymd(b.bookingDate)} defaultValue={today} required /></Field>
              </ConfirmAction>
            )}
            {b.status !== "REGISTERED" && liveInvoices.length === 0 && (
              <ConfirmAction action={cancelBookingAction} fields={{ id: b.id }} label="Cancel booking" danger size="md" title={`Cancel ${b.code}?`} confirmLabel="Cancel booking"
                message={<>The booking stays in history but no longer counts as a sale. Unit {b.unit.unitNumber} is released to <b>Available</b>{b.lead.status === "BOOKED" ? <> and the enquiry goes back to <b>Negotiation</b></> : null}.</>}>
                <Field label="Reason" name="reason" required><Textarea id="reason" name="reason" required minLength={5} maxLength={1000} /></Field>
              </ConfirmAction>
            )}
          </>
        )}
      />
      {b.status === "INITIATED" && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Awaiting developer confirmation. {!b.developerRef && b.documents.every((d) => d.kind !== "BOOKING_PROOF") ? "Add the developer's booking reference or upload the confirmation document, then confirm." : "Confirm once the developer has accepted the booking."}
          {!rule && " No commission rule covers this unit on the booking date yet: add one under Commission before confirming."}
        </div>
      )}
      {b.status === "CANCELLED" && (
        <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
          Cancelled {fmtDateTime(b.cancelledAt)}{b.cancelledBy ? ` by ${b.cancelledBy.name}` : ""}: {b.cancelReason}
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Commission">
            {!rule ? <p className="text-sm text-amber-800">No commission rule applies yet.</p> : (
              <>
                <div className="grid gap-3 sm:grid-cols-4">
                  {[["Expected", fmtMoney(b.expectedCommission)], ["Invoiced", fmtMoney(b.invoiced)], ["Left to invoice", fmtMoney(b.toInvoice)], ["Due from", b.triggerDate ? fmtDate(b.triggerDate, true) : "Not yet due"]].map(([l, v]) => (
                    <div key={l} className="rounded-md border border-slate-200 px-3 py-2"><p className="text-xs text-slate-500">{l}</p><p className="mt-0.5 font-semibold tabular-nums text-navy-900">{v}</p></div>
                  ))}
                </div>
                <p className="mt-3 text-xs text-slate-600">
                  <Link href={`/commission/${rule.id}`} className="font-medium text-navy-700 hover:underline">{rule.code} v{rule.version}</Link>: {commissionValue(rule)} · due on {TRIGGER_EVENT[rule.trigger]}
                  {b.triggerNote && <> · {b.triggerNote}</>}
                  {b.status === "INITIATED" && " · provisional until confirmed"}
                </p>
                {needsTrigger && (
                  <p className="mt-2 text-xs text-amber-800">
                    Commission is earned on {TRIGGER_EVENT[rule.trigger]}.{" "}
                    {rule.trigger === "REGISTRATION" ? "It becomes due when the booking is marked registered." : rule.trigger === "AGREEMENT" ? "It becomes due when the sale agreement date is recorded below." : "Record the date the milestone was reached."}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {canEdit && sale && (needsTrigger ? !["REGISTRATION", "AGREEMENT"].includes(rule.trigger) : liveInvoices.length === 0) && (
                    <ConfirmAction action={triggerAction} fields={{ id: b.id }} label={b.triggerDate ? "Correct due date" : "Record milestone reached"} title="Commission due date" confirmLabel="Save"
                      message={rule.triggerNotes ? <>Rule terms: {rule.triggerNotes}</> : "The date the agreed commission trigger happened."}>
                      <Field label="Date reached" name="triggerDate" required><Input id="triggerDate" name="triggerDate" type="date" max={today} min={ymd(b.bookingDate)} defaultValue={ymd(b.triggerDate) || today} required /></Field>
                      <Field label="Note" name="triggerNote"><Input id="triggerNote" name="triggerNote" maxLength={500} defaultValue={b.triggerNote ?? ""} placeholder="e.g. 20% payment received by developer" /></Field>
                    </ConfirmAction>
                  )}
                  {sale && b.toInvoice > 0 && b.triggerDate && can(user.role, "commission", "create") && (
                    <LinkButton href={`/commission/invoices/new?project=${b.projectId}&booking=${b.id}`} size="sm" variant="secondary">Raise invoice</LinkButton>
                  )}
                </div>
              </>
            )}
            {b.invoiceLines.length > 0 && (
              <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100 text-sm">
                {b.invoiceLines.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-2 py-2">
                    <Link href={`/commission/invoices/${l.invoice.id}`} className="font-mono text-xs font-medium text-navy-700 hover:underline">{l.invoice.invoiceNumber}</Link>
                    <span className="text-xs text-slate-500">{fmtDate(l.invoice.invoiceDate, true)}</span>
                    <StatusBadge value={l.invoice.status} label={INVOICE_STATUS_LABEL[l.invoice.status]} />
                    <span className="ml-auto tabular-nums">{fmtMoney(l.amount)} <span className="text-xs text-slate-500">on this booking</span></span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {canEdit && b.status !== "CANCELLED" && (
            <Card title={b.status === "INITIATED" ? "Edit booking" : "Payment & agreement details"}>
              {b.status !== "INITIATED" && <p className="mb-3 text-xs text-slate-500">Sale value, unit and booking date are fixed after confirmation because the commission was calculated on them. To change them, cancel and re-book.</p>}
              <EditBookingForm unitId={b.unitId} locked={b.status !== "INITIATED"}
                b={{ id: b.id, bookingDate: ymd(b.bookingDate), saleValue: String(b.saleValue), bookingAmount: b.bookingAmount ? String(b.bookingAmount) : "", paymentDate: ymd(b.paymentDate), developerRef: b.developerRef ?? "", agreementDate: ymd(b.agreementDate), notes: b.notes ?? "" }} />
            </Card>
          )}
          <Card title="Booking history"><Timeline items={b.activities.map((a) => ({ ...a, project: null }))} /></Card>
        </div>
        <div className="space-y-4">
          <Card title="Customer">
            <p className="text-sm font-medium text-navy-900"><Link href={`/leads/${b.lead.id}`} className="hover:underline">{b.lead.customer.name}</Link> <span className="font-mono text-xs text-slate-500">{b.lead.code}</span></p>
            <p className="mt-1 flex flex-wrap items-center gap-2"><StatusBadge value={b.lead.status} label={STATUS_LABEL[b.lead.status]} /><span className="text-xs text-slate-500">{fmtMobile(b.lead.customer.mobile)} · {b.lead.assignee?.name ?? "Unassigned"}</span></p>
          </Card>
          <Card title="Sale">
            <DescList items={[
              ["Project", <Link key="p" href={`/projects/${b.project.id}`} className="text-navy-700 hover:underline">{b.project.name}</Link>],
              ["Developer", <Link key="d" href={`/developers/${b.project.developer.id}`} className="text-navy-700 hover:underline">{b.project.developer.companyName}</Link>],
              ["Unit", <Link key="u" href={`/inventory/${b.unit.id}`} className="text-navy-700 hover:underline">{b.unit.unitNumber} · {humanize(b.unit.propertyType)} ({humanize(b.unit.status)})</Link>],
              ["Booking date", fmtDate(b.bookingDate, true)],
              ["Sale value", `${fmtMoney(b.saleValue)} ${b.currency !== "INR" ? b.currency : ""}`],
              ["Booking amount", b.bookingAmount != null ? `${fmtMoney(b.bookingAmount)}${b.paymentDate ? ` on ${fmtDate(b.paymentDate, true)}` : ""}` : null],
              ["Developer reference", b.developerRef],
              ["Agreement date", b.agreementDate ? fmtDate(b.agreementDate, true) : null],
              ["Registration date", b.registrationDate ? fmtDate(b.registrationDate, true) : null],
              ["Confirmed", b.confirmedAt ? `${fmtDateTime(b.confirmedAt)}${b.confirmedBy ? ` by ${b.confirmedBy.name}` : ""}` : null],
              ["Notes", b.notes],
              ["Recorded", `${fmtDateTime(b.createdAt)}${b.createdBy ? ` by ${b.createdBy.name}` : ""}`],
            ]} />
          </Card>
          <DocumentsPanel ownerType="booking" ownerId={b.id} path={`/bookings/${b.id}`} title="Booking documents"
            docs={b.documents.map((d) => ({ id: d.id, kind: d.kind, fileName: d.fileName, sizeBytes: d.sizeBytes, uploadedAt: fmtDateTime(d.uploadedAt), uploadedBy: d.uploadedBy?.name ?? null }))}
            kinds={["BOOKING_PROOF", "AGREEMENT", "PAYMENT_PROOF", "OTHER"]} canEdit={canEdit && b.status !== "CANCELLED"} />
        </div>
      </div>
    </>
  );
}
