import Link from "next/link";
import { BarChart3, ChevronRight } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { REPORTS, REPORT_GROUPS } from "@/lib/reports/registry";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Reports & Analytics" };

export default async function ReportsPage() {
  await requirePage("reports");
  return (
    <>
      <PageHeader title="Reports & Analytics" description="Seventeen reports built from live records. Each has filters, sortable columns, drill-down links to the underlying records, and Excel and PDF downloads."
        actions={<Link href="/reports/analytics" className="inline-flex h-9 items-center gap-2 rounded-md bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800"><BarChart3 className="h-4 w-4" />Analytics overview</Link>} />
      <div className="grid gap-5 lg:grid-cols-2">
        {REPORT_GROUPS.map((g) => (
          <section key={g} className="rounded-lg border border-slate-200 bg-white shadow-card">
            <h2 className="border-b border-slate-100 px-5 py-3 text-sm font-semibold text-navy-900">{g}</h2>
            <ul className="divide-y divide-slate-100">
              {REPORTS.filter((r) => r.group === g).map((r) => (
                <li key={r.key}>
                  <Link href={`/reports/${r.key}`} className="group flex items-start gap-3 px-5 py-3 hover:bg-slate-50">
                    <BarChart3 className="mt-0.5 h-4 w-4 shrink-0 text-navy-500" />
                    <span className="flex-1"><span className="block text-sm font-medium text-navy-900 group-hover:underline">{r.title}</span><span className="block text-xs text-slate-500">{r.description}</span></span>
                    <ChevronRight className="mt-0.5 h-4 w-4 text-slate-300 group-hover:text-accent-500" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
