"use client";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Alert, Input, Select } from "@/components/ui/form";
import { SubmitButton } from "@/components/action-form";
import type { ActionState } from "@/lib/errors";
import { assignLeadsAction } from "./actions";

export type LeadRow = {
  id: string; code: string; customerId: string; customerName: string; mobile: string; city: string | null; project: string | null; projectId: string | null;
  campaign: string | null; source: string; status: string; statusLabel: string; priority: string | null; assignee: string | null; received: string; lastActivity: string | null;
};

export function LeadsTable({ rows, canEdit, users }: { rows: LeadRow[]; canEdit: boolean; users: { id: string; name: string }[] }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [state, action] = useActionState(assignLeadsAction, {} as ActionState);
  useEffect(() => { if (state.ok) setSel(new Set()); }, [state]);
  const all = rows.length > 0 && sel.size === rows.length;
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <>
      {canEdit && (
        <form action={action} className={`mb-3 flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center ${sel.size ? "border-accent-300 bg-accent-50" : "border-slate-200 bg-white"}`}>
          <span className="text-sm font-medium text-navy-900">{sel.size} selected</span>
          {[...sel].map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
          <Select name="toUserId" className="sm:w-56" aria-label="Assign to" disabled={!sel.size} defaultValue="">
            <option value="" disabled>Assign to…</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            <option value="none">— Unassign —</option>
          </Select>
          <Input name="note" placeholder="Note (optional, kept in ownership history)" className="flex-1" disabled={!sel.size} />
          <SubmitButton variant="accent">Assign</SubmitButton>
        </form>
      )}
      {state.error && <div className="mb-3"><Alert>{state.error}</Alert></div>}
      {state.ok && state.message && <div className="mb-3"><Alert kind="success">{state.message}</Alert></div>}
      <Table>
        <THead>
          <tr>
            {canEdit && <Th className="w-8"><input type="checkbox" aria-label="Select all on this page" checked={all} onChange={() => setSel(all ? new Set() : new Set(rows.map((r) => r.id)))} /></Th>}
            <Th>Lead</Th><Th>Customer</Th><Th>Enquiry</Th><Th>Source</Th><Th>Owner</Th><Th>Status</Th><Th>Received</Th>
          </tr>
        </THead>
        <TBody>
          {rows.map((l) => (
            <Tr key={l.id} className={sel.has(l.id) ? "bg-accent-50/60" : ""}>
              {canEdit && <Td><input type="checkbox" aria-label={`Select ${l.code}`} checked={sel.has(l.id)} onChange={() => toggle(l.id)} /></Td>}
              <Td className="whitespace-nowrap"><Link href={`/leads/${l.id}`} className="font-mono text-xs font-medium text-navy-800 hover:underline">{l.code}</Link>{l.priority && <div className="mt-1"><StatusBadge value={l.priority} /></div>}</Td>
              <Td><Link href={`/leads/${l.id}`} className="font-medium text-navy-800 hover:underline">{l.customerName}</Link><p className="whitespace-nowrap text-xs text-slate-500">{l.mobile}{l.city ? ` · ${l.city}` : ""}</p></Td>
              <Td className="text-xs">{l.project ?? <span className="text-slate-400">No project</span>}{l.campaign && <p className="text-slate-500">{l.campaign}</p>}</Td>
              <Td className="text-xs">{l.source}</Td>
              <Td className="text-xs">{l.assignee ?? <Badge tone="amber">Unassigned</Badge>}</Td>
              <Td><StatusBadge value={l.status} label={l.statusLabel} /></Td>
              <Td className="whitespace-nowrap text-xs text-slate-500">{l.received}{l.lastActivity && <p>Last: {l.lastActivity}</p>}</Td>
            </Tr>
          ))}
        </TBody>
      </Table>
    </>
  );
}
