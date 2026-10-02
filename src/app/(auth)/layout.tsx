import Link from "next/link";
import { Logo } from "@/components/logo";

/**
 * Auth shell.
 *
 * Deliberately bare: one job, no nav to get lost in. The marketing header's five
 * links would be noise on a page whose only purpose is one form.
 */
export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="auth-shell">
      <Link href="/" className="auth-logo" aria-label="Techia SEO home">
        <Logo />
      </Link>
      <div className="auth-inner">{children}</div>
    </main>
  );
}
