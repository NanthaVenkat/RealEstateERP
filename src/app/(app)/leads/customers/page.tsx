import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { listCustomers } from "@/lib/services/leads";
import { CLOSED_STATUSES, STATUS_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { FilterBar } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { fmtDateTime } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { LeadsSubnav } from "../leads-subnav";

export const metadata = { title: "Customers" };
type SP = Record<string, string | undefined>;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePage("leads");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [{ rows, total }, openDups] = await Promise.all([listCustomers({ q: sp.q, skip, take }), prisma.duplicateCandidate.count({ where: { status: "OPEN" } })]);
  return (
    <>
      <PageHeader title="Customers" description="One profile per person, with every enquiry they have made." />
      <LeadsSubnav active="/leads/customers" openDuplicates={openDups} />
      <FilterBar base="/leads/customers" q={sp.q} placeholder="Search name, mobile, email or customer ID" hasFilters={!!sp.q} />
      {rows.length === 0 ? <EmptyState title={sp.q ? "No customers match" : "No customers yet"} description={sp.q ? undefined : "Customers are created when a lead is captured or imported."} /> : (
        <Table>
          <THead><tr><Th>Customer</Th><Th>Contact</Th><Th>City</Th><Th className="text-right">Enquiries</Th><Th>Latest enquiry</Th><Th>Added</Th></tr></THead>
          <TBody>
            {rows.map((c) => {
              const open = c.leads.filter((l) => !CLOSED_STATUSES.includes(l.status)).length;
              const latest = c.leads[0];
              return (
                <Tr key={c.id}>
                  <Td><Link href={`/leads/customers/${c.id}`} className="font-medium text-navy-800 hover:underline">{c.name}</Link><p className="font-mono text-xs text-slate-500">{c.code}</p></Td>
                  <Td className="text-xs">{fmtMobile(c.mobile)}{c.email && <p className="text-slate-500">{c.email}</p>}</Td>
                  <Td>{c.city ?? "—"}</Td>
                  <Td className="text-right tabular-nums">{c.leads.length}{open > 0 && <p className="text-xs text-slate-500">{open} open</p>}</Td>
                  <Td className="text-xs">{latest ? <>{latest.project?.name ?? "No project"} <StatusBadge value={latest.status} label={STATUS_LABEL[latest.status]} /></> : "—"}</Td>
                  <Td className="text-xs text-slate-500">{fmtDateTime(c.createdAt)}</Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination base="/leads/customers" sp={sp} total={total} page={page} />
    </>
  );
}
