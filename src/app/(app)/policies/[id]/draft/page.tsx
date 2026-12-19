import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { getPolicy } from "@/lib/services/policies";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/form";
import { fmtDateTime } from "@/lib/format";
import { DraftEditor } from "../../policy-controls";

export const metadata = { title: "Edit draft" };

export default async function DraftPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("policies", "edit");
  const { id } = await params;
  const { policy: p } = await getPolicy(id);
  const d = p.versions.find((v) => v.status === "DRAFT");
  if (!d) notFound();
  const published = p.versions.some((v) => v.status !== "DRAFT" && v.status !== "DISCARDED");
  return (
    <>
      <PageHeader title={`${p.title}: draft v${d.version}`} crumbs={[["Policy & Documents", "/policies"], [p.code, `/policies/${p.id}`], [`Draft v${d.version}`]]}
        description={`Started ${fmtDateTime(d.createdAt)}${d.createdBy ? ` by ${d.createdBy.name}` : ""}. Drafts are visible only to people who can edit policies.`} />
      <div className="mb-4"><Alert kind="info">Saving keeps this as a draft. It goes into force only when a Super Admin publishes it from the policy page.</Alert></div>
      <DraftEditor id={p.id} versionId={d.id} body={d.body} changeNote={d.changeNote ?? ""} needsNote={published} path={`/policies/${p.id}/draft`}
        docs={d.documents.map((x) => ({ id: x.id, fileName: x.fileName, sizeBytes: x.sizeBytes, uploaded: fmtDateTime(x.uploadedAt) }))} />
    </>
  );
}
