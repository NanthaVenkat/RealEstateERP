import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { getDeveloper } from "@/lib/services/developers";
import { userOptions } from "@/lib/services/users";
import { PageHeader } from "@/components/page-header";
import { DeveloperForm } from "../../developer-form";
import { updateDeveloperAction } from "../../actions";

export default async function EditDeveloperPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("developers", "edit");
  const { id } = await params;
  const d = await getDeveloper(id).catch(() => null);
  if (!d) notFound();
  const { projects: _p, notes: _n, documents: _d, relationshipOwner: _o, createdBy: _c, ...dev } = d;
  return (
    <>
      <PageHeader title={`Edit ${d.companyName}`} crumbs={[["Developers", "/developers"], [d.companyName, `/developers/${id}`], ["Edit"]]} />
      <DeveloperForm action={updateDeveloperAction} dev={dev} users={await userOptions()} />
    </>
  );
}
