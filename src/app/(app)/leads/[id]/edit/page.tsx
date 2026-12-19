import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { getLead } from "@/lib/services/leads";
import { toIstLocal } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { LeadForm } from "../../lead-form";
import { leadFormOptions } from "../../form-options";
import { updateLeadAction } from "../../actions";

export const metadata = { title: "Edit lead" };
export default async function EditLeadPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("leads", "edit");
  const { id } = await params;
  const l = await getLead(id).catch(() => null);
  if (!l) notFound();
  const s = (x: { toString(): string } | null | undefined) => (x == null ? null : x.toString());
  return (
    <>
      <PageHeader title={`Edit ${l.code}`} crumbs={[["Leads (CRM)", "/leads"], [l.code, `/leads/${id}`], ["Edit"]]} description={`${l.customer.name} · status, owner and history are changed from the lead page.`} />
      <LeadForm action={updateLeadAction} mode="edit" options={await leadFormOptions()}
        values={{
          id, receivedAt: toIstLocal(l.receivedAt), source: l.source, campaignId: l.campaignId, developerId: l.developerId, projectId: l.projectId, priority: l.priority,
          propertyType: l.propertyType, budgetMin: s(l.budgetMin), budgetMax: s(l.budgetMax), preferredArea: l.preferredArea, preferredCity: l.preferredCity, bhk: s(l.bhk),
          plotSize: l.plotSize, facing: l.facing, purpose: l.purpose, timeline: l.timeline, preferences: l.preferences,
        }} />
    </>
  );
}
