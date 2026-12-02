"use server";

import {
  fieldErrorState,
  messageErrorState,
  readFields,
  successState,
} from "@/app/shared/forms/form-state";
import { normalizeEmail, normalizeText } from "@/app/shared/forms/normalize";
import { isDemoMode } from "@/app/shared/server/env";
import { AUTH_ERROR_MESSAGES } from "../_lib/auth-errors";
import { registerPetOwner } from "../_lib/auth-service";
import {
  REGISTER_FIELDS,
  type RegisterState,
  validateRegistration,
} from "../_lib/register-form";

export async function register(
  _previous: RegisterState,
  formData: FormData,
): Promise<RegisterState> {
  const input = readFields(formData, REGISTER_FIELDS);
  const values = {
    firstName: normalizeText(input.firstName),
    lastName: normalizeText(input.lastName),
    email: normalizeEmail(input.email),
  };
  const result = validateRegistration(input);
  if (!result.success) return fieldErrorState(result.fieldErrors, values);

  if (isDemoMode()) {
    return messageErrorState(
      {
        title: "Registration unavailable in demo mode",
        message:
          "You can try VertiVet using the demo account on the sign-in page.",
      },
      values,
    );
  }

  const outcome = await registerPetOwner({
    ...values,
    password: result.data.password,
  });
  if (outcome.ok) return successState();
  return messageErrorState(AUTH_ERROR_MESSAGES[outcome.code], values);
}
