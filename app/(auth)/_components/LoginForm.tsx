"use client";

import { useId, useState } from "react";
import {
  DEMO_ACCOUNTS,
  DEMO_PASSWORD,
} from "@/app/shared/config/demo-accounts";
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
  demo = false,
}: {
  action: (state: LoginState, data: FormData) => Promise<LoginState>;
  clinical?: boolean;
  demo?: boolean;
}) {
  const accounts = DEMO_ACCOUNTS.filter((account) =>
    clinical ? account.role !== "owner" : account.role === "owner",
  );
  const [demoEmail, setDemoEmail] = useState(accounts[0].email as string);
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
            : "Please provide your verified professional ID"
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
              {accounts.map((account) => (
                <option key={account.id} value={account.email}>
                  {account.label} — {account.firstName} {account.lastName}
                </option>
              ))}
            </select>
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
            placeholder="name@clinic.com"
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
            defaultValue={demo ? DEMO_PASSWORD : undefined}
            name="password"
            autoComplete="current-password"
            onChange={() => clearFieldError("password")}
          />
        </Field>

        <Checkbox
          name="remember"
          size="sm"
          label={`Keep me logged in for ${REMEMBER_ME_DAYS} days`}
          defaultChecked={values ? isRemembered(values.remember) : true}
        />

        <Button type="submit" fullWidth loading={form.pending}>
          {clinical ? "Open Clinical Portal" : "Login to Dashboard"}
        </Button>
      </AuthForm>
    </AuthCard>
  );
}
