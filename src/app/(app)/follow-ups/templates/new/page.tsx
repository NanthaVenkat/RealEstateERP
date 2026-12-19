import { requirePage } from "@/lib/auth";
import { PageHeader } from "@/components/page-header";
import { TemplateForm } from "../template-form";

export const metadata = { title: "New WhatsApp template" };

export default async function NewTemplatePage() {
  await requirePage("followups", "create");
  return (
    <>
      <PageHeader title="New WhatsApp template" crumbs={[["Follow-ups", "/follow-ups"], ["WhatsApp templates", "/follow-ups/templates"], ["New"]]} />
      <TemplateForm t={null} />
    </>
  );
}
