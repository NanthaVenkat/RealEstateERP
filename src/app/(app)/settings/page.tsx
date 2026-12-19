import { requirePage } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/page-header";
import { SettingsForms } from "./settings-forms";
import { SettingsSubnav } from "./subnav";

export const metadata = { title: "Settings" };
export default async function SettingsPage() {
  const user = await requirePage("settings");
  return (
    <>
      <PageHeader title="Settings" description="Your account and system preferences. All dates and times are shown in India Standard Time (IST)." />
      <SettingsSubnav active="/settings" />
      <SettingsForms settings={await getSettings()} canEdit={can(user.role, "settings", "edit")} />
    </>
  );
}
