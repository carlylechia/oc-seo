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
      {/* `href={null}` renders the logo without a link of its own.

          This was `<Link href="/" aria-label="..."><Logo /></Link>` while `Logo`
          defaults to `href="/"` itself — so it emitted an `<a>` nested inside an
          `<a>`. Nested anchors are invalid HTML: the parser closes the outer one,
          leaving two sibling links and an orphaned element, which breaks the
          styling and the keyboard tab order. The link belongs in one place only,
          and the visible wordmark is already the accessible name. */}
      <Link href="/" className="auth-logo">
        <Logo href={null} />
      </Link>
      <div className="auth-inner">{children}</div>
    </main>
  );
}
