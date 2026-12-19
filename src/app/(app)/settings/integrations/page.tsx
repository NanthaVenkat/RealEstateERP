import Link from "next/link";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getMetaView } from "@/lib/services/integrations";
import { PageHeader } from "@/components/page-header";
import { Card, DescList } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/form";
import { fmtDateTime } from "@/lib/format";
import { SettingsSubnav } from "../subnav";
import { EnableControls, MetaConfigForm, RegenerateTokenButton, TestConnectionButton } from "./meta-forms";

export const metadata = { title: "Integrations" };

export default async function IntegrationsPage() {
  const user = await requirePage("settings");
  const canEdit = can(user.role, "settings", "edit");
  const m = await getMetaView();
  const r = m.row;
  return (
    <>
      <PageHeader title="Settings" description="Your account and system preferences. All dates and times are shown in India Standard Time (IST)." />
      <SettingsSubnav active="/settings/integrations" />
      {m.keyMissing && <div className="mb-4"><Alert kind="warning">INTEGRATION_SECRET_KEY is not set on the server, so credentials cannot be stored. Set it as described in docs/OPERATIONS.md and restart.</Alert></div>}
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card title={<span className="flex items-center gap-2">Meta Ads (Facebook &amp; Instagram) <Badge tone={m.enabled ? "green" : "gray"}>{m.enabled ? "On" : "Off"}</Badge></span>}
            action={canEdit && r && <div className="flex items-center gap-2"><TestConnectionButton /><EnableControls enabled={m.enabled} /></div>}>
            <p className="mb-4 text-sm text-slate-600">
              Reads daily spend, impressions, reach, clicks and delivery status for campaigns linked in <Link href="/marketing/meta" className="text-navy-700 hover:underline">Marketing → Meta Ads</Link>, and can turn Lead Ads submissions into enquiries.
              Synced spend replaces manual entries for the same campaign and day, so nothing is counted twice. Nothing is posted to Meta: access is read-only.
            </p>
            <DescList items={[
              ["Ad account", r?.accountName ? `${r.accountName} (act_${m.config.adAccountId})` : m.config.adAccountId ? `act_${m.config.adAccountId}` : "Not set"],
              ["Currency / timezone", r?.currency ? `${r.currency} · ${r.timezone ?? "—"}` : "Known after a connection test"],
              ["Last test", r?.lastTestedAt ? <span key="t"><Badge tone={r.lastTestOk ? "green" : "red"}>{r.lastTestOk ? "Passed" : "Failed"}</Badge> {fmtDateTime(r.lastTestedAt)}</span> : "Not tested"],
              ["Test result", r?.lastTestMessage],
              ["Approval", r?.approvalNote ? `${r.approvalNote}${m.approvedBy ? ` — switched on by ${m.approvedBy}` : ""}${r.approvedAt ? `, ${fmtDateTime(r.approvedAt)}` : ""}` : "Not recorded"],
              ["Lead Ads capture", m.config.leadAds ? `On for page(s) ${m.config.pageIds.join(", ")}` : "Off"],
            ]} />
            {!canEdit && <p className="mt-4 text-xs text-slate-500">Only Super Admins can change integrations.</p>}
          </Card>
          <MetaConfigForm config={m.config} hasAccessToken={m.hasAccessToken} accessTokenHint={m.accessTokenHint} hasAppSecret={m.hasAppSecret} canEdit={canEdit} />
        </div>
        <div className="space-y-6">
          <Card title="Lead Ads webhook setup">
            <ol className="list-decimal space-y-2 pl-4 text-sm text-slate-700">
              <li>In the Meta app, add the <b>Webhooks</b> product, choose <b>Page</b> and subscribe to the <b>leadgen</b> field.</li>
              <li>Callback URL: <code className="break-all rounded bg-slate-100 px-1 text-xs">{m.webhookUrl}</code> (must be reachable over HTTPS).</li>
              <li>Verify token: {m.verifyToken ? <code className="break-all rounded bg-slate-100 px-1 text-xs">{m.verifyToken}</code> : canEdit ? "generated when you first save the settings." : "visible to Super Admins."}</li>
              <li>Subscribe each Page to the app (Graph API <code className="text-xs">POST /&#123;page-id&#125;/subscribed_apps</code>, field leadgen).</li>
            </ol>
            {canEdit && m.verifyToken && <div className="mt-3"><RegenerateTokenButton /></div>}
          </Card>
          <Card title="Permissions the token needs">
            <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700">
              <li><b>ads_read</b>: spend, performance and campaign status.</li>
              <li><b>leads_retrieval</b>, <b>pages_show_list</b>, <b>pages_read_engagement</b>, <b>pages_manage_ads</b>, <b>pages_manage_metadata</b>: Lead Ads only.</li>
            </ul>
            <p className="mt-3 text-xs text-slate-500">Use a Business Manager system-user token so access does not depend on one person&apos;s login. If Meta revokes the token, syncs fail and the alert recipients are notified.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
