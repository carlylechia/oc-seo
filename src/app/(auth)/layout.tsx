import Link from "next/link";
import { Logo } from "@/components/logo";
import { BrandGraphic } from "@/components/brand-graphic";
import { Icon, type IconName } from "@/components/icon";
import { TRIAL_DAYS } from "@/lib/pricing";

/**
 * Auth shell.
 *
 * Deliberately barer than the marketing shell: one job, no nav to get lost in.
 * The header's five links would be noise on a page whose only purpose is one
 * form.
 *
 * ## Why the split
 *
 * The form alone in the middle of a blank page answers "what is the shortest
 * path to submitted" and not "who is asking for my password". So the left half
 * carries the three facts a first-time visitor needs, all of which are already
 * promised elsewhere in the product — nothing new is being claimed here, the
 * claims are just within reach at the moment of the decision.
 *
 * It is dropped entirely below 960px rather than restacked. Reassurance first
 * would push the email field down the page, and a one-line version says less
 * than no version. The form keeps the fold.
 *
 * ## Why `href={null}` on the logo
 *
 * This was `<Link href="/" aria-label="..."><Logo /></Link>` while `Logo`
 * defaults to `href="/"` itself — so it emitted an `<a>` nested inside an `<a>`.
 * Nested anchors are invalid HTML: the parser closes the outer one, leaving two
 * sibling links and an orphaned element, which breaks the styling and the
 * keyboard tab order. The link belongs in one place only, and the visible
 * wordmark is already the accessible name.
 */
const POINTS: { icon: IconName; title: string; body: string }[] = [
  {
    icon: "eye-off",
    title: "Read-only, always",
    body: "Access is read-only. Nothing can be written to your Search Console property, and there is no code path that would try.",
  },
  {
    icon: "lock",
    title: "Encrypted, never logged",
    body: "Tokens are encrypted at rest with AES-256-GCM. Disconnecting removes the token rather than archiving it.",
  },
  {
    icon: "card",
    title: `${TRIAL_DAYS} days, no card`,
    body: "Cancel by not paying. Your data stays readable after you stop until the day you delete it.",
  },
];

export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="auth-shell">
      <aside className="auth-aside" aria-labelledby="auth-aside-title">
        <div>
          {/* Not a heading. The document's `<h1>` lives inside the form pane
              — it is the page ("Sign in") — and it comes *after* this in DOM
              order, so making this a level-2 heading would put the outline in
              the order h2 → h1. A screen reader walking the headings would hit
              the panel's marketing line before it reached the thing the page
              is actually about.

              It still names the `<aside>` through `aria-labelledby`, which
              takes any element's text and does not care about the tag. */}
            <p className="auth-aside-title" id="auth-aside-title">
              Know what to fix first.
            </p>
          <p className="auth-aside-lede">
            Crawl a site, connect Search Console, and get a plan ranked by the
            traffic each fix is worth — not by how dramatic it looks in a
            report.
          </p>
        </div>

        <ul className="auth-points">
          {POINTS.map((point) => (
            <li key={point.title}>
              <span className="auth-point-mark" aria-hidden="true">
                <Icon name={point.icon} size={16} />
              </span>
              <span>
                <strong>{point.title}</strong>
                {point.body}
              </span>
            </li>
          ))}
        </ul>

        <p className="auth-aside-foot">
          An SEO tool is holding commercially sensitive data when it reads a
          client&apos;s Search Console. That is treated as a constraint here,
          not a feature.{" "}
          <Link href="/legal/privacy">How the data is handled</Link>.
        </p>

        {/* The full emblem anchors the bottom of the panel — the page asking
            for a password closes on the same scene as the hero, large enough
            to read as identity rather than ornament. */}
        <div className="auth-graphic">
          <BrandGraphic />
        </div>
      </aside>

      <div className="auth-form-pane">
        <Link href="/" className="auth-logo">
          <Logo href={null} />
        </Link>

        <div className="auth-inner">{children}</div>

        <p className="auth-meta">
          By continuing you agree to the{" "}
          <Link href="/legal/terms">terms</Link> and{" "}
          <Link href="/legal/privacy">privacy notice</Link>.
        </p>
      </div>
    </main>
  );
}
