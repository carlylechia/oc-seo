import Link from "next/link";
import type { Metadata } from "next";
import { BRAND, DESCRIPTION, PITCH, SITE_URL, TAGLINE } from "@/lib/brand";
import { LogoMark } from "@/components/logo";
import { PLANS, TRIAL_DAYS } from "@/lib/pricing";

export const metadata: Metadata = {
  title: `${BRAND} — ${TAGLINE}`,
  description: DESCRIPTION,
  alternates: { canonical: SITE_URL },
};

/**
 * Landing page.
 *
 * Structure follows how a sceptical visitor actually reads: what is this, how
 * does it work, why believe you, what does it cost, and is it safe with my
 * client's data. The client-data question is answered before the pricing table,
 * because for an agency it is the objection that stops the sale.
 */

const STEPS = [
  {
    n: "01",
    title: "Crawl the site",
    body: "We fetch every page you allow and check it against 40+ technical rules: titles, canonicals, headings, structured data, indexability, redirects, broken internal links. You see exactly what failed and why.",
  },
  {
    n: "02",
    title: "Connect Search Console",
    body: "One click, then read-only access to the queries and pages Google actually shows you. We store the access token encrypted and never write to your property.",
  },
  {
    n: "03",
    title: "Read the ranking",
    body: "Every finding is scored by clicks it should recover, divided by the hours to fix. A missing title on a page ranking 4th outranks a broken link on a page nobody visits.",
  },
];

const PROBLEMS = [
  "You now have 40 audit tools open and no idea which finding to fix first.",
  "Your agency client's crawl shows 300 issues. The retainer has two hours left.",
  "A page ranks on page 3 for a term it should own, and nothing flags it.",
  "Two pages compete for the same query, and they are cannibalising each other.",
];

