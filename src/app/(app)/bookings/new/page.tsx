import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { bookableLeads } from "@/lib/services/bookings";
import { LIVE_BOOKING_STATUSES } from "@/lib/finance-vocab";
import { STATUS_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { fmtINRCompact, humanize } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { NewBookingForm, type UnitGroup } from "../booking-form";

export const metadata = { title: "Record booking" };

export default async function NewBookingPage({ searchParams }: { searchParams: Promise<{ lead?: string; project?: string }> }) {
  await requirePage("bookings", "create");
  const sp = await searchParams;
  const [leads, units, pre] = await Promise.all([
    bookableLeads(undefined),
    prisma.unit.findMany({
      where: { status: { in: ["AVAILABLE", "ON_HOLD"] }, bookings: { none: { status: { in: LIVE_BOOKING_STATUSES } } }, project: { isArchived: false } },
      select: { id: true, unitNumber: true, propertyType: true, bhk: true, carpetArea: true, plotArea: true, price: true, status: true, project: { select: { id: true, name: true, developer: { select: { companyName: true } } } } },
      orderBy: [{ project: { name: "asc" } }, { unitNumber: "asc" }],
      take: 5000,
    }),
    sp.lead ? prisma.lead.findUnique({ where: { id: sp.lead }, select: { id: true, code: true, status: true, projectId: true, customer: { select: { name: true, mobile: true } }, project: { select: { name: true } } } }) : null,
  ]);
  const all = pre && !leads.some((l) => l.id === pre.id) ? [pre, ...leads] : leads;
  const groups = new Map<string, UnitGroup>();
  for (const u of units) {
    const g = groups.get(u.project.id) ?? { projectId: u.project.id, projectName: u.project.name, developer: u.project.developer.companyName, units: [] };
    const size = u.bhk ? `${u.bhk} BHK` : u.plotArea ? `${Number(u.plotArea)} sq ft plot` : humanize(u.propertyType);
    g.units.push({ id: u.id, label: `${u.unitNumber} · ${size}${u.price ? ` · ${fmtINRCompact(Number(u.price))}` : ""}${u.status === "ON_HOLD" ? " · on hold" : ""}`, price: u.price ? Number(u.price) : null });
    groups.set(u.project.id, g);
  }
  return (
    <>
      <PageHeader title="Record booking" crumbs={[["Bookings & Sales", "/bookings"], ["Record booking"]]}
        description="Start a booking for a customer enquiry against a specific unit. It becomes a sale when the developer confirms it." />
      <NewBookingForm defaultLead={pre?.id} defaultProject={sp.project}
        leads={all.map((l) => ({ id: l.id, projectId: l.projectId, label: `${l.customer.name} · ${fmtMobile(l.customer.mobile)} · ${l.code}${l.project ? ` · ${l.project.name}` : ""} (${STATUS_LABEL[l.status]})` }))}
        groups={[...groups.values()]} />
    </>
  );
}
