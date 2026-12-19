import Link from "next/link";
import { cn } from "@/lib/cn";

const TABS = [["Visits", "/site-visits"], ["Visit report", "/site-visits/report"]] as const;
export function VisitsSubnav({ active }: { active: (typeof TABS)[number][1] }) {
  return (
    <nav className="-mt-2 mb-5 flex gap-1 overflow-x-auto border-b border-slate-200" aria-label="Site visit sections">
      {TABS.map(([label, href]) => (
        <Link key={href} href={href} aria-current={active === href ? "page" : undefined}
          className={cn("whitespace-nowrap border-b-2 px-3 py-2 text-sm", active === href ? "border-accent-500 font-medium text-navy-900" : "border-transparent text-slate-500 hover:text-navy-700")}>{label}</Link>
      ))}
    </nav>
  );
}
