import Link from "next/link";
import { cn } from "@/lib/cn";
import type { ComponentProps } from "react";

const variants = {
  primary: "bg-navy-800 text-white hover:bg-navy-900 shadow-sm",
  accent: "bg-accent-500 text-white hover:bg-accent-600 shadow-sm",
  secondary: "bg-white text-navy-800 border border-slate-300 hover:bg-slate-50",
  ghost: "text-navy-700 hover:bg-navy-50",
  danger: "bg-red-600 text-white hover:bg-red-700 shadow-sm",
};
const sizes = { sm: "h-8 px-3 text-xs", md: "h-9 px-4 text-sm", lg: "h-10 px-5 text-sm" };
type Common = { variant?: keyof typeof variants; size?: keyof typeof sizes };

export const buttonClass = (variant: keyof typeof variants = "primary", size: keyof typeof sizes = "md", extra?: string) =>
  cn(
    "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-400 focus-visible:ring-offset-1 disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap",
    variants[variant],
    sizes[size],
    extra,
  );

export function Button({ variant, size, className, ...p }: ComponentProps<"button"> & Common) {
  return <button className={buttonClass(variant, size, className)} {...p} />;
}
export function LinkButton({ variant, size, className, ...p }: ComponentProps<typeof Link> & Common) {
  return <Link className={buttonClass(variant, size, className)} {...p} />;
}
