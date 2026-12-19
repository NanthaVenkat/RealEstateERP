import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { invoiceableBookings } from "@/lib/services/receivables";
import { SALE_STATUSES } from "@/lib/finance-vocab";
import { PageHeader } from "@/components/page-header";
import { InvoiceForm } from "../invoice-form";

export const metadata = { title: "Raise commission invoice" };

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ project?: string; booking?: string }> }) {
  await requirePage("commission", "create");
  const sp = await searchParams;
  // Projects with confirmed sales, so the picker stays short.
  const projects = await prisma.project.findMany({
    where: { bookings: { some: { status: { in: SALE_STATUSES } } } },
    select: { id: true, name: true, developer: { select: { companyName: true } } }, orderBy: { name: "asc" },
  });
  const project = sp.project && projects.some((p) => p.id === sp.project) ? sp.project : "";
  const bookings = project ? await invoiceableBookings(project) : [];
  const dueDays = Math.max(0, ...bookings.map((b) => b.rule?.paymentDueDays ?? 0)) || 30;
  return (
    <>
      <PageHeader title="Raise commission invoice" crumbs={[["Commission", "/commission/receivables"], ["Invoices", "/commission/invoices"], ["New"]]}
        description="Bill the developer for commission earned on confirmed bookings." />
      <InvoiceForm key={project} project={project} preselect={sp.booking} defaultDueDays={dueDays}
        projects={projects.map((p) => ({ id: p.id, name: p.name, developer: p.developer.companyName }))}
        bookings={bookings.map((b) => ({ ...b, bookingDate: b.bookingDate.toISOString(), triggerDate: b.triggerDate?.toISOString() ?? null, trigger: b.rule?.trigger ?? null }))} />
    </>
  );
}
