import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { BRAND, COMPANY, COMPANY_URL, APP_NAV } from "@/lib/brand";
import { Logo } from "./logo";
import { SignOutButton } from "./sign-out-button";

/**
 * App shell header and footer.
 *
 * ## Two bugs this used to have, both reported from using it
 *
 * **The logo linked to `/`** — the marketing homepage. Inside the app that threw
 * you *out* of the app, so "home" meant two different places depending on which
 * control you pressed. The logo now goes to `/app`, where it actually belongs;
 * the marketing site is reachable from the footer.
 *
 * **"Dashboard" appeared twice.** A hardcoded `<Link href="/app">Dashboard</Link>`
 * sat next to an `APP_NAV.map()` whose first entry was also Dashboard. Two
 * identical links adjacent to each other reads as a rendering fault, because it
 * is one. There is now exactly one, and it comes from `APP_NAV`.
 */

export async function AppHeader({ current }: { current?: string }) {
  const session = await getSession();
  const user = session?.user;

  return (
    <header className="app-header">
      <div className="container app-header-inner">
        {/* `href="/app"` — the logo is the app's home, not the marketing site's. */}
        <Logo href="/app" />

        <nav className="app-nav" aria-label="Main">
          {APP_NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={current === item.href ? "nav-link is-current" : "nav-link"}
              aria-current={current === item.href ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}

          {user ? (
            <div className="app-user">
              <span className="app-user-email" title={user.email}>
                {user.email}
              </span>
              {/* Sign-out is a state change, so it must be a POST and never a link —
                  a GET would let any `<img src="/api/auth/sign-out">` sign a
                  user out. See SignOutButton for why it cannot be a bare form. */}
              <SignOutButton />
            </div>
          ) : null}
        </nav>
      </div>
    </header>
  );
}

export function AppFooter() {
  return (
    <footer className="app-footer">
      <div className="container">
        <p className="footer-links">
          <Link href="/legal/terms">Terms</Link> · <Link href="/legal/privacy">Privacy</Link>{" "}
          ·{" "}
          <a href={COMPANY_URL} rel="noopener noreferrer" target="_blank">
            {COMPANY}
          </a>{" "}
          ·{" "}
          <Link href="/">Back to the website</Link>
        </p>
        <p className="small muted footer-disclaimer">
          {BRAND} describes issues verifiable from a page source. It is
          not a guarantee of search rankings.
        </p>
      </div>
    </footer>
  );
}
