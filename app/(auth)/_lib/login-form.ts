/**
 * Login form contract shared by the client form and the Server Action:
 * field names, validation rules, state shape and the "remember me" duration.
 * Pure module: safe to import from both sides.
 */
import { type FormState, idleState } from "@/app/shared/forms/form-state";
import { createValidator, rules } from "@/app/shared/forms/validation";

export const LOGIN_FIELDS = [
  "email",
  "password",
  "remember",
  "clinic",
] as const;
export type LoginField = (typeof LOGIN_FIELDS)[number];

export type LoginState = FormState<LoginField>;
export const LOGIN_INITIAL_STATE: LoginState = idleState();

export { REMEMBER_ME_DAYS } from "@/app/shared/config/session";

export const validateLogin = createValidator<LoginField>({
  email: [
    rules.required("Enter your email address."),
    rules.email("Enter a valid email address."),
    rules.maxLength(254),
  ],
  password: [rules.required("Enter your password."), rules.maxLength(1024)],
  remember: [],
  clinic: [rules.maxLength(80)],
});

/** Checkbox values arrive as "on" when checked, "" when not. */
export function isRemembered(value: string | undefined): boolean {
  return value === "on";
}
