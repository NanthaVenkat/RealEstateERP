import { requirePage } from "@/lib/auth";
import { userOptions } from "@/lib/services/users";
import { projectOptions } from "@/lib/services/projects";
import { PageHeader } from "@/components/page-header";
import { CampaignForm } from "../campaign-form";
import { createCampaignAction } from "../actions";

export const metadata = { title: "New campaign" };
export default async function NewCampaignPage() {
  await requirePage("marketing", "create");
  const [users, projects] = await Promise.all([userOptions(), projectOptions()]);
  return (
    <>
      <PageHeader title="New campaign" crumbs={[["Marketing & Campaigns", "/marketing"], ["New"]]} description="Campaign ID is generated automatically." />
      <CampaignForm action={createCampaignAction} users={users} projects={projects.map((p) => ({ id: p.id, name: p.name, sub: p.projectCode }))} />
    </>
  );
}
