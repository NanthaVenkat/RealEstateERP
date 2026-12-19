import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { listCategories } from "@/lib/services/expenses";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FinanceSubnav } from "../subnav";
import { CategoryForm } from "./category-forms";

export const metadata = { title: "Expense categories" };

export default async function CategoriesPage() {
  const user = await requirePage("finance");
  const cats = await listCategories();
  const canEdit = can(user.role, "finance", "edit");
  return (
    <>
      <PageHeader title="Finance & Expenses" description="Expense categories. A category in use is never deleted; mark it inactive to stop new expenses using it." />
      <FinanceSubnav active="/finance/categories" />
      {can(user.role, "finance", "create") && <Card title="Add category" className="mb-4"><CategoryForm /></Card>}
      <Card title={`Categories (${cats.length})`}>
        <ul className="divide-y divide-slate-100">
          {cats.map((c) => (
            <li key={c.id} className="py-3">
              {canEdit ? <CategoryForm c={c} /> : <p className="text-sm">{c.name} {!c.isActive && <Badge>Inactive</Badge>}</p>}
              <p className="mt-1 text-xs text-slate-500"><Link href={`/finance/expenses?view=all&category=${c.id}`} className="hover:underline">{c._count.expenses} expense{c._count.expenses === 1 ? "" : "s"}</Link></p>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
