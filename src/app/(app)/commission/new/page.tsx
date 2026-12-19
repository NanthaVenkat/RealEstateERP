import { requirePage } from "@/lib/auth";
import { projectOptions } from "@/lib/services/projects";
import { PageHeader } from "@/components/page-header";
import { RuleForm } from "../rule-form";
import { createRuleAction } from "../actions";

export const metadata = { title: "New commission rule" };
export default async function NewRulePage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  await requirePage("commission", "create");
  const { project } = await searchParams;
  const projects = await projectOptions();
  return (
    <>
      <PageHeader title="New commission rule" crumbs={[["Commission", "/commission"], ["New"]]} description="Terms cannot be edited after saving. Changes are made as dated revisions so history is preserved." />
      <RuleForm mode="create" action={createRuleAction} projects={projects.map((p) => ({ id: p.id, name: p.name, code: p.projectCode }))} defaultProject={project} cancelHref={project ? `/projects/${project}` : "/commission"} />
    </>
  );
}
