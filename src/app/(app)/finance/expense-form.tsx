"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { PAYMENT_MODES, PAYMENT_MODE_LABEL } from "@/lib/finance-vocab";
import type { ActionState } from "@/lib/errors";
import { createExpenseAction, updateExpenseAction } from "./actions";

type Opt = { id: string; name: string };
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

export function ExpenseForm({ categories, projects, campaigns, initial, cancelHref }: {
  categories: Opt[]; projects: Opt[]; campaigns: Opt[]; cancelHref: string;
  initial?: { id: string; expenseDate: string; categoryId: string; amount: string; payee: string; description: string; paymentMode: string; reference: string; projectId: string; campaignId: string };
}) {
  const v = initial;
  return (
    <ActionForm action={v ? updateExpenseAction : createExpenseAction} className="space-y-4">
      {(s: ActionState) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            {v && <input type="hidden" name="id" value={v.id} />}
            <FormSection title="Expense" description="Submitted expenses count in reports only after someone other than the submitter approves them.">
              <Field label="Expense date" name="expenseDate" required error={e.expenseDate}><Input id="expenseDate" name="expenseDate" type="date" max={today()} defaultValue={v?.expenseDate ?? today()} /></Field>
              <Field label="Category" name="categoryId" required error={e.categoryId}>
                <Select id="categoryId" name="categoryId" defaultValue={v?.categoryId ?? ""}><option value="">— Select category —</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
              </Field>
              <Field label="Amount (₹)" name="amount" required error={e.amount} hint="Total paid, including any tax."><Input id="amount" name="amount" inputMode="decimal" defaultValue={v?.amount} /></Field>
              <Field label="Vendor / payee" name="payee" required error={e.payee}><Input id="payee" name="payee" maxLength={150} defaultValue={v?.payee} /></Field>
              <Field label="Description" name="description" required error={e.description} className="md:col-span-2"><Textarea id="description" name="description" maxLength={1000} defaultValue={v?.description} className="min-h-[38px]" /></Field>
              <Field label="Paid by" name="paymentMode" error={e.paymentMode}>
                <Select id="paymentMode" name="paymentMode" defaultValue={v?.paymentMode ?? ""}><option value="">Not paid yet / not recorded</option>{PAYMENT_MODES.map((m) => <option key={m} value={m}>{PAYMENT_MODE_LABEL[m]}</option>)}</Select>
              </Field>
              <Field label="Payment / bill reference" name="reference" error={e.reference}><Input id="reference" name="reference" maxLength={120} defaultValue={v?.reference} /></Field>
              {!v && <Field label="Bill / receipt" name="bill" hint="PDF or image, up to 15 MB."><Input id="bill" name="bill" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="py-1.5" /></Field>}
            </FormSection>
            <FormSection title="Allocation" description="Optional: charge the expense to a project or campaign so project and campaign reports include it.">
              <Field label="Project" name="projectId" error={e.projectId}>
                <Select id="projectId" name="projectId" defaultValue={v?.projectId ?? ""}><option value="">Company overhead (no project)</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
              </Field>
              <Field label="Campaign" name="campaignId" error={e.campaignId}>
                <Select id="campaignId" name="campaignId" defaultValue={v?.campaignId ?? ""}><option value="">No campaign</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
              </Field>
            </FormSection>
            <div className="flex justify-end gap-2">
              <LinkButton href={cancelHref} variant="secondary">Cancel</LinkButton>
              <SubmitButton variant="accent">{v ? "Save changes" : "Submit for approval"}</SubmitButton>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
