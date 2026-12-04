import type { Metadata } from "next";
import { Suspense } from "react";
import { ROUTES } from "@/app/shared/config/routes";
import { Alert } from "@/app/shared/ui/Alert";
import { Button } from "@/app/shared/ui/Button";
import { Field } from "@/app/shared/ui/Field";
import { PasswordInput } from "@/app/shared/ui/PasswordInput";
import { TextLink } from "@/app/shared/ui/TextLink";
import { AuthCard, AuthForm } from "../_components/AuthCard";
import { completeReset } from "./actions";

export const metadata: Metadata = {
  title: "Choose a new password · VertiVet",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

async function ResetForm({ searchParams }: PageProps<"/reset-password">) {
  const { token, status } = await searchParams;
  const valid = typeof token === "string" && /^[a-f0-9]{64}$/.test(token);
  return (
    <AuthCard title="Choose a new password">
      {status === "complete" ? (
        <Alert tone="success">
          Your password has been reset.{" "}
          <TextLink href={ROUTES.login}>Pet owner sign-in</TextLink>{" "}
          <TextLink href={ROUTES.clinicalLogin}>Clinic sign-in</TextLink>
        </Alert>
      ) : valid ? (
        <AuthForm action={completeReset}>
          {status === "password" && (
            <Alert tone="danger">
              Enter matching passwords of 12–128 characters.
            </Alert>
          )}
          {status === "retry" && (
            <Alert tone="danger">
              This request could not be completed. Try again in a moment.
            </Alert>
          )}
          <input type="hidden" name="token" value={token} />
          <Field label="New password" required>
            <PasswordInput
              name="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
            />
          </Field>
          <Field label="Confirm password" required>
            <PasswordInput
              name="confirmPassword"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
            />
          </Field>
          <Button type="submit" fullWidth>
            Reset password
          </Button>
        </AuthForm>
      ) : (
        <Alert tone="info">
          This reset link is invalid or has expired.{" "}
          <TextLink href={ROUTES.forgotPassword}>Request another link</TextLink>
        </Alert>
      )}
    </AuthCard>
  );
}

export default function ResetPasswordPage(props: PageProps<"/reset-password">) {
  return (
    <Suspense fallback={null}>
      <ResetForm {...props} />
    </Suspense>
  );
}
