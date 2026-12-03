import "server-only";
import { cookies } from "next/headers";
import {
  LEGACY_SESSION_COOKIE,
  PORTAL_SESSION_COOKIES,
  type Portal,
  REMEMBER_ME_DAYS,
} from "../config/session";

import { apiRequest } from "./api-client";
import { isDemoMode, isLocalPortalBackend } from "./env";

const SECONDS_PER_DAY = 60 * 60 * 24;

export async function getSessionToken(portal: Portal): Promise<string | null> {
  const jar = await cookies();
  return (
    jar.get(PORTAL_SESSION_COOKIES[portal].name)?.value ??
    jar.get(LEGACY_SESSION_COOKIE)?.value ??
    null
  );
}

export async function createSession(
  portal: Portal,
  token: string,
  { remember }: { remember: boolean },
): Promise<void> {
  const { name, path } = PORTAL_SESSION_COOKIES[portal];
  (await cookies()).set(name, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path,
    maxAge: remember ? REMEMBER_ME_DAYS * SECONDS_PER_DAY : undefined,
  });
}

export async function deleteSession(portal: Portal): Promise<void> {
  if (isLocalPortalBackend() && !isDemoMode()) {
    const token = await getSessionToken(portal);
    if (token) await apiRequest("/auth/logout", { method: "POST", token });
  }
  const jar = await cookies();
  const { name, path } = PORTAL_SESSION_COOKIES[portal];
  jar.set(name, "", { path, maxAge: 0 });
  // A legacy cookie could otherwise restore the session after logout.
  if (jar.has(LEGACY_SESSION_COOKIE)) jar.delete(LEGACY_SESSION_COOKIE);
}
