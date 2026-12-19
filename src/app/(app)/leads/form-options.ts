import "server-only";
import { campaignOptions } from "@/lib/services/campaigns";
import { developerOptions } from "@/lib/services/developers";
import { projectOptions } from "@/lib/services/projects";
import { userOptions } from "@/lib/services/users";
import type { LeadFormOptions } from "./lead-form";

export async function leadFormOptions(): Promise<LeadFormOptions> {
  const [projects, developers, campaigns, users] = await Promise.all([projectOptions(), developerOptions(), campaignOptions(), userOptions()]);
  return {
    projects: projects.map((p) => ({ id: p.id, name: p.name, developerId: p.developerId })),
    developers: developers.map((d) => ({ id: d.id, name: d.companyName })),
    campaigns: campaigns.map((c) => ({ id: c.id, name: `${c.code} · ${c.name}`, platform: c.platform })),
    users,
  };
}
