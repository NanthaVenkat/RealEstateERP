import { requirePage } from "@/lib/auth";
import { userOptions } from "@/lib/services/users";
import { PageHeader } from "@/components/page-header";
import { DeveloperForm } from "../developer-form";
import { createDeveloperAction } from "../actions";

export const metadata = { title: "New developer" };
export default async function NewDeveloperPage() {
  await requirePage("developers", "create");
  return (
    <>
      <PageHeader title="Onboard developer" crumbs={[["Developers", "/developers"], ["New"]]} description="Developer ID is generated automatically." />
      <DeveloperForm action={createDeveloperAction} users={await userOptions()} />
    </>
  );
}
