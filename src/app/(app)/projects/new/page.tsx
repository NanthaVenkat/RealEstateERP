import { requirePage } from "@/lib/auth";
import { developerOptions } from "@/lib/services/developers";
import { userOptions } from "@/lib/services/users";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { LinkButton } from "@/components/ui/button";
import { ProjectForm } from "../project-form";
import { createProjectAction } from "../actions";

export const metadata = { title: "Register project" };
export default async function NewProjectPage({ searchParams }: { searchParams: Promise<{ developer?: string }> }) {
  await requirePage("projects", "create");
  const { developer } = await searchParams;
  const [developers, users] = await Promise.all([developerOptions(), userOptions()]);
  return (
    <>
      <PageHeader title="Register project" crumbs={[["Projects", "/projects"], ["New"]]} description="Project ID is generated automatically." />
      {developers.length === 0 ? (
        <EmptyState title="Onboard a developer first" description="Every project belongs to a developer." action={<LinkButton href="/developers/new" variant="accent">New developer</LinkButton>} />
      ) : (
        <ProjectForm action={createProjectAction} developers={developers} users={users} defaultDeveloper={developer} />
      )}
    </>
  );
}
