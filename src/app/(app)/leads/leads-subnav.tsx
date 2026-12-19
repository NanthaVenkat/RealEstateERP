import Link from "next/link";
import { cn } from "@/lib/cn";

const TABS = [["Leads", "/leads"], ["Customers", "/leads/customers"], ["Import", "/leads/import"], ["Duplicate review", "/leads/duplicates"]] as const;

export function LeadsSubnav({ active, openDuplicates }: { active: (typeof TABS)[number][1]; openDuplicates?: number }) {
  return (
    <nav className="-mt-2 mb-5 flex gap-1 overflow-x-auto border-b border-slate-200" aria-label="CRM sections">
      {TABS.map(([label, href]) => (
        <Link key={href} href={href} aria-current={active === href ? "page" : undefined}
          className={cn("whitespace-nowrap border-b-2 px-3 py-2 text-sm", active === href ? "border-accent-500 font-medium text-navy-900" : "border-transparent text-slate-500 hover:text-navy-700")}>
          {label}{href === "/leads/duplicates" && openDuplicates ? <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[11px] text-amber-800">{openDuplicates}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
