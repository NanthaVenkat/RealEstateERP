import { requirePage } from "@/lib/auth";
import { CATEGORY_LABEL, getPolicy, POLICY_CATEGORIES } from "@/lib/services/policies";
import { userOptions } from "@/lib/services/users";
import { PageHeader } from "@/components/page-header";
import { PolicyForm } from "../../policy-form";

export const metadata = { title: "Edit policy" };

export default async function EditPolicyPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("policies", "edit");
  const { id } = await params;
  const [{ policy: p }, users] = await Promise.all([getPolicy(id), userOptions()]);
  return (
    <>
      <PageHeader title={`Edit ${p.title}`} crumbs={[["Policy & Documents", "/policies"], [p.code, `/policies/${p.id}`], ["Edit details"]]}
        description="Changes the policy's details only. To change its wording, write a new version." />
      <PolicyForm policy={p} categories={POLICY_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} users={users.map((u) => ({ value: u.id, label: u.name }))} />
    </>
  );
}
