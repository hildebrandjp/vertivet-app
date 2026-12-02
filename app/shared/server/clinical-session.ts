import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ROUTES } from "../config/routes";
import { getPortalSession } from "./portal-session";

export type { Clinician } from "./portal-session";

/** Every clinical read and write must verify the session with the backend. */
export const requireClinician = cache(async () => {
  const session = await getPortalSession("clinic");
  if (session?.portal !== "clinic") redirect(ROUTES.clinicalLogin);
  return session;
});
