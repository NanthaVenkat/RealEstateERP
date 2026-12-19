import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";

export const PAGE_SIZE = 25;

export function pageParams(sp: Record<string, string | string[] | undefined>) {
  const page = Math.max(1, Number(sp.page) || 1);
  return { page, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE };
}

function hrefFor(base: string, sp: Record<string, string | string[] | undefined>, page: number) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v && k !== "page") q.set(k, v);
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

export function Pagination({ base, sp, total, page }: { base: string; sp: Record<string, string | string[] | undefined>; total: number; page: number }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, page * PAGE_SIZE);
  const btn = "inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50";
  return (
    <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
      <span>{total === 0 ? "No records" : `Showing ${from}–${to} of ${total}`}</span>
      <div className="flex items-center gap-2">
        {page > 1 ? <Link className={btn} href={hrefFor(base, sp, page - 1)}><ChevronLeft className="h-3.5 w-3.5" />Prev</Link> : <span className={cn(btn, "opacity-40")}><ChevronLeft className="h-3.5 w-3.5" />Prev</span>}
        <span>Page {page} of {pages}</span>
        {page < pages ? <Link className={btn} href={hrefFor(base, sp, page + 1)}>Next<ChevronRight className="h-3.5 w-3.5" /></Link> : <span className={cn(btn, "opacity-40")}>Next<ChevronRight className="h-3.5 w-3.5" /></span>}
      </div>
    </div>
  );
}
