import "server-only";
import { RedirectType, redirect } from "next/navigation";
import {
  DEMO_PASSWORD,
  getDemoAccounts,
} from "@/app/shared/config/demo-accounts";
import {
  fieldErrorState,
  messageErrorState,
  readFields,
} from "@/app/shared/forms/form-state";
import { normalizeEmail } from "@/app/shared/forms/normalize";
import { isDemoMode, isLocalPortalBackend } from "@/app/shared/server/env";
import {
  getPortalSession,
  type Portal,
  portalHome,
  verifyPortalToken,
} from "@/app/shared/server/portal-session";
import { createSession } from "@/app/shared/server/session";
import { AUTH_ERROR_MESSAGES } from "./auth-errors";
import { authenticate } from "./auth-service";
import {
  isRemembered,
  LOGIN_FIELDS,
  type LoginState,
  validateLogin,
} from "./login-form";

export async function signIn(
  data: FormData,
  audience: Portal,
): Promise<LoginState> {
  const input = readFields(data, LOGIN_FIELDS);
  const values = {
    email: input.email.trim(),
    remember: input.remember,
    clinic: input.clinic.trim(),
  };
  let existing: Awaited<ReturnType<typeof getPortalSession>>;
  try {
    existing = await getPortalSession(audience);
  } catch {
    return messageErrorState(AUTH_ERROR_MESSAGES.unavailable, values);
  }
  if (existing) redirect(portalHome(existing.portal), RedirectType.replace);

  const result = validateLogin(input);
  if (!result.success) return fieldErrorState(result.fieldErrors, values);

  if (isDemoMode()) {
    const account = getDemoAccounts(audience).find(
      (account) => account.email === normalizeEmail(result.data.email),
    );
    if (!account || result.data.password !== DEMO_PASSWORD)
      return messageErrorState(AUTH_ERROR_MESSAGES.invalid_credentials, values);
    await createSession(audience, account.token, {
      remember: isRemembered(result.data.remember),
    });
    redirect(portalHome(audience), RedirectType.replace);
  }

  const local = isLocalPortalBackend();
  if (local && audience === "clinic" && !values.clinic)
    return fieldErrorState({ clinic: "Enter your clinic ID." }, values);
  const auth = await authenticate({
    email: normalizeEmail(result.data.email),
    password: result.data.password,
    ...(local && { portal: audience, clinic: values.clinic }),
  });
  if (!auth.ok)
    return messageErrorState(AUTH_ERROR_MESSAGES[auth.code], values);

  try {
    const session = await verifyPortalToken(auth.token);
    if (session?.portal !== audience) {
      return messageErrorState(AUTH_ERROR_MESSAGES.invalid_credentials, values);
    }
  } catch {
    return messageErrorState(AUTH_ERROR_MESSAGES.unavailable, values);
  }

  await createSession(audience, auth.token, {
    remember: !local && isRemembered(result.data.remember),
  });
  redirect(portalHome(audience), RedirectType.replace);
}
