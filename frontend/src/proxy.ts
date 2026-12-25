import { type NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE = "patchguard_token";
const DEFAULT_API_URL = "http://localhost:4000";

/**
 * Forwards /api to the backend and sends visitors without a session to sign in.
 * This only checks that a cookie exists. The API verifies it on every request.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    const target = new URL(process.env.API_URL || DEFAULT_API_URL);
    target.pathname = pathname;
    target.search = search;
    return NextResponse.rewrite(target);
  }

  if (!request.cookies.has(SESSION_COOKIE)) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = new URLSearchParams({ next: `${pathname}${search}` }).toString();
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/api/:path*",
    "/dashboard/:path*",
    "/repositories/:path*",
    "/pull-requests/:path*",
    "/reviews/:path*",
    "/settings/:path*",
  ],
};
