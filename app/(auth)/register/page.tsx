import type { Metadata } from "next";
import { ROUTES } from "@/app/shared/config/routes";
import { AuthScreen } from "../_components/AuthScreen";
import { RegisterForm } from "./_components/RegisterForm";

export const metadata: Metadata = {
  title: "Pet owner registration · VertiVet",
  description: "Create your VertiVet pet owner account.",
};

export default function RegisterPage() {
  return (
    <AuthScreen
      title="Create your account"
      description="Sign up to manage your pets’ appointments and health records."
      altAction={{
        prompt: "Already have an account?",
        href: ROUTES.login,
        label: "Sign in",
      }}
    >
      <RegisterForm />
    </AuthScreen>
  );
}
