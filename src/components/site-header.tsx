/**
 * App shell: the header and footer shown on every signed-in page.
 *
 * Kept as one component so a nav change is a single edit, and so the marketing
 * shell and the app shell cannot drift apart into two different-looking
 * products.
 */

import Link from "next/link";
import { BRAND, COMPANY, COMPANY_URL, APP_NAV } from "@/lib/brand";
import { Logo } from "./logo";

export function AppHeader({ current }: { current?: string }) {
  return (
    <header className="app-header">
      <div className="container app-header-inner">
        <Logo />

        <nav className="app-nav" aria-label="Main">
          <Link
            href="/app"
            className={current === "/app" ? "nav-link is-current" : "nav-link"}
          >
            Dashboard
          </Link>

          {/* APP_NAV, not MARKETING_NAV: the marketing entries include anchors
              like /#how-it-works that live on the landing page, and a "#" link
              inside the app shell would scroll to nothing. */}
          {APP_NAV.map((item) => (
            <Link key={item.href} href={item.href} className="nav-link">
              {item.label}
            </Link>
          ))}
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
          <Link href="/legal/terms">Terms</Link> · <Link href="/legal/privacy">Privacy</Link>
          {" · "}
          <a href={COMPANY_URL} rel="noopener noreferrer" target="_blank">
            {COMPANY}
          </a>
        </p>
        <p className="small muted footer-disclaimer">
          {BRAND} describes issues verifiable from a page source. It is not a
          guarantee of search rankings.
        </p>
      </div>
    </footer>
  );
}
