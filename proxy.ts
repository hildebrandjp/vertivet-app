import { type NextRequest, NextResponse } from "next/server";
import { ROUTES } from "./app/shared/config/routes";
import {
  LEGACY_SESSION_COOKIE,
  PORTAL_SESSION_COOKIES,
} from "./app/shared/config/session";

/**
 * Optimistic auth gate: send visitors without a session cookie to the
 * login page before any rendering happens. It only checks that the cookie
 * exists; the Data Access Layer (verifySession) does the real check.
 */
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === ROUTES.clinicalLogin) return NextResponse.next();
  const clinical =
    path === ROUTES.clinicalDashboard ||
    path.startsWith(`${ROUTES.clinicalDashboard}/`);
  const { name } = PORTAL_SESSION_COOKIES[clinical ? "clinic" : "owner"];
  if (request.cookies.has(name) || request.cookies.has(LEGACY_SESSION_COOKIE)) {
    return NextResponse.next();
  }
  const login = clinical ? ROUTES.clinicalLogin : ROUTES.login;
  return NextResponse.redirect(new URL(login, request.url));
}

// Signed-in areas. Matchers must be literals; keep in sync with ROUTES.
export const config = {
  matcher: [
    "/clinic/:path*",
    "/dashboard/:path*",
    "/pets/:path*",
    "/appointments/:path*",
    "/medical-records/:path*",
    "/settings/:path*",
  ],
};
