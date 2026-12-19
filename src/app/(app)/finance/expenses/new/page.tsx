import { requirePage } from "@/lib/auth";
import { listCategories } from "@/lib/services/expenses";
import { projectOptions } from "@/lib/services/projects";
import { campaignOptions } from "@/lib/services/campaigns";
import { PageHeader } from "@/components/page-header";
import { ExpenseForm } from "../../expense-form";

export const metadata = { title: "Add expense" };

export default async function NewExpensePage() {
  await requirePage("finance", "create");
  const [cats, projects, campaigns] = await Promise.all([listCategories(false), projectOptions(), campaignOptions()]);
  return (
    <>
      <PageHeader title="Add expense" crumbs={[["Finance", "/finance"], ["Expenses", "/finance/expenses"], ["Add"]]} description="Record an operating expense with its bill. It is submitted for approval by another admin." />
      <ExpenseForm cancelHref="/finance/expenses" categories={cats.map((c) => ({ id: c.id, name: c.name }))} projects={projects.map((p) => ({ id: p.id, name: p.name }))} campaigns={campaigns.map((c) => ({ id: c.id, name: c.name }))} />
    </>
  );
}