export default function LandingPage() {
  return (
    <>
      <section className="hero marketing-hero">
        <div className="container">
          <p className="eyebrow">
            <LogoMark size={18} /> {BRAND}
          </p>
          <h1 className="hero-title">{TAGLINE}</h1>
          <p className="hero-lede">{DESCRIPTION}</p>

          <div className="hero-actions">
            <Link href="/app" className="button button-lg">
              Run a free audit
            </Link>
            <Link href="/pricing" className="button button-ghost button-lg">
              See pricing
            </Link>
          </div>

          <p className="small muted hero-note">
            {TRIAL_DAYS} days free. No card. Your client&apos;s Search Console
            data is never used to train anything.
          </p>
        </div>
      </section>

      <section className="section" id="how-it-works">
        <div className="container">
          <h2 className="section-heading">How it works</h2>
          <p className="section-lede">
            Three steps. The third one is the reason the tool exists.
          </p>

          <ol className="steps">
            {STEPS.map((step) => (
              <li key={step.n} className="step">
                <span className="step-n">{step.n}</span>
                <div>
                  <h3 className="step-title">{step.title}</h3>
                  <p className="step-body">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section section-alt">
        <div className="container">
          <h2 className="section-heading">The list is not the problem</h2>
          <div className="container-narrow">
            <p className="section-lede">{PITCH}</p>
          </div>

          <div className="problem-grid">
            {PROBLEMS.map((problem) => (
              <div key={problem} className="problem">
                <span className="problem-mark" aria-hidden="true">
                  ✕
                </span>
                <p>{problem}</p>
              </div>
            ))}
          </div>

          <div className="resolution">
            <p>
              <strong>Techia SEO gives you one number per finding:</strong> the
              clicks it stands to win back, over the hours it costs you. Sort by
              it and the next hour of work is already chosen.
            </p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <h2 className="section-heading">What it finds</h2>
          <p className="section-lede">
            Four detectors run against your Search Console data. Each one names a
            specific loss rather than a general best practice.
          </p>

          <div className="feature-grid">
            <div className="card feature">
              <h3 className="feature-title">CTR deficit</h3>
              <p>
                Pages ranking on page one whose click-through rate is well below
                what that position normally earns. The ranking is already won; the
                snippet is losing it.
              </p>
            </div>
            <div className="card feature">
              <h3 className="feature-title">Striking distance</h3>
              <p>
                Positions 4 to 20 with real impressions. Small gains here are the
                cheapest traffic available, because the page is already indexed
                and already close.
              </p>
            </div>
            <div className="card feature">
              <h3 className="feature-title">Cannibalisation</h3>
              <p>
                Two or more pages competing for the same query, so they split the
                clicks between them and neither reaches the top.
              </p>
            </div>
            <div className="card feature">
              <h3 className="feature-title">Zero-click decay</h3>
              <p>
                Queries earning impressions but no clicks, tracked over time. A
                rising trend here means the SERP is answering without sending
                anyone to you.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section section-alt">
        <div className="container">
          <h2 className="section-heading">Your clients&apos; data</h2>
          <div className="split">
            <div>
              <p>
                An SEO tool that reads a client&apos;s Search Console data is
                holding commercially sensitive information. That is treated as a
                constraint here, not a feature.
              </p>
              <ul className="check-list">
                <li>
                  Access is <strong>read-only</strong>. The tool cannot change
                  anything in your Search Console property.
                </li>
                <li>
                  Tokens are encrypted at rest with AES-256-GCM and are never
                  logged.
                </li>
                <li>
                  <strong>AI is opt-in per site</strong>, off by default, and
                  revocable. No report is generated without explicit consent.
                </li>
                <li>
                  Client query data is <strong>never used to train a model</strong>.
                  It is sent to the model for that one request and discarded.
                </li>
                <li>
                  Disconnecting removes the token. It is not retained &ldquo;in
                  case it is useful later&rdquo;.
                </li>
              </ul>
            </div>

            <div className="card aside-card">
              <h3 className="aside-title">On ranking claims</h3>
              <p>
                Every finding here is something verifiable from a page source or
                a Search Console export. That is a real limit: the tool tells you
                what is measurably wrong, and it does not promise a position
                afterwards.
              </p>
              <p className="small muted">
                This is written into the{" "}
                <Link href="/legal/terms">terms</Link> because a tool that
                implied guaranteed rankings would be making a promise it cannot
                keep.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="pricing-preview">
        <div className="container">
          <h2 className="section-heading">Pricing</h2>
          <p className="section-lede">
            Start free for {TRIAL_DAYS} days. Cancel by not paying, and your data
            stays readable until you delete it.
          </p>

          <div className="price-teaser">
            {PLANS.map((plan) => (
              <div
                key={plan.id}
                className={plan.highlighted ? "price-teaser-card is-featured" : "price-teaser-card"}
              >
                <h3 className="price-name">{plan.name}</h3>
                <p className="price-figure">
                  {plan.price}
                  <span className="price-per">{plan.pricePer}</span>
                </p>
                <p className="small muted">{plan.summary}</p>
              </div>
            ))}
          </div>

          <p className="center">
            <Link href="/pricing" className="button">
              Compare all plans
            </Link>
          </p>
        </div>
      </section>

      <section className="section section-alt" id="faq">
        <div className="container container-narrow">
          <h2 className="section-heading">Questions worth answering</h2>

          <details className="faq">
            <summary className="faq-q">
              Do I need to give you my Search Console password?
            </summary>
            <p className="faq-a">
              No. You authorise read-only access through Google&apos;s own OAuth
              screen, the same one you would use for any third-party tool. You can
              revoke it from your Google account at any time, or from inside the
              tool.
            </p>
          </details>

          <details className="faq">
            <summary className="faq-q">Where does the crawl happen?</summary>
            <p className="faq-a">
              On our servers, at the page limit you choose. We respect{" "}
              <code className="inline">robots.txt</code> and refuse to crawl
              private network addresses, so the tool cannot be pointed at
              something it should not reach.
            </p>
          </details>

          <details className="faq">
            <summary className="faq-q">
              What happens in the free trial if I exceed a limit?
            </summary>
            <p className="faq-a">
              The action is refused with a message saying which limit you hit.
              Nothing is silently truncated and nothing is charged. Your existing
              data and reports stay exactly where they are.
            </p>
          </details>

          <details className="faq">
            <summary className="faq-q">
              Will this replace my existing SEO tool?
            </summary>
            <p className="faq-a">
              Almost certainly not. It has no backlink index and no keyword
              volume database, because those cost money to build and we would
              rather not pretend. It covers the technical audit and the
              prioritisation step, which is where most small sites get stuck.
            </p>
          </details>

          <details className="faq">
            <summary className="faq-q">Is there an API?</summary>
            <p className="faq-a">
              Not yet. The audit and strategy endpoints exist internally and the
              Agency plan is where a documented API would sit, but shipping an
              unauthenticated endpoint would be worse than shipping none.
            </p>
          </details>
        </div>
      </section>

      <section className="section cta-section">
        <div className="container container-narrow center">
          <h2 className="section-heading">Find out what to fix first</h2>
          <p className="section-lede">
            Point it at a site. The first audit is free and takes about a minute.
          </p>
          <Link href="/app" className="button button-lg">
            Run a free audit
          </Link>
        </div>
      </section>
    </>
  );
}
