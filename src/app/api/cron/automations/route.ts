import { NextResponse } from "next/server";
import { runAutomations } from "@/lib/services/automation";
import { safeEqual } from "@/lib/secrets";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * For an external scheduler (system cron) instead of, or as well as, the built-in one:
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" $APP_URL/api/cron/automations
 * Disabled unless CRON_SECRET is set (at least 32 characters).
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return new NextResponse("Not found", { status: 404 });
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${secret}`)) return new NextResponse("Unauthorized", { status: 401 });
  const r = await runAutomations("SCHEDULED");
  return NextResponse.json({ skipped: r.skipped, runs: r.runs.map((x) => ({ rule: x.rule, status: x.status, actions: x.actions, summary: x.summary, error: x.error })) });
}
