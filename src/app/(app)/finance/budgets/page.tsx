import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { budgetVsActual, advertisingBudgets } from "@/lib/services/finance";
import { monthKey, monthStart, nextMonth } from "@/lib/services/expenses";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { fmtMoney } from "@/lib/format";
import { FinanceSubnav } from "../subnav";
import { BudgetForm } from "./budget-form";

export const metadata = { title: "Budgets" };

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requirePage("finance");
  const sp = await searchParams;
  const m = monthStart(sp.month);
  const prev = monthKey(new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() - 1, 1)));
  const [bva, ads] = await Promise.all([budgetVsActual(monthKey(m)), advertisingBudgets()]);
  return (
    <>
      <PageHeader title="Finance & Expenses" description="Monthly operating budgets by category against approved expenses, and campaign budgets against advertising spend." />
      <FinanceSubnav active="/finance/budgets" />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={`/finance/budgets?month=${prev}`} className="rounded-md border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
        <form className="flex items-center gap-2" action="/finance/budgets">
          <input type="month" name="month" defaultValue={bva.month} className="h-9 rounded-md border border-slate-300 px-2 text-sm" aria-label="Month" />
          <button className="h-9 rounded-md border border-slate-300 px-3 text-sm hover:bg-slate-50">Show</button>
        </form>
        <Link href={`/finance/budgets?month=${monthKey(nextMonth(m))}`} className="rounded-md border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50" aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
        <h2 className="ml-2 text-base font-semibold text-navy-900">{bva.label}</h2>
        <span className="text-sm text-slate-600">· budget {fmtMoney(bva.totals.budget)} · approved {fmtMoney(bva.totals.actual)} · {bva.totals.variance >= 0 ? `${fmtMoney(bva.totals.variance)} left` : <span className="font-medium text-red-700">{fmtMoney(-bva.totals.variance)} over</span>}</span>
      </div>
      <BudgetForm key={bva.month} month={bva.month} rows={bva.rows} canEdit={can(user.role, "finance", "edit")} />
      <p className="mt-2 text-xs text-slate-500">Leave a budget blank for no budget. Changes are recorded in the audit log. Expenses awaiting approval are shown for information and are not counted as spend.</p>
      <Card title="Advertising: campaign budget vs spend" className="mt-6" bodyClass="p-0">
        {ads.rows.length === 0 ? <p className="p-5 text-sm text-slate-500">No campaigns with budgets yet.</p> : (
          <Table>
            <THead><tr><Th>Campaign</Th><Th>Status</Th><Th className="text-right">Approved budget</Th><Th className="text-right">Allocated</Th><Th className="text-right">Spend to date</Th><Th className="text-right">Balance</Th></tr></THead>
            <TBody>
              {ads.rows.map((c) => (
                <Tr key={c.id}>
                  <Td><Link href={`/marketing/${c.id}`} className="font-medium text-navy-700 hover:underline">{c.name}</Link><p className="font-mono text-xs text-slate-500">{c.code}</p></Td>
                  <Td><StatusBadge value={c.status} /></Td>
                  <Td className="text-right tabular-nums">{fmtMoney(c.approved)}</Td>
                  <Td className="text-right tabular-nums">{fmtMoney(c.allocated)}</Td>
                  <Td className="text-right tabular-nums">{fmtMoney(c.spend)}</Td>
                  <Td className="text-right tabular-nums">{c.balance == null ? "No budget" : c.over ? <Badge tone="red">{fmtMoney(-c.balance)} over</Badge> : fmtMoney(c.balance)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
