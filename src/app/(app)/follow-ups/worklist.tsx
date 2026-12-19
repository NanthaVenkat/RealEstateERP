"use client";
import Link from "next/link";
import { useState } from "react";
import { Phone } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, StatusBadge, type Tone } from "@/components/ui/badge";
import { Select } from "@/components/ui/form";
import { FollowUpControls, type Opt } from "@/components/crm/forms";
import { reassignFollowUpsAction } from "../crm-actions";

export type WorkRow = {
  id: string; code: string; status: string; statusLabel: string; due: string; dueTone: Tone; dueText: string; action: string; channel: string; postponed: number;
  leadId: string; leadCode: string; customer: string; mobile: string; tel: string; project: string | null; owner: string | null; ownerId: string | null; leadOwnerId: string | null;
  outcome: string | null; closed: string | null; visitId: string | null; visitCode: string | null;
};

export function Worklist({ rows, users, canEdit }: { rows: WorkRow[]; users: Opt[]; canEdit: boolean }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const pendingIds = rows.filter((r) => r.status === "PENDING").map((r) => r.id);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOn = pendingIds.length > 0 && pendingIds.every((id) => sel.has(id));
  return (
    <div className="rounded-lg border border-slate-200 bg-white shadow-card">
      {canEdit && pendingIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2.5">
          <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(pendingIds))} className="h-4 w-4 rounded border-slate-300" />Select all pending</label>
          {sel.size > 0 && (
            <ActionForm action={reassignFollowUpsAction} className="flex flex-wrap items-center gap-2">
              {() => (
                <>
                  {[...sel].map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
                  <span className="text-xs text-slate-600">{sel.size} selected →</span>
                  <Select name="toUserId" defaultValue="" aria-label="New owner" className="h-8 w-48 text-xs"><option value="" disabled>New owner…</option><option value="none">— Unassigned —</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
                  <SubmitButton size="sm" variant="secondary">Reassign</SubmitButton>
                </>
              )}
            </ActionForm>
          )}
        </div>
      )}
      <ul className="divide-y divide-slate-100">
        {rows.map((r) => (
          <li key={r.id} className="px-4 py-3">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
              <div className="flex min-w-0 flex-1 gap-3">
                {canEdit && r.status === "PENDING" && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.code}`} className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {r.status === "PENDING" ? <Badge tone={r.dueTone}>{r.dueText}</Badge> : <StatusBadge value={r.status} label={r.statusLabel} />}
                    <span className="text-slate-500">{r.due}</span>
                    <span className="font-mono text-slate-400">{r.code}</span>
                    <Badge>{r.channel}</Badge>
                    {r.postponed > 0 && <Badge tone="amber">Postponed ×{r.postponed}</Badge>}
                    {r.visitId && <Link href={`/site-visits/${r.visitId}`} className="text-navy-700 hover:underline">after {r.visitCode}</Link>}
                  </div>
                  <p className="mt-1 text-sm font-medium text-navy-900">{r.action}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
                    <Link href={`/leads/${r.leadId}`} className="font-medium text-navy-700 hover:underline">{r.customer}</Link>
                    <span className="font-mono text-slate-400">{r.leadCode}</span>
                    <a href={`tel:${r.tel}`} className="inline-flex items-center gap-0.5 text-slate-600 hover:text-navy-800"><Phone className="h-3 w-3" />{r.mobile}</a>
                    {r.project && <span>· {r.project}</span>}
                    <span>· {r.owner ?? <span className="text-amber-700">Unassigned</span>}</span>
                  </p>
                  {r.outcome && <p className="mt-1 text-xs text-slate-500">→ {r.outcome}{r.closed ? ` · ${r.closed}` : ""}</p>}
                </div>
              </div>
              {canEdit && r.status === "PENDING" && <div className="lg:w-[340px]"><FollowUpControls id={r.id} code={r.code} users={users} defaultAssigneeId={r.ownerId ?? r.leadOwnerId} compact /></div>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
