import { notFound } from "next/navigation";
import { requirePage } from "@/lib/auth";
import { can, ROLE_LABEL } from "@/lib/rbac";
import { getUser } from "@/lib/services/users";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/form";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, DescList } from "@/components/ui/card";
import { fmtDateTime } from "@/lib/format";
import { UserForm } from "../user-form";
import { updateUserAction } from "../actions";
import { UserAdminActions } from "./user-admin-actions";

export default async function UserDetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePage("users");
  const { id } = await params;
  const u = await getUser(id).catch(() => null);
  if (!u) notFound();
  const canEdit = can(me.role, "users", "edit");
  return (
    <>
      <PageHeader title={u.name} crumbs={[["Users", "/users"], [u.name]]}
        description={<span className="flex items-center gap-2"><StatusBadge value={u.role} label={ROLE_LABEL[u.role]} />{u.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</span>}
        actions={canEdit && <UserAdminActions id={u.id} active={u.isActive} self={u.id === me.id} />} />
      {!u.lastLoginAt && u.isActive && <div className="mb-4"><Alert kind="info">This user has not signed in yet. Share the initial password securely and ask them to change it from Settings.</Alert></div>}
      <div className="space-y-4">
        <UserForm action={updateUserAction} user={u} canEdit={canEdit} />
        <Card title="Activity">
          <DescList items={[["Last sign-in", fmtDateTime(u.lastLoginAt)], ["Created", fmtDateTime(u.createdAt)], ["Created by", u.createdBy?.name ?? "System"], ["Last updated", fmtDateTime(u.updatedAt)]]} />
        </Card>
      </div>
    </>
  );
}
