import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { BOOKING_VIEWS, listBookings } from "@/lib/services/bookings";
import { projectOptions } from "@/lib/services/projects";
import { developerOptions } from "@/lib/services/developers";
import { userOptions } from "@/lib/services/users";
import { BOOKING_STATUS_LABEL } from "@/lib/finance-vocab";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect, RangeSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDate, fmtMoney, humanize } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { ViewTabs } from "../follow-ups/subnav";

export const metadata = { title: "Bookings & Sales" };
type SP = Record<string, string | undefined>;

export default async function BookingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("bookings");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const view = BOOKING_VIEWS.some(([v]) => v === sp.view) ? sp.view! : "active";
  const [{ rows, total, counts, saleValue, expected }, projects, developers, users] = await Promise.all([
    listBookings({ ...sp, view, skip, take }), projectOptions(), developerOptions(), userOptions(),
  ]);
  const filtered = ["q", "project", "developer", "owner", "range", "ptype"].some((k) => sp[k]);
  return (
    <>
      <PageHeader title="Bookings & Sales" description="Every booking against a specific unit. Only confirmed and registered bookings count as sales; cancelled bookings stay here for history."
        actions={<>
          {can(user.role, "bookings", "export") && <ExportLink report="bookings" sp={{ ...sp, view }} />}
          {can(user.role, "bookings", "create") && <LinkButton href="/bookings/new" variant="accent"><Plus className="h-4 w-4" />Record booking</LinkButton>}
        </>} />
      <ViewTabs base="/bookings" sp={sp} views={BOOKING_VIEWS} counts={counts} active={view} tone={{ INITIATED: counts.INITIATED ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600" }} />
      <FilterBar base="/bookings" q={sp.q} placeholder="Search booking ID, customer, mobile, unit or developer ref." hasFilters={filtered}>
        <input type="hidden" name="view" value={view} />
        <FilterSelect name="developer" value={sp.developer} all="All developers" options={developers.map((d) => ({ value: d.id, label: d.companyName }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <FilterSelect name="ptype" value={sp.ptype} all="All unit types" options={[{ value: "APARTMENT", label: "Apartments" }, { value: "VILLA", label: "Villas" }, { value: "PLOT", label: "Plots" }]} />
        <FilterSelect name="owner" value={sp.owner} all="All employees" options={users.map((u) => ({ value: u.id, label: u.name }))} />
        <RangeSelect sp={sp} prefix="Booked" all="Any booking date" />
      </FilterBar>
      {rows.length > 0 && (
        <p className="mb-3 text-sm text-slate-600">
          {total} booking{total === 1 ? "" : "s"} · sale value <span className="font-medium text-navy-900">{fmtMoney(saleValue)}</span> · expected commission <span className="font-medium text-navy-900">{fmtMoney(expected)}</span>
          {view === "CANCELLED" && <span className="text-xs text-slate-500"> (cancelled: not counted in sales)</span>}
        </p>
      )}
      {rows.length === 0 ? (
        <EmptyState title={filtered ? "No bookings match these filters" : view === "active" ? "No confirmed sales yet" : "No bookings in this view"}
          description={filtered ? undefined : "Record a booking from a lead page or with Record booking. It counts as a sale once the developer confirms it."} />
      ) : (
        <Table>
          <THead><tr><Th>Booking</Th><Th>Booked</Th><Th>Customer</Th><Th>Project / unit</Th><Th className="text-right">Sale value</Th><Th className="text-right">Expected commission</Th><Th>Owner</Th><Th>Status</Th></tr></THead>
          <TBody>
            {rows.map((b) => (
              <Tr key={b.id}>
                <Td><Link href={`/bookings/${b.id}`} className="font-mono text-xs font-medium text-navy-700 hover:underline">{b.code}</Link>{b.developerRef && <p className="text-xs text-slate-500">{b.developerRef}</p>}</Td>
                <Td className="whitespace-nowrap text-xs">{fmtDate(b.bookingDate, true)}</Td>
                <Td><Link href={`/leads/${b.lead.id}`} className="font-medium text-navy-700 hover:underline">{b.lead.customer.name}</Link><p className="text-xs text-slate-500">{fmtMobile(b.lead.customer.mobile)}</p></Td>
                <Td className="text-xs"><Link href={`/projects/${b.project.id}`} className="hover:underline">{b.project.name}</Link> · {b.unit.unitNumber}<p className="text-slate-500">{b.project.developer.companyName} · {humanize(b.unit.propertyType)}</p></Td>
                <Td className="text-right tabular-nums">{fmtMoney(b.saleValue)}</Td>
                <Td className="text-right tabular-nums">{b.expectedCommission != null ? fmtMoney(b.expectedCommission) : <span className="text-amber-700">No rule</span>}<p className="text-xs text-slate-500">{b.commissionRule ? `${b.commissionRule.code} v${b.commissionRule.version}` : ""}</p></Td>
                <Td className="text-xs">{b.lead.assignee?.name ?? "—"}</Td>
                <Td><StatusBadge value={b.status} label={BOOKING_STATUS_LABEL[b.status]} /></Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination base="/bookings" sp={sp} total={total} page={page} />
    </>
  );
}
