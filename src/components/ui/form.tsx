import { cn } from "@/lib/cn";
import type { ComponentProps, ReactNode } from "react";

const base =
  "w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-500 focus:outline-none focus:ring-2 focus:ring-navy-100 disabled:bg-slate-50 disabled:text-slate-500";

export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cn(base, "h-9", className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => (
  <textarea className={cn(base, "py-2 min-h-[80px]", className)} {...p} />
);
export const Select = ({ className, children, ...p }: ComponentProps<"select">) => (
  <select className={cn(base, "h-9 pr-8", className)} {...p}>
    {children}
  </select>
);

export function Field({
  label, name, required, error, hint, children, className,
}: { label: string; name?: string; required?: boolean; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1", className)}>
      <label htmlFor={name} className="block text-xs font-medium text-slate-700">
        {label} {required && <span className="text-accent-600">*</span>}
      </label>
      {children}
      {error ? <p className="text-xs text-red-600">{error}</p> : hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-card">
      <h3 className="text-sm font-semibold text-navy-900">{title}</h3>
      {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

export function Alert({ kind = "error", children }: { kind?: "error" | "success" | "info" | "warning"; children: ReactNode }) {
  const c = {
    error: "border-red-200 bg-red-50 text-red-800",
    success: "border-emerald-200 bg-emerald-50 text-emerald-800",
    info: "border-navy-200 bg-navy-50 text-navy-800",
    warning: "border-amber-200 bg-amber-50 text-amber-900",
  }[kind];
  return <div role={kind === "error" ? "alert" : "status"} className={cn("rounded-md border px-3 py-2 text-sm", c)}>{children}</div>;
}
