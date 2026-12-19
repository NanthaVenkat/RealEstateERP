import { Download } from "lucide-react";
import { buttonClass } from "./ui/button";

export function ExportLink({ report, sp }: { report: string; sp: Record<string, string | undefined> }) {
  const q = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "page") as [string, string][]).toString();
  return (
    <a href={`/api/export/${report}${q ? `?${q}` : ""}`} className={buttonClass("secondary")}>
      <Download className="h-4 w-4" />Export Excel
    </a>
  );
}

/** Excel + PDF download of a report from the Reports registry, with the current filters. */
export function ReportExport({ report, sp }: { report: string; sp: Record<string, string | undefined> }) {
  const q = (format: string) => new URLSearchParams([...Object.entries(sp).filter(([k, v]) => v && k !== "page"), ["format", format]] as [string, string][]).toString();
  return (
    <>
      <a href={`/api/reports/${report}?${q("xlsx")}`} className={buttonClass("secondary")}><Download className="h-4 w-4" />Excel</a>
      <a href={`/api/reports/${report}?${q("pdf")}`} className={buttonClass("secondary")}><Download className="h-4 w-4" />PDF</a>
    </>
  );
}
