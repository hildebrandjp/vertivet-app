import "server-only";
import { apiRequest } from "@/app/shared/server/api-client";
import { requireClinician } from "@/app/shared/server/clinical-session";
import { redirectIfSessionEnded } from "@/app/shared/server/portal-session";
import { getDemoSchedule } from "./demo";
import { scopeClinicalRecords } from "./permissions";
import {
  type ClinicSchedule,
  type ScheduleQuery,
  scheduleDates,
} from "./schedule";

export async function getSchedule(
  query: ScheduleQuery,
): Promise<ClinicSchedule> {
  const session = await requireClinician();
  const dates = scheduleDates(query);
  if (session.demo)
    return scopeClinicalRecords(
      session.clinician.role,
      await getDemoSchedule(dates),
    );
  const params = new URLSearchParams({
    from: dates[0],
    to: dates[dates.length - 1],
  });
  const result = await apiRequest<ClinicSchedule>(
    `/clinical/schedule?${params}`,
    { token: session.token },
  );
  if (!result.ok && result.status === 401)
    await redirectIfSessionEnded("clinic", session.token);
  if (!result.ok || !result.data)
    throw new Error("Could not load the clinic schedule.");
  return scopeClinicalRecords(session.clinician.role, result.data);
}
