import Link from "next/link";
import {
  BRAND,
  COMPANY,
  COMPANY_URL,
  CONTACT_EMAIL,
  MARKETING_NAV,
  TAGLINE,
} from "@/lib/brand";
import { getSession } from "@/lib/auth/session";
import { Logo } from "@/components/logo";
import { SiteHeader } from "@/components/nav-menu";

/**
 * Marketing shell: the header and footer on public pages.
 *
 * The header is a client component (it owns the mobile disclosure) that receives
 * the wordmark and the session flag from here, so this module stays on the
 * server and the interactivity stays in the one file that needs it.
 */

export async function MarketingHeader() {
  const session = await getSession();

  return <SiteHeader items={MARKETING_NAV} authed={Boolean(session)}><Logo /></SiteHeader>;
}

/**
 * Footer.
 *
 * Four groups, and every link in them is a real destination. There is no
 * "Resources → Blog" or "Company → About" because neither exists; a footer that
 * lists pages it does not have is a 404 with extra steps.
 */
export function MarketingFooter() {
  return (
    <footer className="marketing-footer">
      <div className="container">
        <div className="marketing-footer-grid">
          <div className="footer-brand">
            <Logo href={null} />
            <p className="small muted footer-blurb">
              {TAGLINE} Built by{" "}
              <a href={COMPANY_URL} rel="noopener noreferrer" target="_blank">
                {COMPANY}
              </a>
              .
            </p>
          </div>

          <nav aria-label="Product">
            <p className="footer-heading">Product</p>
            <ul className="footer-list">
              <li>
                <Link href="/scan">Scan your site</Link>
              </li>
              <li>
                <Link href="/pricing">Pricing</Link>
              </li>
              <li>
                <Link href="/app">Dashboard</Link>
              </li>
            </ul>
          </nav>

          <nav aria-label="Resources">
            <p className="footer-heading">Resources</p>
            <ul className="footer-list">
              <li>
                <Link href="/#how-it-works">How it works</Link>
              </li>
              <li>
                <Link href="/#faq">FAQ</Link>
              </li>
            </ul>
          </nav>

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

          <nav aria-label="Contact">
            <p className="footer-heading">Contact</p>
            <ul className="footer-list">
              <li>
                <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
              </li>
            </ul>
          </nav>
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
