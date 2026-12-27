import { type NextRequest, NextResponse } from "next/server";
import { contentSecurityPolicy, NONCE_HEADER } from "@/lib/content-security-policy";
import { SESSION_COOKIE } from "@/lib/session";

const DEFAULT_API_URL = "http://localhost:4000";
const NEEDS_SESSION = /^\/(dashboard|repositories|pull-requests|reviews|analytics|evaluations|settings)(\/|$)/;

/**
 * Forwards /api to the backend, sends visitors without a session to sign in, and tells the
 * browser which scripts may run. This only checks that a cookie exists. The API verifies it on
 * every request.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    const target = new URL(process.env.API_URL || DEFAULT_API_URL);
    target.pathname = pathname;
    target.search = search;
    return NextResponse.rewrite(target);
  }

  if (NEEDS_SESSION.test(pathname) && !request.cookies.has(SESSION_COOKIE)) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = new URLSearchParams({ next: `${pathname}${search}` }).toString();
    return NextResponse.redirect(login);
  }

  // Next.js reads the nonce from the request and puts it on its own scripts.
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(nonce, process.env.NODE_ENV === "development");
  const headers = new Headers(request.headers);
  headers.set(NONCE_HEADER, nonce);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
