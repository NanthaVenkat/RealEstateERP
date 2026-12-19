import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can, ROLE_LABEL } from "@/lib/rbac";
import { listUsers } from "@/lib/services/users";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Pagination, pageParams } from "@/components/pagination";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { fmtDateTime } from "@/lib/format";

export const metadata = { title: "User Management" };
type SP = Record<string, string | undefined>;

export default async function UsersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("users");
  const sp = await searchParams;
  const { page, skip, take } = pageParams(sp);
  const { rows, total } = await listUsers({ q: sp.q, role: sp.role, status: sp.status, skip, take });
  return (
    <>
      <PageHeader title="User Management" description="Super Admin and Admin accounts. Both roles see organisation-wide data."
        actions={can(user.role, "users", "create") && <LinkButton href="/users/new" variant="accent"><Plus className="h-4 w-4" />New user</LinkButton>} />
      <FilterBar base="/users" q={sp.q} placeholder="Search name or email" hasFilters={!!(sp.q || sp.role || sp.status)}>
        <FilterSelect name="role" value={sp.role} all="All roles" options={[{ value: "SUPER_ADMIN", label: "Super Admin" }, { value: "ADMIN", label: "Admin" }]} />
        <FilterSelect name="status" value={sp.status} all="All statuses" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} />
      </FilterBar>
      {rows.length === 0 ? <EmptyState title="No users match these filters" /> : (
        <Table>
          <THead><tr><Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Status</Th><Th>Last sign-in</Th></tr></THead>
          <TBody>
            {rows.map((u) => (
              <Tr key={u.id}>
                <Td><Link href={`/users/${u.id}`} className="font-medium text-navy-800 hover:underline">{u.name}</Link>{u.designation && <p className="text-xs text-slate-500">{u.designation}</p>}</Td>
                <Td>{u.email}</Td>
                <Td><StatusBadge value={u.role} label={ROLE_LABEL[u.role]} /></Td>
                <Td>{u.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}{u.lockedUntil && u.lockedUntil > new Date() && <Badge tone="red" className="ml-1">Locked</Badge>}</Td>
                <Td className="text-xs text-slate-500">{fmtDateTime(u.lastLoginAt)}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination base="/users" sp={sp} total={total} page={page} />
    </>
  );
}
