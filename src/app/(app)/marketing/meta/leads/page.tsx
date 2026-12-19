import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { loadMeta } from "@/lib/services/integrations";
import { listLeadEvents, type MetaLead } from "@/lib/services/meta-ads";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/form";
import { StatusBadge } from "@/components/ui/badge";
import { Table, TBody, THead, Td, Th, Tr } from "@/components/ui/table";
import { Pagination, pageParams } from "@/components/pagination";
import { ViewTabs } from "../../../follow-ups/subnav";
import { EmptyState } from "@/components/empty-state";
import { fmtDateTime } from "@/lib/format";
import { DismissButton, FetchLeadsForm, RetryButton } from "../meta-forms";

export const metadata = { title: "Meta Lead Ads" };
type SP = Record<string, string | undefined>;

const VIEWS = [["all", "All"], ["PROCESSED", "Captured"], ["FAILED", "Need attention"], ["IGNORED", "Dismissed"], ["RECEIVED", "Waiting"]] as const;

/** Show a lead's name and phone only to people who may see leads; never put them in a URL. */
function who(data: unknown) {
  const d = data as MetaLead | null;
  const f = new Map((d?.field_data ?? []).map((x) => [x.name, (x.values ?? []).join(", ")]));
  const name = f.get("full_name") || [f.get("first_name"), f.get("last_name")].filter(Boolean).join(" ");
  return { name: name || "—", phone: f.get("phone_number") || "—", form: d?.form_id, campaign: d?.campaign_name, at: d?.created_time };
}

export default async function MetaLeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePage("leads");
  const canCapture = can(user.role, "leads", "create");
  const sp = await searchParams;
  const view = VIEWS.some(([k]) => k === sp.view) ? sp.view! : "all";
  const { page, skip, take } = pageParams(sp);
  const [m, ev] = await Promise.all([loadMeta(), listLeadEvents(view, skip, take)]);
  const on = !!m.row?.enabled && m.config.leadAds;
  const total = Object.values(ev.counts).reduce((a, b) => a + b, 0);
  return (
    <>
      <PageHeader title="Meta Lead Ads" crumbs={[["Marketing & Campaigns", "/marketing"], ["Meta Ads", "/marketing/meta"], ["Lead Ads"]]}
        description="Every lead-form submission received from Meta, and what happened to it. Captured leads go through the same duplicate checks as manual entries." />
      {!on && <div className="mb-5"><Alert kind="info">Lead Ads capture is switched off. A Super Admin can switch it on in Settings → Integrations.</Alert></div>}
      <ViewTabs base="/marketing/meta/leads" sp={sp} views={VIEWS} active={view} counts={{ ...ev.counts, all: total }} tone={{ FAILED: "bg-red-100 text-red-700" }} />
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <Card bodyClass="p-0">
          {ev.rows.length === 0 ? <div className="p-4"><EmptyState title="No lead notifications" description={on ? "New submissions appear here within seconds." : undefined} /></div> : (
            <Table>
              <THead><Tr><Th>Received</Th><Th>Name / phone</Th><Th>Form / campaign</Th><Th>Status</Th><Th>Result</Th><Th /></Tr></THead>
              <TBody>
                {ev.rows.map((e) => {
                  const w = who(e.data);
                  return (
                    <Tr key={e.id}>
                      <Td className="whitespace-nowrap">{fmtDateTime(w.at ?? e.receivedAt)}<p className="text-[11px] text-slate-400">Meta lead {e.externalId}</p></Td>
                      <Td>{w.name}<p className="text-xs text-slate-500">{w.phone}</p></Td>
                      <Td className="text-xs">{w.form ? `Form ${w.form}` : "—"}{w.campaign ? <p className="text-slate-500">{w.campaign}</p> : null}</Td>
                      <Td><StatusBadge value={e.status} label={e.status === "PROCESSED" ? "Captured" : e.status === "FAILED" ? "Needs attention" : e.status === "IGNORED" ? "Dismissed" : "Waiting"} />{e.attempts > 1 && <p className="text-[11px] text-slate-400">{e.attempts} attempts</p>}</Td>
                      <Td className="max-w-sm text-xs">
                        {e.lead ? <Link href={`/leads/${e.lead.id}`} className="text-navy-700 hover:underline">{e.lead.code} · {e.lead.customer.name}</Link> : null}
                        <p className={e.status === "FAILED" ? "text-red-700" : "text-slate-600"}>{e.error ?? e.result}</p>
                      </Td>
                      <Td className="whitespace-nowrap">{canCapture && (e.status === "FAILED" || e.status === "RECEIVED") && <div className="flex gap-1"><RetryButton id={e.id} /><DismissButton id={e.id} /></div>}</Td>
                    </Tr>
                  );
                })}
              </TBody>
            </Table>
          )}
          <div className="p-4"><Pagination base="/marketing/meta/leads" sp={sp} total={ev.total} page={page} /></div>
        </Card>
        <div className="space-y-6">
          <Card title="Fetch missed leads">
            {on && canCapture ? <FetchLeadsForm /> : <p className="text-sm text-slate-600">Available when Lead Ads capture is on.</p>}
            <p className="mt-3 text-xs text-slate-500">Reads recent submissions from each page&apos;s lead forms. Leads already captured are recognised by their Meta lead ID and never duplicated. The safety-net automation does this daily for the last two days.</p>
          </Card>
          <Card title="How leads are captured">
            <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700">
              <li>Source is Facebook or Instagram (from the form&apos;s platform); the campaign is matched by its Meta ID.</li>
              <li>If the campaign promotes one project, the enquiry gets that project.</li>
              <li>A customer with an open enquiry for the same project gets a &quot;repeat enquiry&quot; note on it instead of a duplicate.</li>
              <li>Extra form answers are kept as a note on the lead.</li>
              <li>Auto-assign and first-call rules apply, if switched on.</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
