import { type FormState, idleState } from "@/app/shared/forms/form-state";
import { createValidator, rules } from "@/app/shared/forms/validation";

export const REGISTER_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "password",
  "confirmPassword",
] as const;
type RegisterField = (typeof REGISTER_FIELDS)[number];
type RegisterInput = Record<RegisterField, string>;

export type RegisterState = FormState<RegisterField>;
export const REGISTER_INITIAL_STATE: RegisterState = idleState();
export const REGISTER_PASSWORD_MIN = 12;
export const REGISTER_PASSWORD_MAX = 128;

const validateFields = createValidator<RegisterField>({
  firstName: [rules.required("Enter your first name."), rules.maxLength(100)],
  lastName: [rules.required("Enter your last name."), rules.maxLength(100)],
  email: [
    rules.required("Enter your email address."),
    rules.email(),
    rules.maxLength(254),
  ],
  password: [
    rules.required("Enter a password."),
    rules.minLength(REGISTER_PASSWORD_MIN),
    rules.maxLength(REGISTER_PASSWORD_MAX),
  ],
  confirmPassword: [
    rules.required("Confirm your password."),
    rules.maxLength(REGISTER_PASSWORD_MAX),
  ],
});

export function validateRegistration(input: RegisterInput) {
  const result = validateFields(input);
  if (!result.success || input.password === input.confirmPassword)
    return result;
  return {
    success: false as const,
    fieldErrors: { confirmPassword: "Enter the same password in both fields." },
  };
}
