import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getUnit } from "@/lib/services/inventory";
import { plain } from "@/lib/serialize";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { fmtDateTime, humanize } from "@/lib/format";
import { UnitEditForm, UnitStatusForm } from "./unit-forms";

export default async function UnitDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("inventory");
  const { id } = await params;
  const u = await getUnit(id).catch(() => null);
  if (!u) notFound();
  const canEdit = can(user.role, "inventory", "edit") && !u.project.isArchived;
  const { history, project, createdBy: _c, ...unit } = u;
  return (
    <>
      <PageHeader title={`Unit ${u.unitNumber}`} crumbs={[["Inventory", "/inventory"], [u.project.name, `/inventory?project=${u.project.id}`], [u.unitNumber]]}
        description={<span className="flex items-center gap-2"><StatusBadge value={u.status} /><Link className="hover:underline" href={`/projects/${project.id}`}>{project.name}</Link><span>· {project.developer.companyName}</span></span>} />
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <UnitEditForm unit={plain(unit)} projectType={""} canEdit={canEdit} />
        </div>
        <div className="space-y-4">
          {canEdit && <Card title="Change status"><UnitStatusForm id={u.id} current={u.status} /></Card>}
          <Card title="Status history" bodyClass="p-0">
            <Table className="rounded-none border-0 shadow-none">
              <THead><tr><Th>Change</Th><Th>When / who</Th></tr></THead>
              <TBody>
                {history.map((h) => (
                  <Tr key={h.id}>
                    <Td className="text-xs">{h.fromStatus ? humanize(h.fromStatus) : "—"} → <span className="font-medium">{humanize(h.toStatus)}</span>{h.reason && <p className="mt-0.5 text-slate-500">{h.reason}</p>}</Td>
                    <Td className="text-xs text-slate-500">{fmtDateTime(h.changedAt)}<br />{h.changedBy?.name ?? "System"}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </Card>
        </div>
      </div>
    </>
  );
}
