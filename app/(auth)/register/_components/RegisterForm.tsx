"use client";

import { ROUTES } from "@/app/shared/config/routes";
import { useActionForm } from "@/app/shared/hooks/useActionForm";
import { Button, ButtonLink } from "@/app/shared/ui/Button";
import { Field } from "@/app/shared/ui/Field";
import { PasswordInput } from "@/app/shared/ui/PasswordInput";
import { StatusPanel } from "@/app/shared/ui/StatusPanel";
import { TextInput } from "@/app/shared/ui/TextInput";
import { AuthCard, AuthForm, AuthFormRow } from "../../_components/AuthCard";
import {
  REGISTER_FIELDS,
  REGISTER_INITIAL_STATE,
  REGISTER_PASSWORD_MAX,
  REGISTER_PASSWORD_MIN,
  validateRegistration,
} from "../../_lib/register-form";
import { register } from "../actions";

export function RegisterForm() {
  const form = useActionForm({
    action: register,
    initialState: REGISTER_INITIAL_STATE,
    fields: REGISTER_FIELDS,
    validate: validateRegistration,
  });
  const { fieldErrors, clearFieldError, pending, state } = form;

  const errorCount = Object.keys(fieldErrors).length;

  if (form.succeeded) {
    return (
      <AuthCard>
        <StatusPanel
          autoFocus
          title="Account created"
          actions={
            <ButtonLink href={ROUTES.login} fullWidth>
              Sign in
            </ButtonLink>
          }
        >
          Sign in to open your pet owner dashboard.
        </StatusPanel>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Pet owner registration"
      error={form.formError}
      onDismissError={form.dismissFormError}
    >
      <AuthForm
        action={form.formAction}
        onSubmit={form.onSubmit}
        aria-busy={pending || undefined}
      >
        {errorCount > 0 && (
          <output>
            Check{" "}
            {errorCount === 1
              ? "the highlighted field"
              : `the ${errorCount} highlighted fields`}{" "}
            below.
          </output>
        )}
        <AuthFormRow>
          <Field
            label="First name"
            labelVariant="caps"
            error={fieldErrors.firstName}
          >
            <TextInput
              name="firstName"
              autoComplete="given-name"
              maxLength={100}
              defaultValue={state.values?.firstName}
              onChange={() => clearFieldError("firstName")}
            />
          </Field>
          <Field
            label="Last name"
            labelVariant="caps"
            error={fieldErrors.lastName}
          >
            <TextInput
              name="lastName"
              autoComplete="family-name"
              maxLength={100}
              defaultValue={state.values?.lastName}
              onChange={() => clearFieldError("lastName")}
            />
          </Field>
        </AuthFormRow>
        <Field
          label="Email address"
          labelVariant="caps"
          error={fieldErrors.email}
        >
          <TextInput
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            defaultValue={state.values?.email}
            onChange={() => clearFieldError("email")}
          />
        </Field>
        <Field
          label="Password"
          labelVariant="caps"
          hint={`Use at least ${REGISTER_PASSWORD_MIN} characters.`}
          error={fieldErrors.password}
        >
          <PasswordInput
            name="password"
            autoComplete="new-password"
            maxLength={REGISTER_PASSWORD_MAX}
            onChange={() => {
              clearFieldError("password");
              clearFieldError("confirmPassword");
            }}
          />
        </Field>
        <Field
          label="Confirm password"
          labelVariant="caps"
          error={fieldErrors.confirmPassword}
        >
          <PasswordInput
            name="confirmPassword"
            autoComplete="new-password"
            maxLength={REGISTER_PASSWORD_MAX}
            onChange={() => clearFieldError("confirmPassword")}
          />
        </Field>
        <Button type="submit" fullWidth loading={pending}>
          Create account
        </Button>
      </AuthForm>
    </AuthCard>
  );
}
