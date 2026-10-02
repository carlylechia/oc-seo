import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { safeNext } from "@/lib/auth/next";
import { AuthForm } from "../auth-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  // Already signed in? No reason to show a login form.
  if (await getSession()) redirect("/app");

  // `safeNext` is what stops `?next=https://evil.example` turning this page into
  // a redirector. See the module for the full reason; the short version is that
  // the victim would type their password into our real form and get handed to a
  // fake one immediately afterwards.
  const { next: raw } = await searchParams;
  const next = safeNext(raw);

  return <AuthForm mode="signin" next={next} />;
}