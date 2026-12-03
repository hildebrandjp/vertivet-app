"use server";

import { redirect } from "next/navigation";
import { readString } from "@/app/shared/forms/form-state";
import { apiRequest } from "@/app/shared/server/api-client";

export async function completeReset(form: FormData) {
  const token = readString(form, "token");
  const password = readString(form, "password");
  if (!/^[a-f0-9]{64}$/.test(token)) redirect("/reset-password?status=invalid");

  if (
    password !== readString(form, "confirmPassword") ||
    password.length < 12 ||
    password.length > 128
  )
    redirect(
      `/reset-password?${new URLSearchParams({ token, status: "password" })}`,
    );
  const result = await apiRequest("/auth/password-reset/confirm", {
    method: "POST",
    body: { token, password },
  });
  if (result.ok) redirect("/reset-password?status=complete");
  if (result.failure === "unavailable" || result.failure === "rate_limited")
    redirect(
      `/reset-password?${new URLSearchParams({ token, status: "retry" })}`,
    );
  redirect("/reset-password?status=invalid");
}
