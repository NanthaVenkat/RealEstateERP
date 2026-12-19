import { requirePage } from "@/lib/auth";
import { toIstLocal } from "@/lib/lead-vocab";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/page-header";
import { LeadForm } from "../lead-form";
import { leadFormOptions } from "../form-options";
import { captureLeadAction } from "../actions";

export const metadata = { title: "New lead" };
export default async function NewLeadPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePage("leads", "create");
  const sp = await searchParams;
  const options = await leadFormOptions();
  const campaign = options.campaigns.find((c) => c.id === sp.campaign);
  const project = options.projects.find((p) => p.id === sp.project);
  const customer = sp.customer ? await prisma.customer.findUnique({ where: { id: sp.customer } }) : null;
  return (
    <>
      <PageHeader title="Capture lead" crumbs={[["Leads (CRM)", "/leads"], ["New"]]} description="Lead ID and customer ID are generated automatically." />
      <LeadForm action={captureLeadAction} mode="capture" options={options}
        values={{ mobile: customer?.mobile ?? null, name: customer?.name ?? null, email: customer?.email ?? null, city: customer?.city ?? null, receivedAt: toIstLocal(new Date()), campaignId: campaign?.id ?? null, source: campaign ? ({ INSTAGRAM: "INSTAGRAM", GOOGLE: "GOOGLE", WEBSITE: "WEBSITE" } as Record<string, string>)[campaign.platform] ?? "FACEBOOK" : null, projectId: project?.id ?? null, developerId: project?.developerId ?? null }} />
    </>
  );
}
