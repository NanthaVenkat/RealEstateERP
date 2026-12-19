import Link from "next/link";
import { Download, FileText } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { CATEGORY_LABEL, getPolicy } from "@/lib/services/policies";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { fmtDate, fmtDateTime, istToday, toInputDate } from "@/lib/format";
import { ArchiveButton, DiscardDraftButton, PublishButton, ReviewButton, StartVersionButton, WithdrawButton } from "../policy-controls";

export const metadata = { title: "Policy" };
const STATUS_LABEL: Record<string, string> = { DRAFT: "Draft", PUBLISHED: "In force", SUPERSEDED: "Superseded", WITHDRAWN: "Withdrawn", DISCARDED: "Discarded" };
const addMonths = (d: Date, m: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + m, d.getUTCDate()));

export default async function PolicyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }> }) {
  await requirePage("policies");
  const { id } = await params;
  const sp = await searchParams;
  const { policy: p, editor, canPublish } = await getPolicy(id);
  const current = p.versions.find((v) => v.status === "PUBLISHED");
  const draft = p.versions.find((v) => v.status === "DRAFT");
  const requested = sp.v ? p.versions.find((v) => String(v.version) === sp.v) : undefined;
  const shown = requested ?? current ?? p.versions.find((v) => v.status !== "DRAFT" && v.status !== "DISCARDED") ?? draft ?? p.versions[0];
  const today = istToday();
  const hasPublished = p.versions.some((v) => ["PUBLISHED", "SUPERSEDED", "WITHDRAWN"].includes(v.status));
  const overdue = current?.reviewDue && current.reviewDue < today;
  return (
    <>
      <PageHeader title={p.title} crumbs={[["Policy & Documents", "/policies"], [p.code]]}
        description={<span className="flex flex-wrap items-center gap-2">{p.code} · {CATEGORY_LABEL[p.category]}{current ? <StatusBadge value="PUBLISHED" label={`In force: v${current.version}`} /> : <Badge>Not in force</Badge>}{p.isArchived && <Badge>Archived</Badge>}</span>}
        actions={editor && !p.isArchived ? <>
          <LinkButton href={`/policies/${p.id}/edit`} variant="secondary" size="sm">Edit details</LinkButton>
          {draft ? <LinkButton href={`/policies/${p.id}/draft`} variant="primary" size="sm">Edit draft v{draft.version}</LinkButton> : <StartVersionButton id={p.id} hasPublished={!!current} />}
        </> : editor ? <ArchiveButton id={p.id} archived /> : undefined} />
      {draft && editor && (
        <div className="mb-4">
          <Alert kind="warning">
            <span className="flex flex-wrap items-center gap-2">
              Draft v{draft.version} is waiting to be published{draft.changeNote ? `: ${draft.changeNote}` : ""}.
              {canPublish && <PublishButton id={p.id} versionId={draft.id} version={draft.version} today={toInputDate(today)} needsNote={hasPublished && !draft.changeNote}
                defaultReview={p.reviewIntervalMonths ? toInputDate(addMonths(today, p.reviewIntervalMonths)) : ""} />}
              <DiscardDraftButton id={p.id} versionId={draft.id} version={draft.version} />
            </span>
          </Alert>
        </div>
      )}
      {overdue && <div className="mb-4"><Alert kind="warning">The review of this policy was due on {fmtDate(current!.reviewDue, true)}.</Alert></div>}
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <Card title={<span className="flex items-center gap-2">Version {shown.version} <StatusBadge value={shown.status} label={STATUS_LABEL[shown.status]} /></span>}
          action={shown.effectiveFrom ? <span className="text-xs text-slate-500">In force from {fmtDate(shown.effectiveFrom, true)}</span> : undefined}>
          {shown.id !== current?.id && current && <p className="mb-3 text-sm text-amber-800">You are reading {STATUS_LABEL[shown.status].toLowerCase()} version {shown.version}. <Link href={`/policies/${p.id}`} className="underline">Read the version in force (v{current.version})</Link>.</p>}
          {shown.changeNote && <p className="mb-4 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700"><span className="font-medium">What changed:</span> {shown.changeNote}</p>}
          <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate-800">{shown.body}</div>
          {shown.documents.length > 0 && (
            <ul className="mt-6 divide-y divide-slate-100 rounded-md border border-slate-200">
              {shown.documents.map((d) => (
                <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <FileText className="h-4 w-4 text-navy-400" /><span className="min-w-0 flex-1 truncate">{d.fileName}</span>
                  <a href={`/api/files/${d.id}`} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" aria-label={`Download ${d.fileName}`}><Download className="h-4 w-4" /></a>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-6">
          <Card title="Details">
            <DescList items={[
              ["Owner", p.owner?.name ?? "—"],
              ["Summary", p.description],
              ["Review interval", p.reviewIntervalMonths ? `Every ${p.reviewIntervalMonths} month(s)` : "None"],
              ["Next review", current?.reviewDue ? `${fmtDate(current.reviewDue, true)}${overdue ? " (overdue)" : ""}` : "—"],
              ["Published by", current?.publishedBy ? `${current.publishedBy.name}, ${fmtDateTime(current.publishedAt)}` : "—"],
              ["Created", `${fmtDateTime(p.createdAt)}${p.createdBy ? ` by ${p.createdBy.name}` : ""}`],
            ]} />
            {canPublish && current && !p.isArchived && (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <ReviewButton id={p.id} suggested={toInputDate(addMonths(today, p.reviewIntervalMonths ?? 12))} />
                <WithdrawButton id={p.id} />
              </div>
            )}
            {editor && !current && !draft && !p.isArchived && <div className="mt-4 border-t border-slate-100 pt-3"><ArchiveButton id={p.id} archived={false} /></div>}
          </Card>
          <Card title="Version history" bodyClass="p-0">
            <ul className="divide-y divide-slate-100">
              {p.versions.map((v) => (
                <li key={v.id} className={`px-4 py-3 text-sm ${v.id === shown.id ? "bg-navy-50/50" : ""}`}>
                  <div className="flex items-center justify-between gap-2">
                    {v.status === "DRAFT" ? <Link href={`/policies/${p.id}/draft`} className="font-medium text-navy-800 hover:underline">v{v.version}</Link>
                      : <Link href={`/policies/${p.id}?v=${v.version}`} className="font-medium text-navy-800 hover:underline">v{v.version}</Link>}
                    <StatusBadge value={v.status} label={STATUS_LABEL[v.status]} />
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {v.publishedAt ? `Published ${fmtDateTime(v.publishedAt)}${v.publishedBy ? ` by ${v.publishedBy.name}` : ""}` : `Started ${fmtDateTime(v.createdAt)}${v.createdBy ? ` by ${v.createdBy.name}` : ""}`}
                    {v.effectiveFrom ? ` · in force from ${fmtDate(v.effectiveFrom, true)}` : ""}
                  </p>
                  {v.changeNote && <p className="mt-0.5 text-xs text-slate-600">{v.changeNote}</p>}
                  {v.closeReason && <p className="mt-0.5 text-xs text-slate-600">{STATUS_LABEL[v.status]}{v.closedBy ? ` by ${v.closedBy.name}` : ""}: {v.closeReason}</p>}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
