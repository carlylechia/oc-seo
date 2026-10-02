import type { Metadata } from "next";
import { ResetPasswordForm } from "./reset-password-form";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
};

/**
 * The destination Better Auth redirects to once a reset token validates.
 *
 * Must stay dynamic: it reads a token from the query string and the surrounding
 * flow depends on the cookie, so it cannot be prerendered.
 */
export const dynamic = "force-dynamic";

export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}