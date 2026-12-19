import "server-only";
import { prisma } from "./db";

export const SETTING_DEFAULTS = {
  organisationName: "Bright Bridge InfoTech Pvt. Ltd.",
  verificationStaleDays: 30,
  agreementExpiryWarningDays: 60,
} as const;
export type SettingKey = keyof typeof SETTING_DEFAULTS;

export async function getSettings(): Promise<{ [K in SettingKey]: (typeof SETTING_DEFAULTS)[K] extends number ? number : string }> {
  const rows = await prisma.setting.findMany();
  const out: Record<string, unknown> = { ...SETTING_DEFAULTS };
  for (const r of rows) if (r.key in SETTING_DEFAULTS) out[r.key] = r.value;
  return out as never;
}
