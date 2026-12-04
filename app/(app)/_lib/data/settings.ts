import "server-only";
import { cache } from "react";
import { portalApiRequest } from "@/app/shared/server/portal-session";
import { DEMO_USER } from "./demo-data";
import { getDemoSettings, saveDemoSettings } from "./demo-settings";
import {
  type LiveOwnerSession,
  readOwnerData,
  requireOwnerSession,
  verifySession,
} from "./owner-session";
import type { OwnerPreferences, OwnerSettings } from "./settings-types";
import type { User } from "./types";

export const getCurrentUser = cache(async (): Promise<User> => {
  const session = await verifySession();
  if (!session.demo) return session.owner;
  const { fullName, email, avatarUrl } = await getDemoSettings();
  const [firstName, ...rest] = fullName.split(/\s+/);
  return {
    ...DEMO_USER,
    firstName,
    lastName: rest.join(" "),
    email,
    avatarUrl,
  };
});

async function loadOwnerSettings(
  session: LiveOwnerSession,
): Promise<OwnerSettings> {
  const user = session.owner;
  const preferences = await readOwnerData<Partial<OwnerSettings>>(
    "/me/settings",
    session,
  );
  return {
    fullName: [user.firstName, user.lastName].filter(Boolean).join(" "),
    email: user.email,
    phone: "",
    clinicBranch: "",
    emergencyPhone: "",
    visitReminders: false,
    vaccinationAlerts: false,
    avatarUrl: user.avatarUrl,
    ...preferences,
  };
}

export const getOwnerSettings = cache(async () => {
  const session = await verifySession();
  return session.demo
    ? { settings: await getDemoSettings(), demo: true }
    : {
        settings: await loadOwnerSettings(session),
        demo: false,
      };
});

export async function updateOwnerSettings(
  input: OwnerPreferences,
  photo?: File,
): Promise<OwnerSettings | null> {
  const session = await requireOwnerSession();
  if (session.demo) return saveDemoSettings(input, photo);
  let body: OwnerPreferences | FormData = input;
  if (photo) {
    body = new FormData();
    body.set("settings", JSON.stringify(input));
    body.set("photo", photo);
  }
  const result = await portalApiRequest<OwnerSettings>(
    "owner",
    "/me/settings",
    {
      method: "PATCH",
      body,
      token: session.token,
    },
  );
  if (result.ok) return result.data ?? loadOwnerSettings(session);
  return null;
}
