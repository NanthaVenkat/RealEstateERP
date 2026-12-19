"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Input } from "@/components/ui/form";
import { fmtMoney } from "@/lib/format";
import type { ActionState } from "@/lib/errors";
import { saveBudgetsAction } from "../actions";

type Row = { id: string; name: string; isActive: boolean; budget: number | null; actual: number; pending: number; variance: number | null; used: number | null };

export function BudgetForm({ month, rows, canEdit }: { month: string; rows: Row[]; canEdit: boolean }) {
  return (
    <ActionForm action={saveBudgetsAction}>
      {(_s: ActionState) => (
        <>
          <input type="hidden" name="month" value={month} />
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-card">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr><th className="px-4 py-2.5">Category</th><th className="px-4 py-2.5 text-right">Budget (₹)</th><th className="px-4 py-2.5 text-right">Approved spend</th><th className="px-4 py-2.5 text-right">Awaiting approval</th><th className="px-4 py-2.5 text-right">Remaining</th><th className="px-4 py-2.5">Used</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const over = r.variance != null && r.variance < 0;
                  const pct = r.used == null ? null : Math.round(r.used * 100);
                  return (
                    <tr key={r.id}>
                      <td className="px-4 py-2">{r.name}{!r.isActive && <span className="ml-1 text-xs text-slate-400">(inactive)</span>}</td>
                      <td className="px-4 py-2 text-right">
                        <input type="hidden" name="categoryId" value={r.id} />
                        {canEdit ? <Input name="amount" inputMode="decimal" aria-label={`Budget for ${r.name}`} defaultValue={r.budget ?? ""} placeholder="No budget" className="ml-auto w-36 text-right" />
                          : <span className="tabular-nums">{fmtMoney(r.budget)}</span>}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{fmtMoney(r.actual)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-slate-500">{r.pending ? fmtMoney(r.pending) : "—"}</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${over ? "font-medium text-red-700" : ""}`}>{r.variance == null ? "—" : over ? `${fmtMoney(-r.variance)} over` : fmtMoney(r.variance)}</td>
                      <td className="w-40 px-4 py-2">
                        {pct != null && (
                          <div className="flex items-center gap-2" title={`${pct}% of budget used`}>
                            <div className="h-1.5 flex-1 rounded-full bg-slate-100"><div className={`h-1.5 rounded-full ${over ? "bg-red-500" : "bg-navy-500"}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                            <span className="w-10 text-right text-xs tabular-nums text-slate-600">{pct}%</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {canEdit && <div className="mt-3 flex justify-end"><SubmitButton>Save budgets</SubmitButton></div>}
        </>
      )}
    </ActionForm>
  );
}
