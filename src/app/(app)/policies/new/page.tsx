import { requirePage } from "@/lib/auth";
import { CATEGORY_LABEL, POLICY_CATEGORIES } from "@/lib/services/policies";
import { userOptions } from "@/lib/services/users";
import { PageHeader } from "@/components/page-header";
import { PolicyForm } from "../policy-form";

export const metadata = { title: "New policy" };

export default async function NewPolicyPage() {
  await requirePage("policies", "create");
  const users = await userOptions();
  return (
    <>
      <PageHeader title="New policy" crumbs={[["Policy & Documents", "/policies"], ["New policy"]]} />
      <PolicyForm categories={POLICY_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} users={users.map((u) => ({ value: u.id, label: u.name }))} />
    </>
  );
}
