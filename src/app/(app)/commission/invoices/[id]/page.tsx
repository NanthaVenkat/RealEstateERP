import Link from "next/link";
import { notFound } from "next/navigation";
import { Paperclip } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getInvoice } from "@/lib/services/receivables";
import { INVOICE_STATUS_LABEL, PAYMENT_MODE_LABEL, BOOKING_STATUS_LABEL } from "@/lib/finance-vocab";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Field, Textarea } from "@/components/ui/form";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { ConfirmAction } from "@/components/confirm-action";
import { DocumentsPanel } from "@/components/documents-panel";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/format";
import { cancelInvoiceAction, reverseReceiptAction } from "../../invoice-actions";
import { InvoiceMetaForm, ReceiptForm } from "./forms";

export const metadata = { title: "Commission invoice" };
const ymd = (d: Date) => d.toISOString().slice(0, 10);

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("commission");
  const { id } = await params;
  const inv = await getInvoice(id).catch(() => null);
  if (!inv) notFound();
  const canEdit = can(user.role, "commission", "edit");
  const live = inv.status !== "CANCELLED";
  const overdue = live && inv.outstanding > 0 && inv.daysOverdue > 0;
  return (
    <>
      <PageHeader title={`Invoice ${inv.invoiceNumber}`} crumbs={[["Commission", "/commission/receivables"], ["Invoices", "/commission/invoices"], [inv.invoiceNumber]]}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge value={inv.status} label={INVOICE_STATUS_LABEL[inv.status]} />{overdue && <Badge tone="red">{inv.daysOverdue} days overdue</Badge>}<span className="text-xs">{inv.code} · {inv.developer.companyName}</span></span>}
        actions={canEdit && live && Number(inv.amountReceived) === 0 && (
          <ConfirmAction action={cancelInvoiceAction} fields={{ id: inv.id }} label="Cancel invoice" danger size="md" title={`Cancel ${inv.invoiceNumber}?`} confirmLabel="Cancel invoice"
            message="The invoice stays on record as cancelled and its commission becomes available to invoice again. Issue a credit note to the developer outside the ERP if the invoice was already sent.">
            <Field label="Reason" name="reason" required><Textarea id="reason" name="reason" required minLength={5} maxLength={1000} /></Field>
          </ConfirmAction>
        )} />
      {!live && <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">Cancelled {fmtDateTime(inv.cancelledAt)}{inv.cancelledBy ? ` by ${inv.cancelledBy.name}` : ""}: {inv.cancelReason}</div>}
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["Commission", fmtMoney(inv.amount)], ["Tax", fmtMoney(inv.taxAmount)], ["Received", fmtMoney(inv.amountReceived)], ["Outstanding", fmtMoney(inv.outstanding)]].map(([l, v]) => (
          <div key={l} className="rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-card"><p className="text-xs text-slate-500">{l}</p><p className="mt-1 text-xl font-semibold tabular-nums text-navy-950">{v}</p></div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {live && inv.outstanding > 0 && can(user.role, "commission", "create") && (
            <Card title="Record receipt"><ReceiptForm invoiceId={inv.id} outstanding={inv.outstanding} minDate={ymd(inv.invoiceDate)} /></Card>
          )}
          <Card title={`Receipts (${inv.receipts.length})`} bodyClass="p-0">
            {inv.receipts.length === 0 ? <p className="p-5 text-sm text-slate-500">Nothing received yet.</p> : (
              <Table>
                <THead><tr><Th>Receipt</Th><Th>Received</Th><Th>Mode / reference</Th><Th className="text-right">Amount</Th><Th /></tr></THead>
                <TBody>
                  {inv.receipts.map((r) => (
                    <Tr key={r.id} className={r.reversedAt ? "bg-slate-50" : ""}>
                      <Td className="font-mono text-xs">{r.code}<p className="font-sans text-slate-500">{r.createdBy?.name}</p></Td>
                      <Td className="whitespace-nowrap text-xs">{fmtDate(r.receivedDate, true)}</Td>
                      <Td className="text-xs">{PAYMENT_MODE_LABEL[r.mode]}<p className="text-slate-500">{r.reference ?? "—"}{r.notes ? ` · ${r.notes}` : ""}</p>
                        {r.documents.map((d) => <a key={d.id} href={`/api/files/${d.id}`} className="mt-0.5 inline-flex items-center gap-1 text-navy-700 hover:underline"><Paperclip className="h-3 w-3" />{d.fileName}</a>)}
                        {r.reversedAt && <p className="mt-1 text-red-700">Reversed {fmtDateTime(r.reversedAt)}{r.reversedBy ? ` by ${r.reversedBy.name}` : ""}: {r.reverseReason}</p>}
                      </Td>
                      <Td className={`text-right tabular-nums ${r.reversedAt ? "text-slate-400 line-through" : ""}`}>{fmtMoney(r.amount)}</Td>
                      <Td className="text-right">
                        {!r.reversedAt && can(user.role, "commission", "approve") && (
                          <ConfirmAction action={reverseReceiptAction} fields={{ id: r.id, invoiceId: inv.id }} label="Reverse" title={`Reverse ${r.code}?`} confirmLabel="Reverse receipt" danger
                            message={<>Use this when a receipt was recorded in error or the payment bounced. The receipt stays on record, marked reversed, and {fmtMoney(r.amount)} is added back to the outstanding.</>}>
                            <Field label="Reason" name="reason" required><Textarea id="reason" name="reason" required minLength={5} maxLength={1000} /></Field>
                          </ConfirmAction>
                        )}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
          <Card title="Bookings billed" bodyClass="p-0">
            <Table>
              <THead><tr><Th>Booking</Th><Th>Customer / unit</Th><Th>Rule</Th><Th className="text-right">Sale value</Th><Th className="text-right">Billed</Th></tr></THead>
              <TBody>
                {inv.lines.map((l) => (
                  <Tr key={l.id}>
                    <Td><Link href={`/bookings/${l.booking.id}`} className="font-mono text-xs font-medium text-navy-700 hover:underline">{l.booking.code}</Link><p className="text-xs text-slate-500">{BOOKING_STATUS_LABEL[l.booking.status]}</p></Td>
                    <Td className="text-xs">{l.booking.lead.customer.name}<p className="text-slate-500">Unit {l.booking.unit.unitNumber}</p></Td>
                    <Td className="text-xs">{l.booking.commissionRule ? `${l.booking.commissionRule.code} v${l.booking.commissionRule.version}` : "—"}</Td>
                    <Td className="text-right tabular-nums">{fmtMoney(l.booking.saleValue)}</Td>
                    <Td className="text-right tabular-nums">{fmtMoney(l.amount)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Invoice">
            <DescList items={[
              ["Invoice number", inv.invoiceNumber],
              ["Invoice date", fmtDate(inv.invoiceDate, true)],
              ["Due date", fmtDate(inv.dueDate, true)],
              ["Developer", <Link key="d" href={`/developers/${inv.developer.id}`} className="text-navy-700 hover:underline">{inv.developer.companyName}</Link>],
              ["Developer GSTIN", inv.developer.gstNumber],
              ["Project", <Link key="p" href={`/projects/${inv.project.id}`} className="text-navy-700 hover:underline">{inv.project.name}</Link>],
              ["Total", fmtMoney(inv.totalAmount)],
              ["Notes", inv.notes],
              ["Raised", `${fmtDateTime(inv.createdAt)}${inv.createdBy ? ` by ${inv.createdBy.name}` : ""}`],
            ]} />
          </Card>
          {canEdit && live && <Card title="Due date & notes"><InvoiceMetaForm id={inv.id} dueDate={ymd(inv.dueDate)} notes={inv.notes ?? ""} minDate={ymd(inv.invoiceDate)} /></Card>}
          <DocumentsPanel ownerType="invoice" ownerId={inv.id} path={`/commission/invoices/${inv.id}`} title="Invoice documents"
            docs={inv.documents.map((d) => ({ id: d.id, kind: d.kind, fileName: d.fileName, sizeBytes: d.sizeBytes, uploadedAt: fmtDateTime(d.uploadedAt), uploadedBy: d.uploadedBy?.name ?? null }))}
            kinds={["INVOICE", "PAYMENT_PROOF", "OTHER"]} canEdit={canEdit} />
        </div>
      </div>
    </>
  );
}
