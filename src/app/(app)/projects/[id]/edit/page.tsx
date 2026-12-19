import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { getProject } from "@/lib/services/projects";
import { developerOptions } from "@/lib/services/developers";
import { userOptions } from "@/lib/services/users";
import { plain } from "@/lib/serialize";
import { PageHeader } from "@/components/page-header";
import { ProjectForm } from "../../project-form";
import { updateProjectAction } from "../../actions";

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("projects", "edit");
  const { id } = await params;
  const p = await getProject(id).catch(() => null);
  if (!p) notFound();
  const { documents: _d, commissionRules: _c, developer: _dv, projectManager: _pm, lastVerifiedBy: _lv, createdBy: _cb, inventory: _i, inventoryByType: _it, ...proj } = p;
  const [developers, users] = await Promise.all([developerOptions(), userOptions()]);
  return (
    <>
      <PageHeader title={`Edit ${p.name}`} crumbs={[["Projects", "/projects"], [p.name, `/projects/${id}`], ["Edit"]]}
        description="Changing price, location, total units or status on a verified project resets it to “Needs review”." />
      <ProjectForm action={updateProjectAction} project={plain(proj)} developers={developers} users={users} />
    </>
  );
}
