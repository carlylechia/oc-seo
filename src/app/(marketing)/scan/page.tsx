import Link from "next/link";
import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";
import { BrandGraphic } from "@/components/brand-graphic";
import { ScanForm } from "./scan-form";

export const metadata: Metadata = {
  title: "Free site scan",
  description:
    "Get a real technical SEO audit of any website in about a minute. No account, no card, and we do not sell your address.",
  alternates: { canonical: "/scan" },
};

/**
 * The free scan page.
 *
 * This is the funnel. The competitor asks for an email and then a card payment
 * before showing anything at all; giving a genuine audit away first is both the
 * better-converting version of the same funnel and the honest one.
 *
 * Claims on the page are deliberately specific: page count, timeframe, and what
 * we do with the address. A page saying "free scan, instant results" and then
 * crawling 200 pages or mailing the address to a list is the behaviour this
 * product is positioned against.
 */
export default function ScanPage() {
  return (
    <>
      <section className="section section-lead scan-hero">
        <div className="container container-narrow">
          <p className="eyebrow">Free</p>
          <h1 className="page-title">Find out what is holding your site back</h1>
          <p className="section-lede">
            Ten pages, about a minute, no account. You get the actual findings with
            the evidence — not a teaser and a sales call.
          </p>
        </div>
      </section>

      <section className="section scan-section">
        <div className="container container-narrow">
          <ScanForm />
        </div>
      </section>

      <section className="section section-alt">
        <div className="container container-narrow">
          <h2 className="section-heading">What you get</h2>

          <div className="feature-grid scan-benefits">
            <div className="card feature">
              <h3 className="feature-title">The findings themselves</h3>
              <p>
                Titles, meta descriptions, headings, canonicals, structured data,
                indexability, redirects and broken internal links. Each with the
                value we found and what it should be.
              </p>
            </div>
            <div className="card feature">
              <h3 className="feature-title">A score worth arguing with</h3>
              <p>
                0–100 from 40+ checks. It is a summary, not a verdict — the
                breakdown is what tells you whether to trust it.
              </p>
            </div>
            <div className="card feature">
              <h3 className="feature-title">An honest limit</h3>
              <p>
                This is a crawl of your public pages. It says nothing about
                backlinks, and it cannot promise a ranking. Anything claiming
                otherwise is selling something.
              </p>
            </div>
            <div className="card feature">
              <h3 className="feature-title">Your address, kept</h3>
              <p>
                Used to send this one report. Not sold, not passed to anyone, and
                product email is opt-in and off by default.
              </p>
            </div>
          </div>

          {/* The funnel closes on the full scene beside the upgrade line, so
              the text and the identity share the bottom of the page instead
              of the graphic floating alone above the fold. */}
          <div className="scan-closing">
            <div className="resolution scan-after">
              <p>
                <strong>Want more than ten pages?</strong> Creating an account gets
                you 100 pages per crawl, Search Console integration, and a ranking of
                every fix by the traffic it recovers per hour.{" "}
                <Link href="/signup">Start free</Link>.
              </p>
            </div>
            <BrandGraphic />
          </div>
        </div>
      </section>
    </>
  );
}
