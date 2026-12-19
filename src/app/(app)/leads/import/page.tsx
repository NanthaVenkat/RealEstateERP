import Link from "next/link";
import { Download } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { listImportBatches } from "@/lib/services/lead-import";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { fmtDateTime, fmtNum } from "@/lib/format";
import { LeadsSubnav } from "../leads-subnav";
import { UploadForm } from "./upload-form";

export const metadata = { title: "Import leads" };

export default async function ImportPage() {
  await requirePage("leads", "create");
  const [batches, openDups] = await Promise.all([listImportBatches(), prisma.duplicateCandidate.count({ where: { status: "OPEN" } })]);
  return (
    <>
      <PageHeader title="Import leads" description="Migrate the consolidated leads workbook or any lead export." />
      <LeadsSubnav active="/leads/import" openDuplicates={openDups} />
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title="Upload workbook (.xlsx)"><UploadForm /></Card>
        <Card title="How rows are mapped" action={<a href="/api/export/lead-template" className={buttonClass("ghost", "sm")}><Download className="h-3.5 w-3.5" />Template</a>}>
          <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600">
            <li>The <b>All Leads</b> sheet is used when present. Recognised columns include Developer/Company, Project, Customer Name, Contact, Email, Lead Received Date, Last Calling Date, Remarks, Next Follow-up, Lead Status, Potential, Source, Site Visited and Booked.</li>
            <li>The mobile number identifies the customer. Known numbers are linked to the existing customer.</li>
            <li>Rows without a valid mobile or lead date are skipped and listed in the preview. Dates are read day-first (05/03/2025 = 5 March).</li>
            <li>Unknown statuses import as New. Developers and projects are linked only on an exact name match.</li>
            <li>Remarks become legacy history notes (author not recorded). Visit, booking and follow-up columns are kept as history and never turned into visits or bookings.</li>
            <li>Possible duplicates are flagged for review, never merged. The original file is kept as the migration reference.</li>
          </ul>
        </Card>
      </div>
      <Card title="Import history" bodyClass="p-0">
        {batches.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">No imports yet.</p> : (
          <Table className="rounded-none border-0 shadow-none">
            <THead><tr><Th>Import</Th><Th>File</Th><Th className="text-right">Rows</Th><Th className="text-right">Valid</Th><Th className="text-right">Errors</Th><Th className="text-right">Leads created</Th><Th>Status</Th><Th>Uploaded</Th></tr></THead>
            <TBody>
              {batches.map((b) => (
                <Tr key={b.id}>
                  <Td><Link href={`/leads/import/${b.id}`} className="font-mono text-xs font-medium text-navy-800 hover:underline">{b.code}</Link></Td>
                  <Td className="text-xs">{b.fileName}<p className="text-slate-500">Sheet: {b.sheetName}</p></Td>
                  <Td className="text-right tabular-nums">{fmtNum(b.totalRows)}</Td>
                  <Td className="text-right tabular-nums">{fmtNum(b.validRows)}</Td>
                  <Td className="text-right tabular-nums">{fmtNum(b.errorRows)}</Td>
                  <Td className="text-right tabular-nums">{b.result ? fmtNum((b.result as { leads: number }).leads) : "—"}</Td>
                  <Td><StatusBadge value={b.status} /></Td>
                  <Td className="text-xs text-slate-500">{fmtDateTime(b.createdAt)}<p>{b.createdBy?.name}</p></Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
