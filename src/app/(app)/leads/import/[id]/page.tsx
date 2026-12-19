import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getImportBatch } from "@/lib/services/lead-import";
import { PRIORITY_LABEL, SOURCE_LABEL, STATUS_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { ConfirmAction } from "@/components/confirm-action";
import { fmtDateTime, fmtNum } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { cancelImportAction, commitImportAction } from "../../actions";

export const metadata = { title: "Import preview" };
const FIELD_LABEL: Record<string, string> = {
  name: "Customer name", mobile: "Mobile", altMobile: "Alternate mobile", email: "Email", city: "City", developer: "Developer", project: "Project", received: "Lead received date",
  lastCall: "Last calling date", remarks: "Remarks", nextFollowUp: "Next follow-up", status: "Lead status", potential: "Potential / priority", source: "Source", siteVisited: "Site visited", booked: "Booked", assignee: "Owner",
};

export default async function ImportPreview({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("leads");
  const { id } = await params;
  const p = await getImportBatch(id).catch(() => null);
  if (!p) notFound();
  const { batch: b, summary: s } = p;
  const result = b.result as Record<string, number> | null;
  const canAct = can(user.role, "leads", "create") && b.status === "PREVIEW";

  return (
    <>
      <PageHeader title={`Lead import ${b.code}`} crumbs={[["Leads (CRM)", "/leads"], ["Import", "/leads/import"], [b.code]]}
        description={<span className="flex flex-wrap items-center gap-2 text-xs"><StatusBadge value={b.status} />{b.fileName} · sheet “{b.sheetName}” · uploaded {fmtDateTime(b.createdAt)} by {b.createdBy?.name ?? "—"}</span>}
        actions={canAct && <>
          <ConfirmAction action={cancelImportAction} fields={{ id }} size="md" label="Cancel import" title="Cancel this import?" message="Nothing has been imported yet. The uploaded file stays on record." confirmLabel="Cancel import" danger />
          <ConfirmAction action={commitImportAction} fields={{ id }} size="md" variant="accent" label={`Import ${fmtNum(b.validRows)} leads`} title="Import these leads?"
            message={<>This creates <b>{fmtNum(b.validRows)}</b> leads, about <b>{fmtNum(s.newCustomers)}</b> new customers, links <b>{fmtNum(s.existingCustomers)}</b> existing customers, and skips <b>{fmtNum(b.errorRows)}</b> rows with errors. Leads cannot be deleted afterwards; they can only be marked Invalid.</>} confirmLabel="Import now" />
        </>} />

      {b.status === "COMMITTED" && result && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Imported {fmtDateTime(b.committedAt)}: <b>{fmtNum(result.leads)}</b> leads, {fmtNum(result.newCustomers)} new customers, {fmtNum(result.linkedCustomers)} linked to existing customers, {fmtNum(result.activities)} history entries, {result.followUps ? `${fmtNum(result.followUps)} pending follow-ups, ` : ""}{fmtNum(result.duplicateFlags)} possible duplicates flagged, {fmtNum(result.skippedRows)} rows skipped.
          <span className="ml-2 inline-flex gap-3"><Link href={`/leads?batch=${id}`} className="underline">View imported leads</Link>{result.duplicateFlags > 0 && <Link href="/leads/duplicates" className="underline">Review duplicates</Link>}</span>
        </div>
      )}
      {b.status === "CANCELLED" && <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">This import was cancelled. Nothing was imported.</div>}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[["Rows in sheet", b.totalRows], ["Valid rows", b.validRows], ["Rows with errors", b.errorRows], ["Valid rows with warnings", s.withWarnings], ["New customers", s.newCustomers], ["Existing customers", s.existingCustomers]].map(([k, v]) => (
          <div key={k as string} className="rounded-lg border border-slate-200 bg-white p-3 shadow-card"><p className="text-xs text-slate-500">{k}</p><p className="mt-1 text-lg font-semibold tabular-nums text-navy-950">{fmtNum(v as number)}</p></div>
        ))}
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card title="Column mapping">
          <ul className="space-y-1 text-xs">{Object.entries(p.mapping).map(([k, v]) => <li key={k} className="flex justify-between gap-2"><span className="text-slate-500">{FIELD_LABEL[k] ?? k}</span><span className={v ? "text-navy-900" : "text-slate-400"}>{v ?? "not found"}</span></li>)}</ul>
        </Card>
        <Card title="Valid rows by status">
          <ul className="space-y-1 text-xs">{s.byStatus.map(([k, n]) => <li key={k} className="flex justify-between"><span>{k}</span><span className="tabular-nums">{fmtNum(n)}</span></li>)}</ul>
        </Card>
        <Card title="Developer & project linking">
          <p className="mb-1 text-xs font-medium text-slate-500">Developers</p>
          <ul className="mb-3 space-y-1 text-xs">{s.byDeveloper.slice(0, 8).map(([k, n]) => <li key={k} className="flex justify-between"><span>{k}</span><span className="tabular-nums">{fmtNum(n)}</span></li>)}</ul>
          <p className="mb-1 text-xs font-medium text-slate-500">Projects</p>
          <ul className="space-y-1 text-xs">{s.byProject.slice(0, 8).map(([k, n]) => <li key={k} className="flex justify-between"><span>{k}</span><span className="tabular-nums">{fmtNum(n)}</span></li>)}</ul>
        </Card>
      </div>
      {s.warningsTop.length > 0 && (
        <Card title="Most common warnings" className="mb-4">
          <ul className="space-y-1 text-xs">{s.warningsTop.map(([k, n]) => <li key={k} className="flex justify-between gap-3"><span>{k}</span><span className="tabular-nums">{fmtNum(n)} row(s)</span></li>)}</ul>
        </Card>
      )}
      {p.errorRows.length > 0 && (
        <Card title={`Rows that will be skipped (${fmtNum(b.errorRows)})`} className="mb-4" bodyClass="p-0">
          <Table className="rounded-none border-0 shadow-none">
            <THead><tr><Th>Row</Th><Th>Customer</Th><Th>Problem</Th></tr></THead>
            <TBody>{p.errorRows.map((r) => <Tr key={r.row}><Td className="tabular-nums">{r.row}</Td><Td className="text-xs">{r.name}</Td><Td className="text-xs text-red-700">{r.errors.join(" ")}</Td></Tr>)}</TBody>
          </Table>
          {b.errorRows > p.errorRows.length && <p className="px-5 py-2 text-xs text-slate-500">Showing the first {p.errorRows.length}.</p>}
        </Card>
      )}
      <Card title="Sample of valid rows" bodyClass="p-0">
        <Table className="rounded-none border-0 shadow-none">
          <THead><tr><Th>Row</Th><Th>Customer</Th><Th>Mobile</Th><Th>Received</Th><Th>Status</Th><Th>Priority</Th><Th>Source</Th><Th>Notes</Th></tr></THead>
          <TBody>
            {p.sample.map((r) => (
              <Tr key={r.row}>
                <Td className="tabular-nums">{r.row}</Td>
                <Td className="text-xs">{r.name}{r.existingCustomerId && <p className="text-amber-700">existing customer</p>}</Td>
                <Td className="whitespace-nowrap text-xs">{fmtMobile(r.mobile)}</Td>
                <Td className="whitespace-nowrap text-xs">{fmtDateTime(r.receivedAt)}</Td>
                <Td className="text-xs">{STATUS_LABEL[r.status]}</Td>
                <Td className="text-xs">{r.priority ? PRIORITY_LABEL[r.priority] : "—"}</Td>
                <Td className="text-xs">{SOURCE_LABEL[r.source]}</Td>
                <Td className="max-w-xs text-xs text-amber-800">{r.warnings.join(" ")}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </Card>
      {b.status === "PREVIEW" && !canAct && <p className="mt-4 text-sm text-slate-500">You can view this preview but not commit it.</p>}
      <div className="mt-4"><LinkButton href="/leads/import" variant="secondary">Back to imports</LinkButton></div>
    </>
  );
}
