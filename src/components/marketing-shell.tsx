import Link from "next/link";
import { BRAND, COMPANY, COMPANY_URL, CONTACT_EMAIL, MARKETING_NAV } from "@/lib/brand";
import { getSession } from "@/lib/auth/session";
import { Logo } from "@/components/logo";

/**
 * Marketing shell: the header and footer on public pages.
 *
 * Kept deliberately plainer than the app shell. Someone landing here has not
 * decided to use the product yet, so the only calls to action are the primary
 * one and the pricing link. Everything else is a way to learn what it is.
 */

export async function MarketingHeader() {
  return (
    <header className="marketing-header">
      <div className="container marketing-header-inner">
        <Logo />

        <nav className="marketing-nav" aria-label="Main">
          {MARKETING_NAV.map((item) => (
            <Link key={item.href} href={item.href} className="nav-link">
              {item.label}
            </Link>
          ))}
        </nav>

        {/* Two distinct destinations, because there are two jobs. The free scan is
            for someone who has never heard of us; the app is for someone who has
            an account and wants their dashboard. Collapsing them into one button
            — which is what this did — left a returning user with no route to
            their own sites from the homepage at all. */}
        <div className="marketing-actions">
          <Link href="/scan" className="button button-sm">
            Free site scan
          </Link>
          <SessionAwareLink />
        </div>
      </div>
    </header>
  );
}

/**
 * The header's account control.
 *
 * Renders "Sign in" to a stranger and "Dashboard" to someone with a session, so
 * the same slot serves both without either one being hidden.
 */
async function SessionAwareLink() {
  const session = await getSession();

  if (session) {
    return (
      <Link href="/app" className="nav-link nav-link-strong">
        Dashboard
      </Link>
    );
  }

  return (
    <Link href="/signin" className="nav-link">
      Sign in
    </Link>
  );
}

export function MarketingFooter() {
  return (
    <footer className="marketing-footer">
      <div className="container">
        <div className="marketing-footer-grid">
          <div>
            <Logo href={null} />
            <p className="small muted footer-blurb">
              Know what to fix first. Built by{" "}
              <a href={COMPANY_URL} rel="noopener noreferrer" target="_blank">
                {COMPANY}
              </a>
              .
            </p>
          </div>

          <div>
            <nav aria-label="Product">
              <p className="footer-heading">Product</p>
              <ul className="footer-list">
                <li>
                  <Link href="/app">Dashboard</Link>
                </li>
                <li>
                  <Link href="/pricing">Pricing</Link>
                </li>
                <li>
                  <Link href="/#how-it-works">How it works</Link>
                </li>
              </ul>
            </nav>
          </div>

          <div>
            <nav aria-label="Legal">
              <p className="footer-heading">Legal</p>
              <ul className="footer-list">
                <li>
                  <Link href="/legal/terms">Terms</Link>
                </li>
                <li>
                  <Link href="/legal/privacy">Privacy</Link>
                </li>
              </ul>
            </nav>
          </div>

          <div>
            <nav aria-label="Contact">
              <p className="footer-heading">Contact</p>
              <ul className="footer-list">
                <li>
                  <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
                </li>
              </ul>
            </nav>
          </div>
        </div>

        <p className="small muted footer-legal">
          © {new Date().getFullYear()} {COMPANY}. {BRAND} describes issues
          verifiable from a page source; it is not a guarantee of search
          rankings.
        </p>
      </div>
    </footer>
  );
}

// Metadata lives in the layout, not here. Exporting `metadata` from a file
// under components/ has no effect and Next warns about it, so this module is
// presentation only.
