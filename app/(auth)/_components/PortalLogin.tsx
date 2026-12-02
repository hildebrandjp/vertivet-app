import { connection } from "next/server";
import { Suspense } from "react";
import {
  DEMO_PASSWORD,
  getDemoAccounts,
} from "@/app/shared/config/demo-accounts";
import { isDemoMode } from "@/app/shared/server/env";
import type { LoginState } from "../_lib/login-form";
import { LoginForm } from "./LoginForm";

interface PortalLoginProps {
  action: (state: LoginState, data: FormData) => Promise<LoginState>;
  audience: "owner" | "clinic";
}

async function PortalLoginForm({ action, audience }: PortalLoginProps) {
  await connection();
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
    <LoginForm action={action} clinical={audience === "clinic"} demo={demo} />
  );
}

export function PortalLogin(props: PortalLoginProps) {
  return (
    <Suspense fallback={null}>
      <PortalLoginForm {...props} />
    </Suspense>
  );
}
