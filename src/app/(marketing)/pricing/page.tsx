import Link from "next/link";
import type { Metadata } from "next";
import { CONTACT_EMAIL } from "@/lib/brand";
import { PLANS, TRIAL_DAYS, formatLimit, type Plan } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Pricing",
  description: `A ${TRIAL_DAYS}-day free trial, then Personal from £12 a month or Agency at £29. Cancel any time.`,
  alternates: { canonical: "/pricing" },
};

/**
 * Pricing page.
 *
 * Rendered entirely from `PLANS`, which is also what the limit checks read, so
 * the table and the enforcement cannot disagree. The comparison rows come from
 * the same limits rather than being written out by hand — a hand-written table
 * is how a pricing page ends up promising something the code does not do.
 */

const COMPARISON: { label: string; get: (p: Plan) => string }[] = [
  { label: "Sites tracked", get: (p) => formatLimit(p.limits.sites, "site") },
  { label: "Pages per crawl", get: (p) => formatLimit(p.limits.crawlPages, "page") },
  { label: "Search Console syncs per day", get: (p) => formatLimit(p.limits.syncsPerDay, "sync") },
  { label: "Connected properties", get: (p) => formatLimit(p.limits.properties, "property") },
  { label: "AI strategy reports per month", get: (p) => formatLimit(p.limits.aiReportsPerMonth, "report") },
  { label: "Team seats", get: (p) => formatLimit(p.limits.seats, "seat") },
];

export default function PricingPage() {
  return (
    <>
      <section className="section section-lead">
        <div className="container container-narrow center">
          <h1 className="page-title">Pricing</h1>
          <p className="section-lede">
            Every plan includes the full technical audit and the
            traffic-per-hour ranking. The differences are how much of it you can
            run.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="price-grid">
            {PLANS.map((plan) => (
              <div
                key={plan.id}
                className={plan.highlighted ? "price-card is-featured" : "price-card"}
              >
                {plan.highlighted ? (
                  <p className="price-flag">Most chosen</p>
                ) : null}

                <h2 className="price-name">{plan.name}</h2>
                <p className="price-figure">
                  {plan.price}
                  <span className="price-per">{plan.pricePer}</span>
                </p>
                <p className="small muted price-summary">{plan.summary}</p>

                <ul className="price-features">
                  {plan.features.map((feature) => (
                    <li key={feature}>
                      <span className="tick" aria-hidden="true">
                        ✓
                      </span>
                      {feature}
                    </li>
                  ))}
                </ul>

                <Link
                  href={plan.id === "agency" ? `/app?plan=${plan.id}` : "/app"}
                  className={plan.highlighted ? "button button-block" : "button button-ghost button-block"}
                >
                  {plan.cta ?? "Get started"}
                </Link>
              </div>
            ))}
          </div>

          <p className="small muted center pricing-note">
            Prices in GBP, excluding VAT. Cancel any time; there is no notice
            period and no data held hostage on the way out.
          </p>
        </div>
      </section>

      <section className="section section-alt">
        <div className="container">
          <h2 className="section-heading">Compare the limits</h2>

          <div className="card table-card overflow-x-auto">
            <table className="compare">
              <thead>
                <tr>
                  <th scope="col">Limit</th>
                  {PLANS.map((plan) => (
                    <th key={plan.id} scope="col">
                      {plan.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {COMPARISON.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    {PLANS.map((plan) => (
                      <td key={plan.id} className="compare-cell">
                        {row.get(plan)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container container-narrow">
          <h2 className="section-heading">What happens at a limit</h2>
          <p>
            The action is refused and the message names the limit you hit. Nothing
            is quietly truncated, nothing is billed over, and your existing audits
            and reports stay readable. Upgrading lifts the limit immediately
            &mdash; there is no mid-cycle proration to work out.
          </p>

          <div className="split">
            <div>
              <h3 className="aside-title">Refunds</h3>
              <p>
                If the tool does not find something worth fixing on your own site
                in the first {TRIAL_DAYS} days, tell us and we will refund
                the month. We would rather that than a subscription you forget
                about.
              </p>
            </div>
            <div>
              <h3 className="aside-title">More sites than Agency covers</h3>
              <p>
                Agency already includes unlimited sites and properties. If you
                need client logins, white-label reports or an SLA, that is a
                conversation rather than a price list &mdash; email{" "}
                <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
              </p>
            </div>
          </div>

          <div className="card notice-card">
            <h3 className="aside-title">How to actually pay</h3>
            <p>
              Accounts and card payments are not switched on yet. The limits above
              are enforced in the application and the trial runs in full, but
              there is no checkout to complete yet &mdash; so nothing is being
              charged and no card details are collected. Paying will follow once
              sign-in exists; the plan structure is already in place for it.
            </p>
            <Link href="/app" className="button button-sm">
              Use the free tier meanwhile
            </Link>
          </div>
        </div>
      </section>

      <section className="section section-alt">
        <div className="container container-narrow">
          <h2 className="section-heading">Pricing questions</h2>

          <details className="faq">
            <summary className="faq-q">
              What counts as a &ldquo;site&rdquo;?
            </summary>
            <p className="faq-a">
              One registrable domain. <code className="inline">www</code> and
              apex are the same site, so a site is never counted twice for the
              two forms of its own address.
            </p>
          </details>

          <details className="faq">
            <summary className="faq-q">
              Why is crawl size capped on every plan?
            </summary>
            <p className="faq-a">
              Because a crawl is real load on someone else&apos;s web server. An
              uncapped plan would make the tool cheap to point at a very large
              site and expensive for us to serve. If a cap is genuinely in your
              way, raise it and we will look at it.
            </p>
          </details>

          <details className="faq">
            <summary className="faq-q">
              Do I pay for the AI strategy reports?
            </summary>
            <p className="faq-a">
              They are included in the price. There is no per-report charge and no
              metering. Consent to send data to the model is still asked for per
              site, every time &mdash; that is a privacy decision, not a billing
              one.
            </p>
          </details>

          <details className="faq">
            <summary className="faq-q">Can I move a client between plans?</summary>
            <p className="faq-a">
              Yes. Each site is independent, so a plan change affects limits
              rather than data. Nothing about a client&apos;s audit is tied to
              which plan was active when it ran.
            </p>
          </details>
        </div>
      </section>
    </>
  );
}
