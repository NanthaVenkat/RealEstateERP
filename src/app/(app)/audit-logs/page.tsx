import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { ExportLink } from "@/components/export-link";
import { fmtDateTime } from "@/lib/format";

export const metadata = { title: "Audit Logs" };
type SP = Record<string, string | undefined>;

const ENTITY_HREF: Record<string, string> = { Developer: "/developers/", Project: "/projects/", Unit: "/inventory/", CommissionRule: "/commission/", User: "/users/", Campaign: "/marketing/", Lead: "/leads/", Customer: "/leads/customers/", ImportBatch: "/leads/import/" };
const tone = (a: string) => (a.includes("FAIL") || a.includes("DENIED") ? "red" : a === "CREATE" ? "green" : a.includes("ARCHIVE") || a === "DEACTIVATE" ? "amber" : a === "LOGIN" || a === "LOGOUT" ? "gray" : "blue");

export default async function AuditLogsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePage("auditLogs");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const where: Prisma.AuditLogWhereInput = {};
  if (sp.entity) where.entity = sp.entity;
  if (sp.action) where.action = sp.action;
  if (sp.actor) where.actorId = sp.actor;
  if (sp.q) where.summary = { contains: sp.q, mode: "insensitive" };
  if (sp.from || sp.to) where.at = { ...(sp.from ? { gte: new Date(`${sp.from}T00:00:00+05:30`) } : {}), ...(sp.to ? { lte: new Date(`${sp.to}T23:59:59.999+05:30`) } : {}) };
  const [rows, total, entities, actions, users] = await Promise.all([
    prisma.auditLog.findMany({ where, include: { actor: { select: { name: true } } }, orderBy: { at: "desc" }, skip, take }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ distinct: ["entity"], select: { entity: true }, orderBy: { entity: "asc" } }),
    prisma.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" } }),
    prisma.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <>
      <PageHeader title="Audit Logs" description="Append-only record of sign-ins, changes, exports and denied access. Visible to Super Admins only." actions={<ExportLink report="audit" sp={sp} />} />
      <FilterBar base="/audit-logs" q={sp.q} placeholder="Search summary" hasFilters={Object.entries(sp).some(([k, v]) => k !== "page" && v)}>
        <FilterSelect name="entity" value={sp.entity} all="All entities" options={entities.map((e) => ({ value: e.entity, label: e.entity }))} />
        <FilterSelect name="action" value={sp.action} all="All actions" options={actions.map((e) => ({ value: e.action, label: e.action }))} />
        <FilterSelect name="actor" value={sp.actor} all="All users" options={users.map((u) => ({ value: u.id, label: u.name }))} />
        <input type="date" name="from" defaultValue={sp.from} aria-label="From date" className="h-9 rounded-md border border-slate-300 px-2 text-sm" />
        <input type="date" name="to" defaultValue={sp.to} aria-label="To date" className="h-9 rounded-md border border-slate-300 px-2 text-sm" />
      </FilterBar>
      {rows.length === 0 ? <EmptyState title="No audit entries match" /> : (
        <Table>
          <THead><tr><Th>When</Th><Th>User</Th><Th>Action</Th><Th>Entity</Th><Th>Summary</Th><Th>IP</Th></tr></THead>
          <TBody>
            {rows.map((a) => (
              <Tr key={a.id}>
                <Td className="whitespace-nowrap text-xs text-slate-500">{fmtDateTime(a.at)}</Td>
                <Td className="whitespace-nowrap">{a.actor?.name ?? "System"}</Td>
                <Td><Badge tone={tone(a.action) as never}>{a.action}</Badge></Td>
                <Td className="whitespace-nowrap text-xs">{a.entityId && ENTITY_HREF[a.entity] ? <Link className="text-navy-700 hover:underline" href={`${ENTITY_HREF[a.entity]}${a.entityId}`}>{a.entity}</Link> : a.entity}</Td>
                <Td className="max-w-xl">
                  <p className="text-sm">{a.summary}</p>
                  {(a.before || a.after) && (
                    <details className="mt-1 text-xs text-slate-500"><summary className="cursor-pointer">Details</summary>
                      <pre className="mt-1 max-h-60 overflow-auto rounded bg-slate-50 p-2 text-[11px]">{JSON.stringify({ before: a.before ?? undefined, after: a.after ?? undefined }, null, 2)}</pre>
                    </details>
                  )}
                </Td>
                <Td className="text-xs text-slate-400">{a.ip ?? "—"}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination base="/audit-logs" sp={sp} total={total} page={page} />
    </>
  );
}
