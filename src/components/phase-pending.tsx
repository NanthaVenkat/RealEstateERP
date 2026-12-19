import { CalendarClock } from "lucide-react";
import { PageHeader } from "./page-header";

export function PhasePending({ title, phase, scope }: { title: string; phase: string; scope: string[] }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="rounded-lg border border-dashed border-navy-200 bg-white p-8">
        <div className="flex items-start gap-4">
          <div className="rounded-full bg-accent-50 p-3 text-accent-600"><CalendarClock className="h-6 w-6" /></div>
          <div>
            <p className="text-sm font-semibold text-navy-950">Scheduled for Phase {phase}</p>
            <p className="mt-1 text-sm text-slate-500">This module is not live yet. It will include:</p>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">{scope.map((s) => <li key={s}>{s}</li>)}</ul>
          </div>
        </div>
      </div>
    </>
  );
}
