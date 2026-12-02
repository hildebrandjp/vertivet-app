import "server-only";
import { createHash } from "node:crypto";
import { apiRequest } from "@/app/shared/server/api-client";
import { requireClinician } from "@/app/shared/server/clinical-session";
import { redirectIfSessionEnded } from "@/app/shared/server/portal-session";
import { applyDemoChange, getDemoOverview } from "./demo";
import type { ClinicalChange, PracticeOverview } from "./model";

export async function getPractice() {
  const session = await requireClinician();
  if (session.demo)
    return {
      clinician: session.clinician,
      demo: true,
      notificationScope: `clinical-demo:${session.clinician.role}`,
      overview: await getDemoOverview(),
    };
  const result = await apiRequest<PracticeOverview>("/clinical/overview", {
    token: session.token,
  });
  if (!result.ok && result.status === 401)
    await redirectIfSessionEnded("clinic", session.token);
  if (!result.ok || !result.data)
    throw new Error("Could not load the clinical overview.");
  return {
    clinician: session.clinician,
    demo: false,
    notificationScope: `clinical:${createHash("sha256").update(session.token).digest("hex")}`,
    overview: result.data,
  };
}

export async function updatePractice(change: ClinicalChange): Promise<boolean> {
  const session = await requireClinician();
  if (session.demo) return applyDemoChange(change);
  // The API must enforce clinic tenancy, role permissions, and state transitions.
  const result = await apiRequest("/clinical/commands", {
    token: session.token,
    method: "POST",
    body: change,
  });
  if (!result.ok && result.status === 401)
    await redirectIfSessionEnded("clinic", session.token);
  return result.ok;
}
