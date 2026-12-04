import "server-only";
import { requireClinician } from "@/app/shared/server/clinical-session";
import { portalApiRequest } from "@/app/shared/server/portal-session";
import { readDemoSettings, storeDemoSettings } from "./demo-settings";
import { hasClinicalPermission } from "./permissions";
import type { PracticeSettings, SettingsPatch } from "./settings";

async function readLiveSettings(token: string): Promise<PracticeSettings> {
  const result = await portalApiRequest<PracticeSettings>(
    "clinic",
    "/clinical/settings",
    {
      token,
    },
  );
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
  const result = await portalApiRequest<PracticeSettings>(
    "clinic",
    "/clinical/settings",
    {
      token: session.token,
      method: "PATCH",
      body: patch,
    },
  );
  return result.ok ? (result.data ?? readLiveSettings(session.token)) : null;
}
