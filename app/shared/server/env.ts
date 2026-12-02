import "server-only";

/** Base URL of the VertiVet backend API (auth, onboarding and app data). */
export function getApiBaseUrl(): string | undefined {
  return process.env.API_BASE_URL;
}

/** Explicit runtime setting, with the existing offline development default. */
export function isDemoMode(): boolean {
  const setting = process.env.USE_DEMO_ACCOUNT;
  if (setting !== undefined) return setting.trim().toLowerCase() === "true";
  return process.env.NODE_ENV !== "production" && !process.env.API_BASE_URL;
}
