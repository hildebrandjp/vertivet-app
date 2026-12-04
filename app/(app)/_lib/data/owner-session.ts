import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { ROUTES } from "@/app/shared/config/routes";
import {
  getPortalSession,
  portalApiRequest,
} from "@/app/shared/server/portal-session";

/** Verify the owner session for a Server Action or server data read. */
export async function requireOwnerSession() {
  const session = await getPortalSession("owner");
  if (session?.portal !== "owner") redirect(ROUTES.login);
  return session;
}

export type OwnerSession = Awaited<ReturnType<typeof requireOwnerSession>>;
export type LiveOwnerSession = Extract<OwnerSession, { demo: false }>;

/** Authenticated reads run at request time, outside the prerendered shell. */
export const verifySession = cache(async (): Promise<OwnerSession> => {
  await connection();
  return requireOwnerSession();
});

export async function readOwnerData<T>(
  path: string,
  session: LiveOwnerSession,
): Promise<T> {
  const result = await portalApiRequest<T>("owner", path, {
    token: session.token,
  });
  if (result.ok && result.data !== null) return result.data;
  throw new Error(`Could not load ${path}`);
}
