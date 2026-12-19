"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Input } from "@/components/ui/form";
import type { ActionState } from "@/lib/errors";
import { saveCategoryAction } from "../actions";

export function CategoryForm({ c }: { c?: { id: string; name: string; description: string | null; isActive: boolean } }) {
  return (
    <ActionForm action={saveCategoryAction} resetOnSuccess={!c}>
      {(s: ActionState) => {
        const e = s.fieldErrors ?? {};
        return (
          <div className="flex flex-wrap items-start gap-2">
            {c && <input type="hidden" name="id" value={c.id} />}
            <div className="min-w-[12rem] flex-1"><Input name="name" aria-label="Category name" placeholder="Category name" defaultValue={c?.name} maxLength={80} />{e.name && <p className="mt-1 text-xs text-red-600">{e.name}</p>}</div>
            <Input name="description" aria-label="Description" placeholder="Description (optional)" defaultValue={c?.description ?? ""} maxLength={300} className="min-w-[12rem] flex-[2]" />
            <label className="flex h-9 items-center gap-1.5 text-sm text-slate-700"><input type="checkbox" name="isActive" defaultChecked={c ? c.isActive : true} /> Active</label>
            <SubmitButton size="sm" variant={c ? "secondary" : "primary"}>{c ? "Save" : "Add category"}</SubmitButton>
          </div>
        );
      }}
    </ActionForm>
  );
}
