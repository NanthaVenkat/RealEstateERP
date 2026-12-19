import Link from "next/link";
import { Download } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { EXPIRY_VIEWS, KIND_LABEL, listRegister, OWNER_TYPES, ownerOfRow, registerSummary, type OwnerType } from "@/lib/services/document-register";
import { developerOptions } from "@/lib/services/developers";
import { projectOptions } from "@/lib/services/projects";
import { ownerModule } from "@/lib/services/documents";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDate, fmtDateTime, istToday, toInputDate } from "@/lib/format";
import { ViewTabs } from "../../follow-ups/subnav";
import { PoliciesSubnav } from "../subnav";
import { RegisterEditButton } from "./register-form";

export const metadata = { title: "Document register" };
type SP = Record<string, string | undefined>;

export default async function DocumentRegisterPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("policies");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const view = EXPIRY_VIEWS.some(([v]) => v === sp.view) ? sp.view! : "all";
  const f = { q: sp.q, kind: sp.kind, owner: sp.owner, developer: sp.developer, project: sp.project, expiry: view, archived: sp.archived };
  const [{ rows, total }, sum, developers, projects] = await Promise.all([listRegister(f, skip, take), registerSummary(), developerOptions(), projectOptions()]);
  const today = istToday();
  const soon = new Date(today.getTime() + 30 * 86_400_000);
  const filtered = ["q", "kind", "owner", "developer", "project", "archived"].some((k) => sp[k]);
  const ownerTypes = (Object.keys(OWNER_TYPES) as OwnerType[]).filter((t) => can(user.role, OWNER_TYPES[t].module, "view"));
  return (
    <>
      <PageHeader title="Policy & Document Management" description="Every file held in the ERP in one place. Files stay on their record; access follows that record's permissions."
        actions={can(user.role, "policies", "export") ? <ExportLink report="documents" sp={{ ...sp, view }} /> : undefined} />
      <PoliciesSubnav active="/policies/documents" />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Documents" value={String(sum.total)} href="/policies/documents" />
        <KpiCard label="Expired" value={String(sum.expired)} tone={sum.expired ? "amber" : "navy"} href="/policies/documents?view=expired" />
        <KpiCard label="Expiring in 30 days" value={String(sum.soon30)} href="/policies/documents?view=30" />
        <KpiCard label="Agreements / approvals without expiry" value={String(sum.noExpiryAgreements)} sub="Set an expiry to get renewal alerts" href="/policies/documents?view=none&kind=AGREEMENT" />
      </div>
      <ViewTabs base="/policies/documents" sp={sp} views={EXPIRY_VIEWS} active={view} counts={{ expired: sum.expired, "30": sum.soon30, all: sum.total }}
        tone={{ expired: sum.expired ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600" }} />
      <FilterBar base="/policies/documents" q={sp.q} placeholder="Search file name, title or reference" hasFilters={filtered}>
        <input type="hidden" name="view" value={view} />
        <FilterSelect name="kind" value={sp.kind} all="All types" options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))} />
        <FilterSelect name="owner" value={sp.owner} all="Any record" options={ownerTypes.map((t) => ({ value: t, label: `On ${/^[aeiou]/i.test(OWNER_TYPES[t].label) ? "an" : "a"} ${OWNER_TYPES[t].label.toLowerCase()}` }))} />
        <FilterSelect name="developer" value={sp.developer} all="All developers" options={developers.map((d) => ({ value: d.id, label: d.companyName }))} />
        <FilterSelect name="project" value={sp.project} all="All projects" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        <FilterSelect name="archived" value={sp.archived} all="Current files" options={[{ value: "1", label: "Removed from their record" }]} />
      </FilterBar>
      {rows.length === 0 ? <EmptyState title={filtered || view !== "all" ? "No documents match" : "No documents yet"} description={filtered || view !== "all" ? undefined : "Files uploaded on developers, projects, bookings, invoices, expenses and policies appear here."} /> : (
        <Table>
          <THead><tr><Th>Document</Th><Th>Type</Th><Th>Belongs to</Th><Th>Reference</Th><Th>Expiry</Th><Th>Uploaded</Th><Th /></tr></THead>
          <TBody>
            {rows.map((d) => {
              const o = ownerOfRow(d);
              const editable = !d.isArchived && can(user.role, ownerModule({
                developerId: d.developerId ?? undefined, projectId: d.projectId ?? undefined, commissionRuleId: d.commissionRuleId ?? undefined, siteVisitId: d.siteVisitId ?? undefined,
                bookingId: d.bookingId ?? undefined, invoiceId: d.invoiceId ?? undefined, receiptId: d.receiptId ?? undefined, expenseId: d.expenseId ?? undefined, policyVersionId: d.policyVersionId ?? undefined,
              }), "edit");
              const expired = d.expiryDate && d.expiryDate < today;
              const dueSoon = d.expiryDate && !expired && d.expiryDate <= soon;
              const devExpiry = d.kind === "AGREEMENT" && d.developer?.agreementExpiryDate ? fmtDate(d.developer.agreementExpiryDate, true) : undefined;
              return (
                <Tr key={d.id}>
                  <Td className="max-w-xs">
                    <p className="truncate font-medium text-navy-900" title={d.fileName}>{d.title || d.fileName}</p>
                    {d.title && <p className="truncate text-xs text-slate-500" title={d.fileName}>{d.fileName}</p>}
                    <p className="text-xs text-slate-400">{(d.sizeBytes / 1024).toFixed(0)} KB</p>
                  </Td>
                  <Td><Badge tone="blue">{KIND_LABEL[d.kind]}</Badge></Td>
                  <Td className="text-sm">{o.href ? <Link href={o.href} className="text-navy-700 hover:underline">{o.label}</Link> : o.label}<p className="text-xs text-slate-500">{o.type}</p></Td>
                  <Td className="text-sm">{d.reference ?? "—"}</Td>
                  <Td className="whitespace-nowrap text-sm">
                    {d.expiryDate ? <span className={expired ? "font-medium text-red-700" : dueSoon ? "font-medium text-amber-700" : ""}>{fmtDate(d.expiryDate, true)}{expired ? " (expired)" : dueSoon ? " (soon)" : ""}</span>
                      : devExpiry ? <span className="text-xs text-slate-500">Not set (developer record: {devExpiry})</span> : "—"}
                  </Td>
                  <Td className="whitespace-nowrap text-xs text-slate-600">{fmtDateTime(d.uploadedAt)}{d.uploadedBy ? <><br />{d.uploadedBy.name}</> : null}</Td>
                  <Td className="whitespace-nowrap">
                    <div className="flex items-center gap-1">
                      <a href={`/api/files/${d.id}`} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy-800" aria-label={`Download ${d.fileName}`} title="Download"><Download className="h-4 w-4" /></a>
                      {editable && <RegisterEditButton id={d.id} fileName={d.fileName} title={d.title ?? ""} reference={d.reference ?? ""} expiryDate={d.expiryDate ? toInputDate(d.expiryDate) : ""} suggestedExpiry={devExpiry} />}
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination base="/policies/documents" sp={sp} total={total} page={page} />
    </>
  );
}
