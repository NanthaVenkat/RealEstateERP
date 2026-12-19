import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getTemplate } from "@/lib/services/communications";
import { TEMPLATE_CATEGORY_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { TemplateForm } from "../template-form";

export const metadata = { title: "WhatsApp template" };

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("followups");
  const { id } = await params;
  const t = await getTemplate(id).catch(() => null);
  if (!t) notFound();
  return (
    <>
      <PageHeader title={t.name} crumbs={[["Follow-ups", "/follow-ups"], ["WhatsApp templates", "/follow-ups/templates"], [t.name]]} />
      {can(user.role, "followups", "edit") ? <TemplateForm t={t} /> : (
        <Card><DescList items={[["Category", TEMPLATE_CATEGORY_LABEL[t.category]], ["Language", t.language], ["Status", t.isActive ? "Active" : "Inactive"], ["Body", <p key="b" className="whitespace-pre-wrap">{t.body}</p>]]} /></Card>
      )}
    </>
  );
}
