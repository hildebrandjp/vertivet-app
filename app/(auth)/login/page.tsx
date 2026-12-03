import type { Metadata } from "next";
import { Suspense } from "react";
import { ROUTES } from "@/app/shared/config/routes";
import { redirectIfSignedIn } from "@/app/shared/server/portal-session";
import { TextLink } from "@/app/shared/ui/TextLink";
import { AuthScreen } from "../_components/AuthScreen";
import { PortalLogin } from "../_components/PortalLogin";
import { login } from "./actions";

export const metadata: Metadata = {
  title: "Sign in · VertiVet",
  description: "Sign in to your VertiVet pet management dashboard.",
};

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <OwnerSignIn />
    </Suspense>
  );
}

async function OwnerSignIn() {
  await redirectIfSignedIn("owner");

  return (
    <AuthScreen
      title="Welcome Back"
      description="Please enter your credentials to access your pet management dashboard."
      altAction={{
        prompt: (
          <>
            New to <strong>VertiVet</strong>?
          </>
        ),
        href: ROUTES.register,
        label: "Create a Pet Owner Account",
      }}
    >
      <PortalLogin action={login} audience="owner" />
      <TextLink href={ROUTES.clinicalLogin}>Clinic staff sign-in</TextLink>
      <TextLink href={ROUTES.requestAccount}>Request a clinic account</TextLink>
    </AuthScreen>
  );
}
