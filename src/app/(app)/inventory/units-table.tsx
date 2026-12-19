"use client";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { Alert, Input, Select } from "@/components/ui/form";
import { SubmitButton } from "@/components/action-form";
import type { ActionState } from "@/lib/errors";
import { changeStatusAction } from "./actions";

export type UnitRow = { id: string; unitNumber: string; projectId: string; projectName: string; propertyType: string; tower: string | null; floor: number | null; bhk: number | null; size: string; facing: string | null; price: string; status: string; updated: string };
const STATUSES = ["AVAILABLE", "ON_HOLD", "BOOKED", "SOLD", "WITHDRAWN"];
const LABEL: Record<string, string> = { AVAILABLE: "Available", ON_HOLD: "On Hold / Blocked", BOOKED: "Booked", SOLD: "Sold", WITHDRAWN: "Withdrawn / Not for Sale" };

export function UnitsTable({ rows, canEdit }: { rows: UnitRow[]; canEdit: boolean }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [state, action] = useActionState(changeStatusAction, {} as ActionState);
  useEffect(() => { if (state.ok) setSel(new Set()); }, [state]);
  const all = rows.length > 0 && sel.size === rows.length;
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <>
      {canEdit && (
        <form action={action} className={`mb-3 flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center ${sel.size ? "border-accent-300 bg-accent-50" : "border-slate-200 bg-white"}`}>
          <span className="text-sm font-medium text-navy-900">{sel.size} selected</span>
          {[...sel].map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
          <Select name="toStatus" className="sm:w-56" aria-label="New status" disabled={!sel.size}>{STATUSES.map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}</Select>
          <Input name="reason" placeholder="Reason (required when changing booked/sold units)" className="flex-1" disabled={!sel.size} />
          <SubmitButton variant="accent">Update status</SubmitButton>
        </form>
      )}
      {state.error && <div className="mb-3"><Alert>{state.error}</Alert></div>}
      {state.ok && state.message && <div className="mb-3"><Alert kind="success">{state.message}</Alert></div>}
      <Table>
        <THead>
          <tr>
            {canEdit && <Th className="w-8"><input type="checkbox" aria-label="Select all" checked={all} onChange={() => setSel(all ? new Set() : new Set(rows.map((r) => r.id)))} /></Th>}
            <Th>Unit</Th><Th>Project</Th><Th>Type</Th><Th>Config</Th><Th>Size</Th><Th>Facing</Th><Th className="text-right">Price</Th><Th>Status</Th><Th>Status since</Th>
          </tr>
        </THead>
        <TBody>
          {rows.map((u) => (
            <Tr key={u.id} className={sel.has(u.id) ? "bg-accent-50/60" : ""}>
              {canEdit && <Td><input type="checkbox" aria-label={`Select ${u.unitNumber}`} checked={sel.has(u.id)} onChange={() => toggle(u.id)} /></Td>}
              <Td className="whitespace-nowrap"><Link href={`/inventory/${u.id}`} className="font-medium text-navy-800 hover:underline">{u.unitNumber}</Link>{u.tower && <p className="text-xs text-slate-500">Tower {u.tower}{u.floor != null ? ` · Floor ${u.floor}` : ""}</p>}</Td>
              <Td><Link href={`/projects/${u.projectId}`} className="hover:underline">{u.projectName}</Link></Td>
              <Td>{u.propertyType[0] + u.propertyType.slice(1).toLowerCase()}</Td>
              <Td>{u.bhk != null ? `${u.bhk} BHK` : "—"}</Td>
              <Td className="text-xs">{u.size}</Td>
              <Td>{u.facing ?? "—"}</Td>
              <Td className="text-right tabular-nums">{u.price}</Td>
              <Td><StatusBadge value={u.status} label={LABEL[u.status]} /></Td>
              <Td className="text-xs text-slate-500">{u.updated}</Td>
            </Tr>
          ))}
        </TBody>
      </Table>
    </>
  );
}
