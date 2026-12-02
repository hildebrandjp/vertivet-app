/** Session constants shared by the proxy, server code and client copy. */
export const LEGACY_SESSION_COOKIE = "vv_session";

export const PORTAL_SESSION_COOKIES = {
  owner: { name: "vv_owner_session", path: "/" },
  clinic: { name: "vv_clinical_session", path: "/clinic" },
} as const;

export type Portal = keyof typeof PORTAL_SESSION_COOKIES;

/** "Keep me logged in for N days": UI copy and cookie lifetime. */
export const REMEMBER_ME_DAYS = 30;
