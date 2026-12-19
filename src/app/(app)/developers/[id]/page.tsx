import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getDeveloper } from "@/lib/services/developers";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { StatusBadge, Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { DocumentsPanel } from "@/components/documents-panel";
import { ConfirmAction } from "@/components/confirm-action";
import { fmtDate, fmtDateTime, humanize } from "@/lib/format";
import { archiveDeveloperAction } from "../actions";
import { NoteForm } from "./note-form";

export default async function DeveloperDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("developers");
  const { id } = await params;
  const d = await getDeveloper(id).catch(() => null);
  if (!d) notFound();
  const canEdit = can(user.role, "developers", "edit") && !d.isArchived;
  const expiresInDays = d.agreementExpiryDate ? Math.ceil((d.agreementExpiryDate.getTime() - Date.now()) / 86400_000) : null;

  return (
    <>
      <PageHeader
        title={d.companyName}
        crumbs={[["Developers", "/developers"], [d.code]]}
        description={<span className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{d.code}</span><StatusBadge value={d.status} />{d.isArchived && <Badge tone="red">Archived</Badge>}</span>}
        actions={<>
          {canEdit && <LinkButton href={`/developers/${id}/edit`} variant="secondary"><Pencil className="h-4 w-4" />Edit</LinkButton>}
          {can(user.role, "developers", "delete") && (
            <ConfirmAction action={archiveDeveloperAction} fields={{ id, archived: String(!d.isArchived) }} size="md" danger={!d.isArchived}
              label={d.isArchived ? "Restore" : "Archive"} title={d.isArchived ? "Restore developer?" : "Archive developer?"}
              message={d.isArchived ? "The developer will appear in active lists again." : "Archived developers are hidden from active lists and cannot be edited. All history is kept. A developer with active projects cannot be archived."}
              confirmLabel={d.isArchived ? "Restore" : "Archive"} />
          )}
          {can(user.role, "projects", "create") && !d.isArchived && <LinkButton href={`/projects/new?developer=${id}`} variant="accent"><Plus className="h-4 w-4" />Add project</LinkButton>}
        </>}
      />
      {expiresInDays !== null && expiresInDays <= 60 && (
        <div className={`mb-4 rounded-md border px-3 py-2 text-sm ${expiresInDays < 0 ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          {expiresInDays < 0 ? `Agreement expired ${-expiresInDays} day(s) ago.` : `Agreement expires in ${expiresInDays} day(s) — plan renewal.`}
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Profile">
            <DescList items={[
              ["Contact person", <>{d.contactPerson}{d.designation && <span className="text-slate-500"> · {d.designation}</span>}</>],
              ["Mobile", <a key="m" href={`tel:${d.mobile}`} className="text-navy-700 hover:underline">{d.mobile}</a>],
              ["Email", d.email ? <a key="e" href={`mailto:${d.email}`} className="text-navy-700 hover:underline">{d.email}</a> : "—"],
              ["City", d.city],
              ["Office address", d.officeAddress],
              ["Display name", d.displayName],
              ["GSTIN", d.gstNumber],
              ["Registration details", d.registrationDetails],
              ["BBIT relationship owner", d.relationshipOwner?.name],
              ["Agreement period", `${fmtDate(d.agreementStartDate, true)} → ${fmtDate(d.agreementExpiryDate, true)}`],
              ["Created", `${fmtDateTime(d.createdAt)}${d.createdBy ? ` by ${d.createdBy.name}` : ""}`],
              ["Last updated", fmtDateTime(d.updatedAt)],
            ]} />
          </Card>
          <Card title={`Projects (${d.projects.length})`} bodyClass="p-0">
            {d.projects.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">No projects registered for this developer yet.</p> : (
              <Table className="rounded-none border-0 shadow-none">
                <THead><tr><Th>Project</Th><Th>Type</Th><Th>Location</Th><Th>Units</Th><Th>Status</Th></tr></THead>
                <TBody>
                  {d.projects.map((p) => (
                    <Tr key={p.id}>
                      <Td><Link href={`/projects/${p.id}`} className="font-medium text-navy-800 hover:underline">{p.name}</Link><p className="font-mono text-xs text-slate-500">{p.projectCode}</p></Td>
                      <Td>{humanize(p.projectType)}</Td>
                      <Td>{p.locality}, {p.city}</Td>
                      <Td className="tabular-nums">{p._count.units}</Td>
                      <Td><StatusBadge value={p.status} /></Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
          <DocumentsPanel ownerType="developer" ownerId={id} path={`/developers/${id}`} canEdit={canEdit} kinds={["AGREEMENT", "APPROVAL", "OTHER"]}
            docs={d.documents.map((x) => ({ id: x.id, kind: x.kind, fileName: x.fileName, sizeBytes: x.sizeBytes, uploadedAt: fmtDateTime(x.uploadedAt), uploadedBy: x.uploadedBy?.name ?? null }))} />
        </div>
        <Card title="Notes & history" className="h-fit">
          {canEdit && <NoteForm developerId={id} />}
          <ol className="relative mt-4 space-y-4 border-l border-slate-200 pl-4">
            {d.notes.map((n) => (
              <li key={n.id} className="relative">
                <span className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-white ${n.kind === "STATUS_CHANGE" ? "bg-accent-500" : "bg-navy-500"}`} />
                <div className="flex items-center gap-2 text-xs text-slate-500"><Badge tone={n.kind === "STATUS_CHANGE" ? "orange" : "blue"}>{humanize(n.kind)}</Badge>{fmtDateTime(n.createdAt)}</div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{n.body}</p>
                <p className="text-xs text-slate-400">{n.author?.name ?? "System"}</p>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}
