"use client";

import { useEffect, useId, useState } from "react";
import { ROUTES } from "@/app/shared/config/routes";
import { useActionForm } from "@/app/shared/hooks/useActionForm";
import { Button } from "@/app/shared/ui/Button";
import { Checkbox } from "@/app/shared/ui/Checkbox";
import controlStyles from "@/app/shared/ui/Control.module.css";
import { Field } from "@/app/shared/ui/Field";
import { PasswordInput } from "@/app/shared/ui/PasswordInput";
import { TextInput } from "@/app/shared/ui/TextInput";
import { TextLink } from "@/app/shared/ui/TextLink";
import {
  isRemembered,
  LOGIN_FIELDS,
  LOGIN_INITIAL_STATE,
  type LoginState,
  REMEMBER_ME_DAYS,
  validateLogin,
} from "../_lib/login-form";
import { AuthCard, AuthForm } from "./AuthCard";

/**
 * The only client island on the login page: banner + sign-in card.
 * Works without JavaScript too (progressive enhancement via the form action).
 */
export function LoginForm({
  action,
  clinical = false,
  localBackend = false,
  demo,
}: {
  action: (state: LoginState, data: FormData) => Promise<LoginState>;
  clinical?: boolean;
  localBackend?: boolean;
  demo?: {
    password: string;
    accounts: readonly { email: string; label: string }[];
  };
}) {
  useEffect(() => {
    function recheckRestoredPage(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", recheckRestoredPage);
    return () => window.removeEventListener("pageshow", recheckRestoredPage);
  }, []);

  const [demoEmail, setDemoEmail] = useState(demo?.accounts[0]?.email);
  const demoAccountId = useId();
  const form = useActionForm({
    action,
    initialState: LOGIN_INITIAL_STATE,
    fields: LOGIN_FIELDS,
    validate: validateLogin,
  });
  const { fieldErrors, clearFieldError } = form;
  const values = form.state.values;

  return (
    <AuthCard
      title="Sign In"
      description={
        demo
          ? "Demo account is ready. Choose an account and press login."
          : clinical
            ? "Use the email assigned by your clinic."
            : "Enter your pet owner email and password."
      }
      error={form.formError}
      onDismissError={form.dismissFormError}
    >
      <AuthForm
        action={form.formAction}
        onSubmit={form.onSubmit}
        aria-busy={form.pending || undefined}
      >
        {demo && clinical && (
          <Field id={demoAccountId} label="Demo account" labelVariant="caps">
            <select
              id={demoAccountId}
              className={controlStyles.control}
              value={demoEmail}
              onChange={(event) => setDemoEmail(event.target.value)}
            >
              {demo.accounts.map((account) => (
                <option key={account.email} value={account.email}>
                  {account.label}
                </option>
              ))}
            </select>
          </Field>
        )}
        {localBackend && clinical && (
          <Field
            label="Clinic ID"
            required
            labelVariant="caps"
            error={fieldErrors.clinic}
          >
            <TextInput
              name="clinic"
              maxLength={80}
              defaultValue={values?.clinic}
              onChange={() => clearFieldError("clinic")}
            />
          </Field>
        )}
        <Field
          label="Email address"
          labelVariant="caps"
          error={fieldErrors.email}
        >
          <TextInput
            key={demo ? demoEmail : "email"}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            placeholder={clinical ? "name@clinic.com" : "name@example.com"}
            defaultValue={demo ? demoEmail : values?.email}
            onChange={() => clearFieldError("email")}
          />
        </Field>

        <Field
          label="Password"
          labelVariant="caps"
          error={fieldErrors.password}
          labelAction={
            <TextLink href={ROUTES.forgotPassword} size="xs">
              Forgot password?
            </TextLink>
          }
        >
          <PasswordInput
            key={demo ? demoEmail : "password"}
            defaultValue={demo?.password}
            name="password"
            autoComplete="current-password"
            onChange={() => clearFieldError("password")}
          />
        </Field>

        {!localBackend && (
          <Checkbox
            name="remember"
            size="sm"
            label={`Keep me logged in for ${REMEMBER_ME_DAYS} days`}
            defaultChecked={values ? isRemembered(values.remember) : true}
          />
        )}

        <Button type="submit" fullWidth loading={form.pending}>
          {clinical ? "Open Clinical Portal" : "Login to Dashboard"}
        </Button>
      </AuthForm>
    </AuthCard>
  );
}
