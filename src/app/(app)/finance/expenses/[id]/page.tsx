import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getExpense, listCategories } from "@/lib/services/expenses";
import { projectOptions } from "@/lib/services/projects";
import { campaignOptions } from "@/lib/services/campaigns";
import { EXPENSE_STATUS_LABEL, PAYMENT_MODE_LABEL } from "@/lib/finance-vocab";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Field, Textarea } from "@/components/ui/form";
import { ConfirmAction } from "@/components/confirm-action";
import { DocumentsPanel } from "@/components/documents-panel";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/format";
import { decideExpenseAction, withdrawExpenseAction } from "../../actions";
import { ExpenseForm } from "../../expense-form";

export const metadata = { title: "Expense" };

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("finance");
  const { id } = await params;
  const e = await getExpense(id).catch(() => null);
  if (!e) notFound();
  const pending = e.status === "SUBMITTED";
  const canEdit = can(user.role, "finance", "edit");
  const canDecide = pending && can(user.role, "finance", "approve") && e.submittedBy?.id !== user.id;
  const [cats, projects, campaigns] = pending && canEdit ? await Promise.all([listCategories(false), projectOptions(), campaignOptions()]) : [[], [], []];
  return (
    <>
      <PageHeader title={`${e.code} · ${fmtMoney(e.amount)}`} crumbs={[["Finance", "/finance"], ["Expenses", "/finance/expenses"], [e.code]]}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge value={e.status} label={EXPENSE_STATUS_LABEL[e.status]} /><span className="text-xs">{e.category.name} · {e.payee}</span></span>}
        actions={pending && (
          <>
            {canDecide && (
              <>
                <ConfirmAction action={decideExpenseAction} fields={{ id: e.id, decision: "APPROVED" }} label="Approve" variant="accent" size="md" title={`Approve ${e.code}?`} confirmLabel="Approve"
                  message={<>{fmtMoney(e.amount)} to {e.payee} will count as an operating expense for {fmtDate(e.expenseDate, true)}.</>}>
                  <Field label="Note (optional)" name="note"><Textarea id="note" name="note" maxLength={1000} /></Field>
                </ConfirmAction>
                <ConfirmAction action={decideExpenseAction} fields={{ id: e.id, decision: "REJECTED" }} label="Reject" danger size="md" title={`Reject ${e.code}?`} confirmLabel="Reject"
                  message="The submitter sees the reason. A rejected expense is kept on record and never counted.">
                  <Field label="Reason" name="note" required><Textarea id="note" name="note" required minLength={3} maxLength={1000} /></Field>
                </ConfirmAction>
              </>
            )}
            {canEdit && (
              <ConfirmAction action={withdrawExpenseAction} fields={{ id: e.id }} label="Withdraw" size="md" title={`Withdraw ${e.code}?`} confirmLabel="Withdraw"
                message="Use this when the expense was entered by mistake. It stays on record, marked withdrawn.">
                <Field label="Reason (optional)" name="reason"><Textarea id="reason" name="reason" maxLength={1000} /></Field>
              </ConfirmAction>
            )}
          </>
        )} />
      {pending && !canDecide && e.submittedBy?.id === user.id && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">You submitted this expense, so another admin must approve it.</div>
      )}
      {e.decisionNote && !pending && (
        <div className={`mb-4 rounded-md border px-3 py-2 text-sm ${e.status === "REJECTED" ? "border-red-200 bg-red-50 text-red-800" : "border-slate-200 bg-slate-50 text-slate-700"}`}>{EXPENSE_STATUS_LABEL[e.status]}: {e.decisionNote}</div>
      )}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {pending && canEdit ? (
            <ExpenseForm cancelHref="/finance/expenses" categories={cats.map((c) => ({ id: c.id, name: c.name }))} projects={projects.map((p) => ({ id: p.id, name: p.name }))} campaigns={campaigns.map((c) => ({ id: c.id, name: c.name }))}
              initial={{ id: e.id, expenseDate: e.expenseDate.toISOString().slice(0, 10), categoryId: e.categoryId, amount: String(e.amount), payee: e.payee, description: e.description, paymentMode: e.paymentMode ?? "", reference: e.reference ?? "", projectId: e.projectId ?? "", campaignId: e.campaignId ?? "" }} />
          ) : (
            <Card title="Expense">
              <DescList items={[
                ["Date", fmtDate(e.expenseDate, true)], ["Category", e.category.name], ["Amount", fmtMoney(e.amount)], ["Vendor / payee", e.payee], ["Description", e.description],
                ["Paid by", e.paymentMode ? PAYMENT_MODE_LABEL[e.paymentMode] : null], ["Reference", e.reference],
                ["Project", e.project ? <Link key="p" href={`/projects/${e.project.id}`} className="text-navy-700 hover:underline">{e.project.name}</Link> : "Company overhead"],
                ["Campaign", e.campaign ? <Link key="c" href={`/marketing/${e.campaign.id}`} className="text-navy-700 hover:underline">{e.campaign.name}</Link> : null],
              ]} />
            </Card>
          )}
          <Card title="Approval history">
            <ol className="space-y-2 text-sm">
              {e.history.map((h) => <li key={h.id} className="flex gap-3"><span className="w-36 shrink-0 text-xs text-slate-500">{fmtDateTime(h.at)}</span><span>{h.summary}<span className="text-xs text-slate-500"> · {h.actor?.name ?? "System"}</span></span></li>)}
            </ol>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Approval">
            <DescList items={[
              ["Submitted by", e.submittedBy ? `${e.submittedBy.name}, ${fmtDateTime(e.createdAt)}` : fmtDateTime(e.createdAt)],
              ["Decided by", e.decidedBy ? `${e.decidedBy.name}, ${fmtDateTime(e.decidedAt)}` : pending ? "Awaiting approval" : null],
            ]} />
          </Card>
          <DocumentsPanel ownerType="expense" ownerId={e.id} path={`/finance/expenses/${e.id}`} title="Bills & receipts"
            docs={e.documents.map((d) => ({ id: d.id, kind: d.kind, fileName: d.fileName, sizeBytes: d.sizeBytes, uploadedAt: fmtDateTime(d.uploadedAt), uploadedBy: d.uploadedBy?.name ?? null }))}
            kinds={["EXPENSE_BILL", "PAYMENT_PROOF", "OTHER"]} canEdit={canEdit && e.status !== "WITHDRAWN"} />
        </div>
      </div>
    </>
  );
}
