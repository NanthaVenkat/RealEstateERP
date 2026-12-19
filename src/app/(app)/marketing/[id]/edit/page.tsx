import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { getCampaign } from "@/lib/services/campaigns";
import { userOptions } from "@/lib/services/users";
import { projectOptions } from "@/lib/services/projects";
import { PageHeader } from "@/components/page-header";
import { CampaignForm } from "../../campaign-form";
import { updateCampaignAction } from "../../actions";

export const metadata = { title: "Edit campaign" };
export default async function EditCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("marketing", "edit");
  const { id } = await params;
  const c = await getCampaign(id).catch(() => null);
  if (!c) notFound();
  const [users, projects] = await Promise.all([userOptions(), projectOptions()]);
  const values = {
    id: c.id, name: c.name, platform: c.platform, placement: c.placement, objective: c.objective, externalId: c.externalId, ownerId: c.ownerId, status: c.status,
    startDate: c.startDate, endDate: c.endDate, approvedBudget: c.approvedBudget?.toString() ?? null, allocatedBudget: c.allocatedBudget?.toString() ?? null,
    allocationMethod: c.allocationMethod, notes: c.notes, projects: c.projects.map((p) => ({ projectId: p.projectId, allocationPct: p.allocationPct?.toString() ?? null })),
  };
  return (
    <>
      <PageHeader title={`Edit ${c.name}`} crumbs={[["Marketing & Campaigns", "/marketing"], [c.code, `/marketing/${id}`], ["Edit"]]} />
      <CampaignForm action={updateCampaignAction} c={values} users={users} projects={projects.map((p) => ({ id: p.id, name: p.name, sub: p.projectCode }))} />
    </>
  );
}
