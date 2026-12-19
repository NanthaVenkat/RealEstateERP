import { requirePage } from "@/lib/auth";
import { projectOptions } from "@/lib/services/projects";
import { PageHeader } from "@/components/page-header";
import { NewUnitsForm } from "./new-units-form";

export const metadata = { title: "Add units" };
export default async function NewUnitsPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  await requirePage("inventory", "create");
  const { project } = await searchParams;
  return (
    <>
      <PageHeader title="Add inventory" crumbs={[["Inventory", "/inventory"], ["Add units"]]} description="New units start as Available. Every later status change is recorded in the unit's history." />
      <NewUnitsForm projects={await projectOptions()} defaultProject={project} />
    </>
  );
}
