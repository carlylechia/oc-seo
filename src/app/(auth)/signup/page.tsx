import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { AuthForm } from "../auth-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create your account",
  robots: { index: false, follow: false },
};

export default async function SignUpPage() {
  if (await getSession()) redirect("/app");
  return <AuthForm mode="signup" />;
}
