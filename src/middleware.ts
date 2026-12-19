import { NextResponse, type NextRequest } from "next/server";

// Convenience redirect only. Real authorisation happens server-side in every page, action and route.
// Webhook and cron endpoints authenticate themselves (signature / bearer secret), not with a session.
const PUBLIC = ["/login", "/forgot-password", "/reset-password", "/api/webhooks/", "/api/cron/"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSession = req.cookies.has("bbit_session");
  if (!hasSession && !PUBLIC.some((p) => pathname.startsWith(p))) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|api/health).*)"] };
