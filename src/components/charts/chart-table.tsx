import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
/** Accessible table alternative for a chart ("View as table"). */
export function ChartTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-slate-500 hover:text-navy-700">View as table</summary>
      <Table className="mt-2">
        <THead><tr>{head.map((h, i) => <Th key={h} className={i ? "text-right" : ""}>{h}</Th>)}</tr></THead>
        <TBody>{rows.map((r, i) => <Tr key={i}>{r.map((c, j) => <Td key={j} className={j ? "text-right tabular-nums" : ""}>{c}</Td>)}</Tr>)}</TBody>
      </Table>
    </details>
  );
}
