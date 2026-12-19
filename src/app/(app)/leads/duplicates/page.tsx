import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { listDuplicates } from "@/lib/services/leads";
import { STATUS_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { Pagination, pageParams } from "@/components/pagination";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { ConfirmAction } from "@/components/confirm-action";
import { Input } from "@/components/ui/form";
import { fmtDateTime } from "@/lib/format";
import { fmtMobile } from "@/lib/phone";
import { cn } from "@/lib/cn";
import { LeadsSubnav } from "../leads-subnav";
import { resolveDuplicateAction } from "../actions";

export const metadata = { title: "Duplicate review" };
type SP = Record<string, string | undefined>;
type L = { id: string; code: string; status: keyof typeof STATUS_LABEL; receivedAt: Date; customer: { id: string; code: string; name: string; mobile: string }; project: { name: string } | null; assignee: { name: string } | null };

function LeadBox({ l, label }: { l: L; label: string }) {
  return (
    <div className="flex-1 rounded-md border border-slate-200 p-3 text-sm">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1"><Link href={`/leads/${l.id}`} className="font-mono text-xs font-medium text-navy-800 hover:underline">{l.code}</Link> <StatusBadge value={l.status} label={STATUS_LABEL[l.status]} /></p>
      <p className="mt-1"><Link href={`/leads/customers/${l.customer.id}`} className="font-medium hover:underline">{l.customer.name}</Link> <span className="text-xs text-slate-500">{l.customer.code} · {fmtMobile(l.customer.mobile)}</span></p>
      <p className="text-xs text-slate-500">{l.project?.name ?? "No project"} · {l.assignee?.name ?? "Unassigned"} · {fmtDateTime(l.receivedAt)}</p>
    </div>
  );
}

export default async function DuplicatesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("leads");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const { rows, total } = await listDuplicates(sp.status, skip, take);
  const open = sp.status !== "resolved";
  const canEdit = can(user.role, "leads", "edit");
  return (
    <>
      <PageHeader title="Duplicate review" description="Possible duplicates flagged at capture or import. Nothing is merged automatically: confirm or dismiss each one." />
      <LeadsSubnav active="/leads/duplicates" openDuplicates={open ? total : undefined} />
      <div className="mb-4 flex gap-2 text-sm">
        {[["Open", ""], ["Resolved", "resolved"]].map(([l, v]) => (
          <Link key={l} href={v ? `/leads/duplicates?status=${v}` : "/leads/duplicates"} className={cn("rounded-full px-3 py-1", (sp.status ?? "") === v ? "bg-navy-800 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50")}>{l}</Link>
        ))}
      </div>
      {rows.length === 0 ? <EmptyState title={open ? "Nothing to review" : "No resolved flags yet"} description={open ? "New possible duplicates appear here when leads are captured or imported." : undefined} /> : (
        <ul className="space-y-3">
          {rows.map((d) => (
            <li key={d.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-card">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-navy-900">{d.reason}</p>
                <span className="flex items-center gap-2 text-xs text-slate-500">{d.importBatch && <Link href={`/leads/import/${d.importBatch.id}`} className="hover:underline">{d.importBatch.code}</Link>}{fmtDateTime(d.createdAt)}<StatusBadge value={d.status} /></span>
              </div>
              <div className="flex flex-col gap-3 md:flex-row">
                <LeadBox l={d.lead as L} label="Flagged lead" />
                {d.otherLead ? <LeadBox l={d.otherLead as L} label="Possible duplicate of" /> : d.customer && (
                  <div className="flex-1 rounded-md border border-slate-200 p-3 text-sm">
                    <p className="text-xs text-slate-500">Matching customer</p>
                    <p className="mt-1"><Link href={`/leads/customers/${d.customer.id}`} className="font-medium hover:underline">{d.customer.name}</Link> <span className="text-xs text-slate-500">{d.customer.code}</span></p>
                    <p className="text-xs text-slate-500">{fmtMobile(d.customer.mobile)}{d.customer.email ? ` · ${d.customer.email}` : ""}</p>
                  </div>
                )}
              </div>
              {d.status === "OPEN" && canEdit ? (
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  <ConfirmAction action={resolveDuplicateAction} fields={{ id: d.id, resolution: "NOT_DUPLICATE" }} label="Not a duplicate" title="Dismiss this flag?" message="Both records stay as they are." confirmLabel="Dismiss">
                    <Input name="note" placeholder="Note (optional)" aria-label="Note" />
                  </ConfirmAction>
                  <ConfirmAction action={resolveDuplicateAction} fields={{ id: d.id, resolution: "CONFIRMED_DUPLICATE" }} label="Confirm duplicate" danger title="Confirm duplicate?"
                    message={`${d.lead.code} will be marked Invalid / Duplicate. Its history is kept and nothing is deleted.`} confirmLabel="Confirm duplicate">
                    <Input name="note" placeholder="Note (optional)" aria-label="Note" />
                  </ConfirmAction>
                </div>
              ) : d.status !== "OPEN" && (
                <p className="mt-3 text-xs text-slate-500">Resolved as {d.status === "NOT_DUPLICATE" ? "not a duplicate" : "duplicate"} by {d.resolvedBy?.name ?? "—"} on {fmtDateTime(d.resolvedAt)}{d.resolutionNote ? ` · ${d.resolutionNote}` : ""}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      <Pagination base="/leads/duplicates" sp={sp} total={total} page={page} />
    </>
  );
}
