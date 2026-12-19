"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import * as Icons from "lucide-react";
import { Building2, Menu, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { NavItem } from "@/lib/nav";

export function Sidebar({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

  const nav = (
    <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4" aria-label="Main">
      {items.map((it) => {
        const Icon = (Icons as unknown as Record<string, Icons.LucideIcon>)[it.icon] ?? Icons.Circle;
        const active = isActive(it.href);
        return (
          <Link key={it.href} href={it.href} onClick={() => setOpen(false)}
            className={cn("group flex items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium transition-colors",
              active ? "bg-white/10 text-white" : "text-navy-200 hover:bg-white/5 hover:text-white")}>
            <span className={cn("absolute left-0 h-5 w-1 rounded-r bg-accent-500 transition-opacity", active ? "opacity-100" : "opacity-0")} />
            <Icon className={cn("h-4 w-4 shrink-0", active ? "text-accent-400" : "text-navy-300 group-hover:text-white")} />
            <span className="flex-1 truncate">{it.label}</span>
            {it.phase && <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-normal text-navy-300">P{it.phase === "Final" ? "F" : it.phase}</span>}
          </Link>
        );
      })}
    </nav>
  );

  const brand = (
    <div className="flex h-16 items-center gap-2.5 border-b border-white/10 px-5">
      <div className="rounded-md bg-accent-500 p-1.5 text-white"><Building2 className="h-5 w-5" /></div>
      <div className="leading-tight">
        <p className="text-sm font-semibold text-white">BBIT Partner ERP</p>
        <p className="text-[11px] text-navy-300">Bright Bridge InfoTech</p>
      </div>
    </div>
  );

  return (
    <>
      <button className="fixed left-3 top-3 z-40 rounded-md bg-navy-900 p-2 text-white lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
        <Menu className="h-5 w-5" />
      </button>
      <aside className="relative hidden w-64 shrink-0 flex-col bg-navy-900 lg:flex">{brand}{nav}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-navy-950/50" onClick={() => setOpen(false)} />
          <aside className="relative flex h-full w-72 flex-col bg-navy-900">
            <button className="absolute right-3 top-4 text-navy-200" onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
            {brand}{nav}
          </aside>
        </div>
      )}
    </>
  );
}
