import "server-only";
import { apiRequest } from "@/app/shared/server/api-client";
import { requireClinician } from "@/app/shared/server/clinical-session";
import { redirectIfSessionEnded } from "@/app/shared/server/portal-session";
import { readDemoSettings, storeDemoSettings } from "./demo-settings";
import { hasClinicalPermission } from "./permissions";
import type { PracticeSettings, SettingsPatch } from "./settings";

async function readLiveSettings(token: string): Promise<PracticeSettings> {
  const result = await apiRequest<PracticeSettings>("/clinical/settings", {
    token,
  });
  if (!result.ok && result.status === 401)
    await redirectIfSessionEnded("clinic", token);
  if (!result.ok || !result.data)
    throw new Error("Could not load clinical settings.");
  return result.data;
}

export async function getClinicalSettings() {
  const session = await requireClinician();
  return {
    settings: session.demo
      ? await readDemoSettings()
      : await readLiveSettings(session.token),
    canManage: hasClinicalPermission(session.clinician.role, "managePractice"),
  };
}

export async function updateClinicalSettings(
  patch: SettingsPatch,
): Promise<PracticeSettings | null> {
  const session = await requireClinician();
  if (
    (patch.operations &&
      !hasClinicalPermission(session.clinician.role, "managePractice")) ||
    (patch.profile &&
      !hasClinicalPermission(session.clinician.role, "editProfile"))
  )
    return null;
  if (session.demo) return storeDemoSettings(patch);
  // The backend scopes profile updates to the authenticated account and validates clinic entities.
  const result = await apiRequest<PracticeSettings>("/clinical/settings", {
    token: session.token,
    method: "PATCH",
    body: patch,
  });
  if (!result.ok && result.status === 401)
    await redirectIfSessionEnded("clinic", session.token);
  return result.ok ? (result.data ?? readLiveSettings(session.token)) : null;
}
