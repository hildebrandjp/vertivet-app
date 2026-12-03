import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  DEMO_PASSWORD,
  getDemoAccounts,
} from "@/app/shared/config/demo-accounts";
import { isDemoMode, isLocalPortalBackend } from "@/app/shared/server/env";
import {
  getPortalSession,
  type Portal,
  portalHome,
} from "@/app/shared/server/portal-session";
import type { LoginState } from "../_lib/login-form";
import { AuthCard } from "./AuthCard";
import { LoginForm } from "./LoginForm";

interface PortalLoginProps {
  action: (state: LoginState, data: FormData) => Promise<LoginState>;
  audience: Portal;
}

async function PortalLoginForm({ action, audience }: PortalLoginProps) {
  await connection();
  let session: Awaited<ReturnType<typeof getPortalSession>>;
  try {
    session = await getPortalSession(audience);
  } catch {
    return (
      <AuthCard title="Sign-in temporarily unavailable">
        Refresh the page to check your session again.
      </AuthCard>
    );
  }
  if (session) redirect(portalHome(session.portal));
  const demo = isDemoMode()
    ? {
        password: DEMO_PASSWORD,
        accounts: getDemoAccounts(audience).map(
          ({ email, label, firstName, lastName }) => ({
            email,
            label: `${label} — ${firstName} ${lastName}`,
          }),
        ),
      }
    : undefined;
  return (
    <LoginForm
      action={action}
      clinical={audience === "clinic"}
      demo={demo}
      localBackend={!demo && isLocalPortalBackend()}
    />
  );
}

export function PortalLogin(props: PortalLoginProps) {
  return (
    <Suspense fallback={null}>
      <PortalLoginForm {...props} />
    </Suspense>
  );
}
