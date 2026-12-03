import "server-only";

/** Base URL of the VertiVet backend API (auth, onboarding and app data). */
export function getApiBaseUrl(): string | undefined {
  const configured = process.env.API_BASE_URL;
  if (configured) return configured;
  return isLocalPortalBackend()
    ? `http://127.0.0.1:${process.env.PORT ?? 3000}/api/clinical-rest/`
    : undefined;
}

/** Explicit runtime setting, with the existing offline development default. */
export function isDemoMode(): boolean {
  const setting = process.env.USE_DEMO_ACCOUNT;
  if (setting !== undefined) return setting.trim().toLowerCase() === "true";
  return process.env.NODE_ENV !== "production" && !getApiBaseUrl();
}

export function isLocalPortalBackend() {
  return process.env.VERTIVET_LOCAL_CLINICAL_REST === "1";
}
