import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { findDemoAccount } from "../config/demo-accounts";
import { ROUTES } from "../config/routes";
import type { Portal } from "../config/session";
import { type ApiRequestOptions, apiRequest } from "./api-client";
import { isDemoMode } from "./env";
import { getSessionToken } from "./session";

export type { Portal } from "../config/session";

interface OwnerIdentity {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role?: "owner";
  avatarUrl?: string | null;
}

export interface Clinician {
  firstName: string;
  lastName: string;
  role: "veterinarian" | "clinic_staff" | "clinic_admin";
}

type VerifiedPortalSession =
  | { portal: "owner"; demo: true }
  | { portal: "owner"; demo: false; token: string; owner: OwnerIdentity }
  | { portal: "clinic"; demo: true; clinician: Clinician }
  | { portal: "clinic"; demo: false; token: string; clinician: Clinician };

export function portalHome(portal: Portal) {
  return portal === "owner" ? ROUTES.dashboard : ROUTES.clinicalDashboard;
}

export async function verifyPortalToken(
  token: string,
): Promise<VerifiedPortalSession | null> {
  const fixture = findDemoAccount(token);
  if (isDemoMode()) {
    if (!fixture) return null;
    const { role, firstName, lastName } = fixture;
    return role === "owner"
      ? { portal: "owner", demo: true }
      : {
          portal: "clinic",
          demo: true,
          clinician: { role, firstName, lastName },
        };
  }
  if (fixture) return null;

  const result = await apiRequest<
    Omit<Partial<OwnerIdentity>, "role"> & { role?: unknown }
  >("/me", { token });
  if (!result.ok) {
    if (result.failure === "unavailable" || result.failure === "rate_limited") {
      throw new Error("Could not verify the session.");
    }
    return null;
  }

  const profile = result.data;
  if (
    !profile ||
    typeof profile.firstName !== "string" ||
    typeof profile.lastName !== "string"
  )
    return null;
  const { role, firstName, lastName, id, email, avatarUrl } = profile;
  if (
    role === "veterinarian" ||
    role === "clinic_staff" ||
    role === "clinic_admin"
  ) {
    return {
      portal: "clinic",
      demo: false,
      token,
      clinician: { role, firstName, lastName },
    };
  }
  // Owner profiles from the existing API may omit the role field.
  if (
    (role === undefined || role === "owner") &&
    typeof id === "string" &&
    id &&
    typeof email === "string" &&
    email
  ) {
    return {
      portal: "owner",
      demo: false,
      token,
      owner: { id, firstName, lastName, email, role, avatarUrl },
    };
  }
  return null;
}

export const getPortalSession = cache(async (portal: Portal) => {
  const token = await getSessionToken(portal);
  if (!token) return null;
  const session = await verifyPortalToken(token);
  return session?.portal === portal ? session : null;
});

export async function redirectIfSignedIn(portal: Portal) {
  if (await getPortalSession(portal)) redirect(portalHome(portal));
}

/** A rejected endpoint request may be the first sign that the session ended. */
export async function portalApiRequest<T = unknown>(
  portal: Portal,
  path: string,
  options: ApiRequestOptions & { token: string },
) {
  const result = await apiRequest<T>(path, options);
  if (!result.ok && result.failure === "unauthorized") {
    const session = await verifyPortalToken(options.token);
    if (session?.portal !== portal) {
      redirect(portal === "owner" ? ROUTES.login : ROUTES.clinicalLogin);
    }
  }
  return result;
}
