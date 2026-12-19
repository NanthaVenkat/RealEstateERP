import { NextResponse } from "next/server";
import { receiveMetaWebhook, verifyMetaSignature, verifyMetaSubscription } from "@/lib/services/meta-ads";

export const dynamic = "force-dynamic";

/** Meta calls this once when the webhook is registered: echo the challenge only if the verify token matches. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const ok = await verifyMetaSubscription(u.searchParams.get("hub.mode"), u.searchParams.get("hub.verify_token"));
  if (!ok) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(u.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
}

/**
 * Lead Ads notifications. The body is accepted only with a valid X-Hub-Signature-256 from the configured app secret.
 * Each lead is stored before processing, and the endpoint answers 200 even if processing fails (the event is retried
 * by the automation safety net), so Meta does not disable the subscription.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 1_000_000) return new NextResponse("Payload too large", { status: 413 });
  if (!(await verifyMetaSignature(raw, req.headers.get("x-hub-signature-256")))) return new NextResponse("Invalid signature", { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return new NextResponse("Invalid JSON", { status: 400 }); }
  try {
    const r = await receiveMetaWebhook(body as never);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("Meta webhook processing failed", e);
    return NextResponse.json({ ok: true, deferred: true });
  }
}
