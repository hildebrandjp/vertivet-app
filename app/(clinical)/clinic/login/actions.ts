"use server";

import type { LoginState } from "@/app/(auth)/_lib/login-form";
import { signIn } from "@/app/(auth)/_lib/sign-in";

export async function loginClinician(
  _previous: LoginState,
  data: FormData,
): Promise<LoginState> {
  return signIn(data, "clinic");
}
