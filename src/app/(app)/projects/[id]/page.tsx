import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Pencil, Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getProject, UNIT_STATUSES } from "@/lib/services/projects";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { Alert } from "@/components/ui/form";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { DocumentsPanel } from "@/components/documents-panel";
import { ConfirmAction } from "@/components/confirm-action";
import { fmtDate, fmtDateTime, fmtINR, humanize } from "@/lib/format";
import { commissionValue } from "@/lib/services/commission-format";
import { archiveProjectAction, verifyProjectAction } from "../actions";

export default async function ProjectDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("projects");
  const { id } = await params;
  const p = await getProject(id).catch(() => null);
  if (!p) notFound();
  const settings = await getSettings();
  const canEdit = can(user.role, "projects", "edit") && !p.isArchived;
  const stale = !p.lastVerifiedAt || p.lastVerifiedAt.getTime() < Date.now() - settings.verificationStaleDays * 86400_000;
  const activeRules = p.commissionRules.filter((r) => r.status === "ACTIVE");
  const types = [...new Set(p.inventoryByType.map((r) => r.type))];

  return (
    <>
      <PageHeader
        title={p.name}
        crumbs={[["Projects", "/projects"], [p.code]]}
        description={<span className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{p.code} · {p.projectCode}</span><StatusBadge value={p.status} /><StatusBadge value={p.visibility} /><StatusBadge value={p.verificationStatus} />{p.isArchived && <Badge tone="red">Archived</Badge>}</span>}
        actions={<>
          {can(user.role, "projects", "approve") && !p.isArchived && (
            <ConfirmAction action={verifyProjectAction} fields={{ id, status: "VERIFIED" }} size="md" variant="secondary" label="Mark verified"
              title="Confirm project information is current?" message="Records today as the last verified date, with you as verifier. Do this only after confirming prices, availability and details with the developer." confirmLabel="Mark verified" />
          )}
          {canEdit && <LinkButton href={`/projects/${id}/edit`} variant="secondary"><Pencil className="h-4 w-4" />Edit</LinkButton>}
          {can(user.role, "projects", "delete") && (
            <ConfirmAction action={archiveProjectAction} fields={{ id, archived: String(!p.isArchived) }} size="md" danger={!p.isArchived} label={p.isArchived ? "Restore" : "Archive"}
              title={p.isArchived ? "Restore project?" : "Archive project?"} message={p.isArchived ? "The project returns to active lists." : "Archived projects are hidden from active lists. Units on hold or booked must be resolved first. History is kept."}
              confirmLabel={p.isArchived ? "Restore" : "Archive"} />
          )}
        </>}
      />
      {stale && !p.isArchived && <div className="mb-4"><Alert kind="warning">{p.lastVerifiedAt ? `Project information was last verified on ${fmtDate(p.lastVerifiedAt)}` : "Project information has never been verified"}. Prices and availability should not be presented as current until re-confirmed.</Alert></div>}
      {activeRules.length === 0 && !p.isArchived && <div className="mb-4"><Alert kind="warning">No active commission rule. <Link className="font-medium underline" href={`/commission/new?project=${id}`}>Configure commission</Link></Alert></div>}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Inventory summary" action={<div className="flex gap-2"><LinkButton size="sm" variant="ghost" href={`/inventory?project=${id}`}>View units</LinkButton>{canEdit && can(user.role, "inventory", "create") && <LinkButton size="sm" variant="secondary" href={`/inventory/new?project=${id}`}><Plus className="h-3.5 w-3.5" />Add units</LinkButton>}</div>}>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {(["TOTAL", ...UNIT_STATUSES] as const).map((s) => (
                <Link key={s} href={`/inventory?project=${id}${s === "TOTAL" ? "" : `&status=${s}`}`} className="rounded-md border border-slate-200 p-3 text-center hover:border-navy-300">
                  <p className="text-xl font-semibold tabular-nums text-navy-950">{p.inventory[s]}</p>
                  <p className="text-[11px] text-slate-500">{s === "TOTAL" ? "Total units" : humanize(s)}</p>
                </Link>
              ))}
            </div>
            {p.totalUnits > 0 && p.inventory.TOTAL !== p.totalUnits && (
              <p className="mt-3 text-xs text-amber-700">Developer declared {p.totalUnits} units; {p.inventory.TOTAL} are in the unit register.</p>
            )}
            {types.length > 1 && (
              <Table className="mt-4">
                <THead><tr><Th>Type</Th>{UNIT_STATUSES.map((s) => <Th key={s} className="text-right">{humanize(s)}</Th>)}</tr></THead>
                <TBody>
                  {types.map((t) => (
                    <Tr key={t}><Td>{humanize(t)}</Td>{UNIT_STATUSES.map((s) => <Td key={s} className="text-right tabular-nums">{p.inventoryByType.find((r) => r.type === t && r.status === s)?.count ?? 0}</Td>)}</Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>

          <Card title="Project details">
            <DescList items={[
              ["Developer", <Link key="d" href={`/developers/${p.developer.id}`} className="text-navy-700 hover:underline">{p.developer.companyName}</Link>],
              ["Project type", p.projectType === "MIXED" ? "Mixed Development" : humanize(p.projectType)],
              ["Property category", humanize(p.propertyCategory)],
              ["Total units (declared)", p.totalUnits],
              ["Total land area", p.totalLandArea],
              ["Project manager", p.projectManager?.name],
              ["Starting price", fmtINR(p.startingPrice)],
              ["Price range", p.priceMin || p.priceMax ? `${fmtINR(p.priceMin)} – ${fmtINR(p.priceMax)}` : "—"],
              ["RERA", p.reraNumber],
              ["Launch date", fmtDate(p.launchDate, true)],
              ["Expected completion", fmtDate(p.expectedCompletionDate, true)],
              ["Last verified", p.lastVerifiedAt ? `${fmtDateTime(p.lastVerifiedAt)}${p.lastVerifiedBy ? ` by ${p.lastVerifiedBy.name}` : ""}` : "Never"],
            ]} />
            {p.amenities.length > 0 && <div className="mt-4 flex flex-wrap gap-1.5">{p.amenities.map((a) => <Badge key={a} tone="blue">{a}</Badge>)}</div>}
            {p.description && <p className="mt-4 whitespace-pre-wrap text-sm text-slate-700">{p.description}</p>}
            {p.approvalDetails && <p className="mt-3 text-sm text-slate-600"><span className="font-medium text-slate-800">Approvals: </span>{p.approvalDetails}</p>}
          </Card>

          <DocumentsPanel ownerType="project" ownerId={id} path={`/projects/${id}`} canEdit={canEdit} title="Brochures, images & documents"
            kinds={["BROCHURE", "IMAGE", "FLOOR_PLAN", "LAYOUT_PLAN", "PRICE_LIST", "APPROVAL", "OTHER"]}
            docs={p.documents.map((x) => ({ id: x.id, kind: x.kind, fileName: x.fileName, sizeBytes: x.sizeBytes, uploadedAt: fmtDateTime(x.uploadedAt), uploadedBy: x.uploadedBy?.name ?? null }))} />
        </div>

        <div className="space-y-4">
          <Card title="Location">
            <p className="text-sm text-slate-800">{p.address}</p>
            <p className="mt-1 text-sm text-slate-600">{p.locality}, {p.city} – {p.pinCode}</p>
            {p.landmarks && <p className="mt-2 text-xs text-slate-500">Near: {p.landmarks}</p>}
            <p className="mt-2 font-mono text-xs text-slate-500">{p.latitude != null ? `${p.latitude.toFixed(5)}, ${p.longitude?.toFixed(5)}` : "Coordinates not set (needed for nearby matching)"}</p>
            <a href={p.mapsUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-navy-700 hover:underline">Open in Google Maps <ExternalLink className="h-3.5 w-3.5" /></a>
          </Card>
          <Card title="Commission" action={can(user.role, "commission", "create") && !p.isArchived && <LinkButton size="sm" variant="secondary" href={`/commission/new?project=${id}`}><Plus className="h-3.5 w-3.5" />Rule</LinkButton>}>
            {p.commissionRules.length === 0 ? <p className="text-sm text-slate-500">Not configured.</p> : (
              <ul className="space-y-3">
                {p.commissionRules.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-2">
                    <div>
                      <Link href={`/commission/${r.id}`} className="text-sm font-medium text-navy-800 hover:underline">{commissionValue(r)}</Link>
                      <p className="text-xs text-slate-500">{r.applicablePropertyType ? humanize(r.applicablePropertyType) : "All units"} · on {humanize(r.trigger)} · v{r.version}</p>
                      <p className="text-xs text-slate-500">{fmtDate(r.effectiveFrom, true)} → {r.effectiveTo ? fmtDate(r.effectiveTo, true) : "open"}</p>
                    </div>
                    <StatusBadge value={r.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Record">
            <DescList items={[["Created", `${fmtDateTime(p.createdAt)}${p.createdBy ? ` by ${p.createdBy.name}` : ""}`], ["Last updated", fmtDateTime(p.updatedAt)]]} />
          </Card>
        </div>
      </div>
    </>
  );
}
