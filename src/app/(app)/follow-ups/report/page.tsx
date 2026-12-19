import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { followUpReport } from "@/lib/services/followups";
import { PageHeader } from "@/components/page-header";
import { RangeFilter } from "@/components/range-filter";
import { Card } from "@/components/ui/card";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { EmptyState } from "@/components/empty-state";
import { FollowUpsSubnav } from "../subnav";

export const metadata = { title: "Follow-up report" };
type SP = Record<string, string | undefined>;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

export default async function FollowUpReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePage("followups");
  const sp = await searchParams;
  const { range, rows } = await followUpReport(sp.range ?? "last30", sp.from, sp.to);
  const tot = rows.reduce((a, r) => ({ due: a.due + r.due, completed: a.completed + r.completed, onTime: a.onTime + r.onTime, missed: a.missed + r.missed, cancelled: a.cancelled + r.cancelled, postponed: a.postponed + r.postponed, openNow: a.openNow + r.openNow, overdueNow: a.overdueNow + r.overdueNow }),
    { due: 0, completed: 0, onTime: 0, missed: 0, cancelled: 0, postponed: 0, openNow: 0, overdueNow: 0 });
  const wl = (assignee: string | null, view: string) => `/follow-ups?view=${view}&assignee=${assignee ?? "none"}`;
  return (
    <>
      <PageHeader title="Follow-ups" description="Employee-wise follow-up performance. Period counts use the due date; open and overdue are as of now." />
      <FollowUpsSubnav active="/follow-ups/report" />
      <RangeFilter base="/follow-ups/report" preset={range.preset} from={sp.from} to={sp.to} label={range.label} />
      {rows.length === 0 ? <EmptyState title="No follow-ups in this period" /> : (
        <Card title="Employee-wise follow-up performance" bodyClass="p-0">
          <Table className="rounded-none border-0 shadow-none">
            <THead><tr>
              <Th>Employee</Th><Th className="text-right">Due in period</Th><Th className="text-right">Completed</Th><Th className="text-right">On time</Th><Th className="text-right">Completion</Th>
              <Th className="text-right">Missed</Th><Th className="text-right">Cancelled</Th><Th className="text-right">Postponed</Th><Th className="text-right">Open now</Th><Th className="text-right">Overdue now</Th>
            </tr></THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.assigneeId ?? "none"}>
                  <Td className="font-medium text-navy-900">{r.name}</Td>
                  <Td className="text-right tabular-nums">{r.due}</Td>
                  <Td className="text-right tabular-nums">{r.completed}</Td>
                  <Td className="text-right tabular-nums">{r.onTime}</Td>
                  <Td className="text-right tabular-nums">{pct(r.completed, r.due - r.cancelled)}</Td>
                  <Td className="text-right tabular-nums">{r.missed ? <Link href={wl(r.assigneeId, "missed")} className="text-red-700 hover:underline">{r.missed}</Link> : 0}</Td>
                  <Td className="text-right tabular-nums">{r.cancelled}</Td>
                  <Td className="text-right tabular-nums">{r.postponed}</Td>
                  <Td className="text-right tabular-nums"><Link href={wl(r.assigneeId, "all")} className="text-navy-700 hover:underline">{r.openNow}</Link></Td>
                  <Td className="text-right tabular-nums">{r.overdueNow ? <Link href={wl(r.assigneeId, "overdue")} className="font-medium text-red-700 hover:underline">{r.overdueNow}</Link> : 0}</Td>
                </Tr>
              ))}
              <Tr className="bg-slate-50 font-medium">
                <Td>Total</Td><Td className="text-right tabular-nums">{tot.due}</Td><Td className="text-right tabular-nums">{tot.completed}</Td><Td className="text-right tabular-nums">{tot.onTime}</Td>
                <Td className="text-right tabular-nums">{pct(tot.completed, tot.due - tot.cancelled)}</Td><Td className="text-right tabular-nums">{tot.missed}</Td><Td className="text-right tabular-nums">{tot.cancelled}</Td>
                <Td className="text-right tabular-nums">{tot.postponed}</Td><Td className="text-right tabular-nums">{tot.openNow}</Td><Td className="text-right tabular-nums">{tot.overdueNow}</Td>
              </Tr>
            </TBody>
          </Table>
          <p className="px-4 py-2 text-xs text-slate-500">On time = completed before the end of the IST day it was due (after any postponement). Completion = completed ÷ (due − cancelled).</p>
        </Card>
      )}
    </>
  );
}
