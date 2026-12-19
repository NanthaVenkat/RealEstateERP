import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { listTemplates } from "@/lib/services/communications";
import { TEMPLATE_CATEGORY_LABEL } from "@/lib/lead-vocab";
import { PageHeader } from "@/components/page-header";
import { LinkButton } from "@/components/ui/button";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { fmtDateTime } from "@/lib/format";
import { FollowUpsSubnav } from "../subnav";

export const metadata = { title: "WhatsApp templates" };

export default async function TemplatesPage() {
  const user = await requirePage("followups");
  const rows = await listTemplates();
  const canCreate = can(user.role, "followups", "create");
  return (
    <>
      <PageHeader title="Follow-ups" description="Approved WhatsApp message templates. Messages are sent by hand (wa.me) and recorded on the customer's timeline; no WhatsApp API is used in this phase."
        actions={canCreate && <LinkButton href="/follow-ups/templates/new" variant="accent"><Plus className="h-4 w-4" />New template</LinkButton>} />
      <FollowUpsSubnav active="/follow-ups/templates" />
      {rows.length === 0 ? (
        <EmptyState title="No templates yet" description="Add the approved wording your team uses for introductions, project details, visit reminders and follow-ups."
          action={canCreate && <LinkButton href="/follow-ups/templates/new" variant="accent">New template</LinkButton>} />
      ) : (
        <Table>
          <THead><tr><Th>Template</Th><Th>Category</Th><Th>Language</Th><Th>Status</Th><Th className="text-right">Times used</Th><Th>Last updated</Th></tr></THead>
          <TBody>
            {rows.map((t) => (
              <Tr key={t.id}>
                <Td><Link href={`/follow-ups/templates/${t.id}`} className="font-medium text-navy-700 hover:underline">{t.name}</Link><p className="line-clamp-1 max-w-md text-xs text-slate-500">{t.body}</p></Td>
                <Td className="text-xs">{TEMPLATE_CATEGORY_LABEL[t.category]}</Td>
                <Td className="text-xs">{t.language}</Td>
                <Td>{t.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                <Td className="text-right tabular-nums">{t._count.activities ? <Link href={`/follow-ups/communications?range=all&template=${t.id}`} className="text-navy-700 hover:underline">{t._count.activities}</Link> : 0}</Td>
                <Td className="text-xs">{fmtDateTime(t.updatedAt)}{t.updatedBy ? ` · ${t.updatedBy.name}` : ""}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
