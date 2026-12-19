"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { Pencil, Upload } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmAction } from "@/components/confirm-action";
import { Alert, Input } from "@/components/ui/form";
import { buttonClass } from "@/components/ui/button";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import type { ActionState } from "@/lib/errors";
import { addSpendAction, deleteSpendAction, importSpendAction, updateSpendAction } from "../actions";

export type SpendRow = { id: string; date: string; dateLabel: string; amount: string; amountLabel: string; impressions: number | null; reach: number | null; clicks: number | null; source: string; notes: string | null; by: string; updated: string };

const num = (n: number | null) => (n == null ? "—" : new Intl.NumberFormat("en-IN").format(n));

function SpendFields({ e, r, today }: { e: Record<string, string>; r?: SpendRow; today: string }) {
  const err = (k: string) => e[k] && <p className="text-xs text-red-600">{e[k]}</p>;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-6">
      <div><label className="text-xs text-slate-600">Date *<Input type="date" name="spendDate" max={today} defaultValue={r?.date} /></label>{err("spendDate")}</div>
      <div><label className="text-xs text-slate-600">Amount (₹) *<Input name="amount" inputMode="decimal" defaultValue={r?.amount} /></label>{err("amount")}</div>
      <div><label className="text-xs text-slate-600">Impressions<Input name="impressions" inputMode="numeric" defaultValue={r?.impressions ?? ""} /></label>{err("impressions")}</div>
      <div><label className="text-xs text-slate-600">Reach<Input name="reach" inputMode="numeric" defaultValue={r?.reach ?? ""} /></label>{err("reach")}</div>
      <div><label className="text-xs text-slate-600">Clicks<Input name="clicks" inputMode="numeric" defaultValue={r?.clicks ?? ""} /></label>{err("clicks")}</div>
      <div><label className="text-xs text-slate-600">Note<Input name="notes" defaultValue={r?.notes ?? ""} /></label></div>
    </div>
  );
}

function EditSpend({ campaignId, r, today }: { campaignId: string; r: SpendRow; today: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={buttonClass("ghost", "sm")} onClick={() => ref.current?.showModal()} aria-label={`Edit spend for ${r.dateLabel}`}><Pencil className="h-3.5 w-3.5" /></button>
      <dialog ref={ref} className="w-[95vw] max-w-3xl rounded-lg p-0 shadow-xl backdrop:bg-navy-950/40">
        <ActionForm action={async (s: ActionState, f: FormData) => { const res = await updateSpendAction(s, f); if (res.ok) ref.current?.close(); return res; }} className="space-y-3 p-5">
          {(s) => (
            <>
              <h2 className="text-base font-semibold text-navy-950">Edit spend for {r.dateLabel}</h2>
              <input type="hidden" name="spendId" value={r.id} /><input type="hidden" name="campaignId" value={campaignId} />
              <SpendFields e={s.fieldErrors ?? {}} r={r} today={today} />
              <div className="flex justify-end gap-2"><button type="button" className={buttonClass("secondary")} onClick={() => ref.current?.close()}>Cancel</button><SubmitButton>Save</SubmitButton></div>
            </>
          )}
        </ActionForm>
      </dialog>
    </>
  );
}

function ImportSpend({ campaignId }: { campaignId: string }) {
  const [state, action] = useActionState(importSpendAction, {} as ActionState);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) form.current?.reset(); }, [state]);
  return (
    <form ref={form} action={action} className="mt-4 rounded-md border border-dashed border-slate-300 p-3">
      <input type="hidden" name="campaignId" value={campaignId} />
      <p className="text-xs font-medium text-slate-700">Import daily spend (.xlsx or .csv)</p>
      <p className="mb-2 text-xs text-slate-500">Columns: Date, Amount (or Spend), and optionally Impressions, Reach, Clicks. A Meta Ads Manager daily export works. Days already recorded are updated, not duplicated. If any row is invalid nothing is saved.</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input type="file" name="file" accept=".xlsx,.csv" aria-label="Spend file" className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-1.5 file:text-sm file:text-navy-700" />
        <SubmitButton variant="secondary"><Upload className="h-4 w-4" />Import</SubmitButton>
      </div>
      {state.error && <div className="mt-2"><Alert>{state.error}</Alert></div>}
      {state.ok && <div className="mt-2"><Alert kind="success">{state.message}</Alert></div>}
    </form>
  );
}

export function SpendPanel({ campaignId, rows, canEdit, today }: { campaignId: string; rows: SpendRow[]; canEdit: boolean; today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      {canEdit && (
        <div className="mb-4">
          {!open ? <button type="button" className={buttonClass("secondary", "sm")} onClick={() => setOpen(true)}>Record spend</button> : (
            <ActionForm action={addSpendAction} resetOnSuccess className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
              {(s) => (
                <>
                  <input type="hidden" name="campaignId" value={campaignId} />
                  <SpendFields e={s.fieldErrors ?? {}} today={today} />
                  <div className="flex justify-end gap-2"><button type="button" className={buttonClass("ghost", "sm")} onClick={() => setOpen(false)}>Close</button><SubmitButton size="sm">Add entry</SubmitButton></div>
                </>
              )}
            </ActionForm>
          )}
        </div>
      )}
      {rows.length === 0 ? <p className="py-4 text-sm text-slate-500">No spend recorded yet.</p> : (
        <Table className="rounded-none border-0 shadow-none">
          <THead><tr><Th>Date</Th><Th className="text-right">Amount</Th><Th className="text-right">Impr.</Th><Th className="text-right">Reach</Th><Th className="text-right">Clicks</Th><Th>Source</Th><Th>Recorded</Th>{canEdit && <Th />}</tr></THead>
          <TBody>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td className="whitespace-nowrap">{r.dateLabel}{r.notes && <p className="text-xs text-slate-500">{r.notes}</p>}</Td>
                <Td className="text-right tabular-nums">{r.amountLabel}</Td>
                <Td className="text-right tabular-nums">{num(r.impressions)}</Td>
                <Td className="text-right tabular-nums">{num(r.reach)}</Td>
                <Td className="text-right tabular-nums">{num(r.clicks)}</Td>
                <Td><Badge tone={r.source === "SYNC" ? "green" : r.source === "IMPORT" ? "blue" : "gray"}>{r.source === "SYNC" ? "Synced" : r.source === "IMPORT" ? "Imported" : "Manual"}</Badge></Td>
                <Td className="text-xs text-slate-500">{r.by}<br />{r.updated}</Td>
                {canEdit && (
                  <Td className="whitespace-nowrap text-right">
                    {r.source !== "SYNC" && <>
                      <EditSpend campaignId={campaignId} r={r} today={today} />
                      <ConfirmAction action={deleteSpendAction} fields={{ spendId: r.id, campaignId }} label="Delete" variant="ghost" danger title="Delete spend entry?" message={`Remove the ${r.amountLabel} entry for ${r.dateLabel}? This is recorded in the audit log.`} confirmLabel="Delete" />
                    </>}
                  </Td>
                )}
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      {canEdit && <ImportSpend campaignId={campaignId} />}
    </div>
  );
}
