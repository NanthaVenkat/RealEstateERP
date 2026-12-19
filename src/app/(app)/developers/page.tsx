import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { DEVELOPER_STATUSES, developerCities, listDevelopers } from "@/lib/services/developers";
import { userOptions } from "@/lib/services/users";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDate, humanize } from "@/lib/format";

export const metadata = { title: "Real Estate Developers" };
type SP = Record<string, string | undefined>;

export default async function DevelopersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("developers");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const [{ rows, total }, cities, users] = await Promise.all([listDevelopers({ ...sp, skip, take }), developerCities(), userOptions()]);
  const filtered = !!(sp.q || sp.status || sp.city || sp.owner || sp.archived || sp.expiring);
  return (
    <>
      <PageHeader title="Real Estate Developers" description="Developer partners, onboarding status and agreements."
        actions={<>
          {can(user.role, "developers", "export") && <ExportLink report="developers" sp={sp} />}
          {can(user.role, "developers", "create") && <LinkButton href="/developers/new" variant="accent"><Plus className="h-4 w-4" />New developer</LinkButton>}
        </>} />
      <FilterBar base="/developers" q={sp.q} placeholder="Search name, ID, contact or mobile" hasFilters={filtered}>
        <FilterSelect name="status" value={sp.status} all="All statuses" options={DEVELOPER_STATUSES.map((s) => ({ value: s, label: humanize(s) }))} />
        <FilterSelect name="city" value={sp.city} all="All cities" options={cities.map((c) => ({ value: c, label: c }))} />
        <FilterSelect name="owner" value={sp.owner} all="All owners" options={users.map((u) => ({ value: u.id, label: u.name }))} />
        <FilterSelect name="archived" value={sp.archived} all="Current" options={[{ value: "1", label: "Archived" }]} />
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title={filtered ? "No developers match these filters" : "No developers yet"} description={filtered ? undefined : "Onboard your first developer partner to start registering projects."}
          action={!filtered && can(user.role, "developers", "create") && <LinkButton href="/developers/new" variant="accent">New developer</LinkButton>} />
      ) : (
        <Table>
          <THead><tr><Th>ID</Th><Th>Company</Th><Th>Contact</Th><Th>City</Th><Th>Owner</Th><Th>Projects</Th><Th>Agreement expiry</Th><Th>Status</Th></tr></THead>
          <TBody>
            {rows.map((d) => {
              const expSoon = d.agreementExpiryDate && d.agreementExpiryDate.getTime() < Date.now() + 60 * 86400_000;
              return (
                <Tr key={d.id}>
                  <Td className="font-mono text-xs text-slate-500">{d.code}</Td>
                  <Td><Link href={`/developers/${d.id}`} className="font-medium text-navy-800 hover:underline">{d.companyName}</Link></Td>
                  <Td>{d.contactPerson}<p className="text-xs text-slate-500">{d.mobile}</p></Td>
                  <Td>{d.city}</Td>
                  <Td>{d.relationshipOwner?.name ?? <span className="text-slate-400">—</span>}</Td>
                  <Td className="tabular-nums">{d._count.projects}</Td>
                  <Td className={expSoon ? "font-medium text-accent-700" : ""}>{fmtDate(d.agreementExpiryDate, true)}</Td>
                  <Td><StatusBadge value={d.status} /></Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination base="/developers" sp={sp} total={total} page={page} />
    </>
  );
}
