import Link from "next/link";
import type { Metadata } from "next";
import { BRAND, DESCRIPTION, PITCH, SITE_URL, TAGLINE } from "@/lib/brand";
import { LogoMark } from "@/components/logo";
import { Icon, type IconName } from "@/components/icon";
import Image from "next/image";
import { Reveal } from "@/components/reveal";
import { PLANS, TRIAL_DAYS } from "@/lib/pricing";

export const metadata: Metadata = {
  // `absolute`, not a plain string. The root layout declares
  // `template: "%s · teChia SEO"`, which is correct for inner pages ("Pricing ·
  // teChia SEO") but appends the brand again to a title that already contains
  // it. As a plain string this rendered as:
  //   "teChia SEO — Know what to fix first. · teChia SEO"
  // `absolute` opts out of the template, which is what the homepage wants: it is
  // the root of the site, not a child of it.
  title: { absolute: `${BRAND} — ${TAGLINE}` },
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
 *
 * ## Copy discipline
 *
 * Every figure on this page is either a property of the product (40+ checks,
 * {TRIAL_DAYS} days) or is explicitly labelled as an example. Nothing here
 * promises a ranking, a traffic multiple, or a number of customers. The
 * "different" section compares two *shapes of output* — a list versus a plan —
 * and attributes no specific behaviour to any named competitor.
 */

const STEPS: { n: string; title: string; body: string; icon: IconName }[] = [
  {
    n: "01",
    icon: "crawl",
    title: "Crawl the site",
    body: "We fetch every page you allow and check it against 40+ technical rules: titles, canonicals, headings, structured data, indexability, redirects, broken internal links. You see exactly what failed and why.",
  },
  {
    n: "02",
    icon: "connect",
    title: "Connect Search Console",
    body: "One click, then read-only access to the queries and pages Google actually shows you. We store the access token encrypted and never write to your property.",
  },
  {
    n: "03",
    icon: "prioritise",
    title: "Read the ranking",
    body: "Every finding is scored by clicks it should recover, divided by the hours to fix. A missing title on a page ranking 4th outranks a broken link on a page nobody visits.",
  },
];

/**
 * Signal band items. Every phrase already appears elsewhere on this page with
 * its full context — the band is a rhythmic restatement, not a new claim.
 * That is why the section ships aria-hidden: a screen reader already hears
 * each of these once, where they belong.
 */
const TICKER_ITEMS = [
  "Clicks recovered per hour",
  "40+ technical checks",
  "Read-only Search Console access",
  "14 days free, no card",
  "Ranked fixes, not lists",
  "Client data never trains models",
  "Cancel by not paying",
];

const PROBLEMS = [
  "You now have 40 audit tools open and no idea which finding to fix first.",
  "Your agency client's crawl shows 300 issues. The retainer has two hours left.",
  "A page ranks on page 3 for a term it should own, and nothing flags it.",
  "Two pages compete for the same query, and they are cannibalising each other.",
];

/** Features. `icon` is decorative — the heading already names the thing. */
const FEATURES: { title: string; body: string; icon: IconName }[] = [
  {
    icon: "audit",
    title: "Audits the technical side",
    body: "40+ checks on every page you allow: titles, canonicals, headings, structured data, indexability, redirects, broken internal links. Each finding carries the value we found and what it should be.",
  },
  {
    icon: "prioritise",
    title: "Ranks the fixes by value",
    body: "Four detectors read your Search Console alongside the crawl and score every issue by clicks recovered per hour of work. A title rewrite that wins 300 clicks outranks a link campaign.",
  },
  {
    icon: "competitor",
    title: "Compares competitors",
    body: "Add the competitors you know about. We crawl each with the same code and the same rules, so the comparison is genuinely like-for-like — and we tell you where they are ahead too.",
  },
  {
    icon: "brief",
    title: "Writes content briefs",
    body: "Not articles — briefs. A specific query, the measured evidence behind it, and what we do not know. You already get impressions for some of these and earn nothing from them.",
  },
];

/**
 * The four detectors, each with a small graphic showing the *shape* of what it
 * looks for.
 *
 * These bars are illustrative and carry no values, no axis and no units, so
 * there is nothing on them that could be mistaken for a measurement. Their job
 * is to stop four cards about four abstract problems from looking identical.
 * The values are fixed rather than random so the page is the same on every
 * load — a visualisation that reshuffles each render reads as live data, and
 * this is not.
 */
const DETECTORS: {
  title: string;
  body: string;
  icon: IconName;
  viz: "position" | "split" | "decay";
  /** Heights 0–1, left to right. Only the shape is meaningful. */
  bars: number[];
  /** Indices rendered in the semantic highlight colour. */
  hot?: number[];
}[] = [
  {
    icon: "clicks",
    viz: "position",
    title: "CTR deficit",
    body: "Pages ranking on page one whose click-through rate is well below what that position normally earns. The ranking is already won; the snippet is losing it.",
    bars: [0.9, 0.82, 0.78, 0.4, 0.34, 0.46, 0.5, 0.54],
    hot: [3, 4],
  },
  {
    icon: "striking",
    viz: "position",
    title: "Striking distance",
    body: "Positions 4 to 20 with real impressions. Small gains here are the cheapest traffic available, because the page is already indexed and already close.",
    bars: [0.3, 0.36, 0.42, 0.72, 0.86, 0.78, 0.6, 0.44],
    hot: [3, 4, 5],
  },
  {
    icon: "cannibalise",
    viz: "split",
    title: "Cannibalisation",
    body: "Two or more pages competing for the same query, so they split the clicks between them and neither reaches the top.",
    bars: [0.6, 0.5],
  },
  {
    icon: "zero-click",
    viz: "decay",
    title: "Zero-click decay",
    body: "Queries earning impressions but no clicks, tracked over time. A rising trend here means the SERP is answering without sending anyone to you.",
    bars: [0.88, 0.8, 0.74, 0.6, 0.52, 0.4, 0.3, 0.22],
    hot: [6, 7],
  },
];

/**
 * Security guarantees. Each is a thing the product *does or does not do*,
 * stated as a single word plus one sentence of detail — all five are already
 * promised in the prose below, this just makes them findable.
 */
const SECURITY: {
  badge: string;
  icon: IconName;
  title: string;
  body: string;
}[] = [
  {
    badge: "Read-only",
    icon: "eye-off",
    title: "Cannot change your property",
    body: "Access is read-only. The tool cannot modify anything in your Search Console property — it can only read what Google shows you.",
  },
  {
    badge: "Encrypted",
    icon: "lock",
    title: "AES-256-GCM at rest",
    body: "Tokens are encrypted at rest with AES-256-GCM and are never logged. Disconnecting removes the token; it is not retained “in case it is useful later”.",
  },
  {
    badge: "AI opt-in",
    icon: "sliders",
    title: "Off by default, per site",
    body: "AI is opt-in per site, off by default, and revocable. No report is generated without explicit consent, and client query data is never used to train a model.",
  },
  {
    badge: "Disconnect",
    icon: "unlink",
    title: "One click, immediate",
    body: "Disconnect and the access is gone. Nothing is kept behind it, and your existing reports stay readable until you delete them.",
  },
];

export default function LandingPage() {
  return (
    <>
      <section className="hero marketing-hero">
        <div className="container">
          <div className="hero-grid">
            <div className="hero-copy">
              <p className="eyebrow">
                <LogoMark size={16} />
                Technical SEO · Search Console · Prioritised fixes
              </p>

              <h1 className="hero-title">
                Find the SEO fixes <em>worth doing first</em>.
              </h1>

              <p className="hero-lede">
                Audit your site, connect Search Console, and see which fixes can
                recover the most traffic for the least effort.
              </p>

              <div className="hero-actions">
                <Link href="/scan" className="button button-lg">
                  Scan your site free
                  <Icon name="arrow-right" size={17} />
                </Link>
                <Link href="/#how-it-works" className="button button-ghost button-lg">
                  See how it works
                </Link>
              </div>

              <p className="small muted hero-note">
                No account needed for the first scan. {TRIAL_DAYS} days free after
                that, no card. Your client&apos;s Search Console data is never used
                to train anything.
              </p>
            </div>

            {/* The product is for people: someone sits with the report and reads
                it over coffee. The photo carries that human, while the glow and
                overlay keep it inside the brand's colour world. */}
            <div className="hero-visual hero-visual-photo">
              <span className="hero-visual-glow" />
              <Image
                src="/images/hero-audit.jpg"
                alt="A professional reviewing SEO audit data on a laptop, with charts and notes on the desk"
                className="hero-photo"
                width={1200}
                height={800}
                priority
                sizes="(max-width: 980px) 100vw, 50vw"
              />
              <span className="hero-photo-overlay" aria-hidden="true" />
            </div>
          </div>
        </div>
      </section>

      {/* ---- signal band ----------------------------------------------------
          A ticker bridging the hero's promise and the journey's detail: the
          same truths, set in motion. Decorative repetition, hidden from
          assistive tech — each phrase lives once, with context, below. */}
      <section className="ticker-section" aria-hidden="true">
        <div className="ticker">
          <div className="ticker-track">
            {[0, 1].map((copy) => (
              <div className="ticker-group" key={copy}>
                {TICKER_ITEMS.map((item, index) => (
                  <span
                    className={
                      index % 2 === 0 ? "ticker-item" : "ticker-item is-hollow"
                    }
                    key={item}
                  >
                    {item}
                    <span className="ticker-dot" />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---- 1. the journey ------------------------------------------------ */}
      <section className="section" id="how-it-works">
        <div className="container">
          <Reveal className="section-head">
            <p className="section-label">How it works</p>
            <h2 className="section-heading">Three steps, about a minute</h2>
            <p className="section-lede">
              The third one is the reason the tool exists.
            </p>
          </Reveal>

          <ol className="steps">
            {STEPS.map((step, index) => (
              <Reveal as="li" key={step.n} i={index} className="step">
                <span className="step-marker">
                  <span className="step-n">{step.n}</span>
                  <span className="step-icon">
                    <Icon name={step.icon} size={17} />
                  </span>
                </span>
                <div>
                  <h3 className="step-title">{step.title}</h3>
                  <p className="step-body">{step.body}</p>
                </div>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      {/* ---- 2. why it is hard --------------------------------------------- */}
      <section className="section section-alt">
        <div className="container">
          <Reveal className="section-head">
            <p className="section-label">The problem</p>
            <h2 className="section-heading">The list is not the problem</h2>
            <div className="container-narrow">
              <p className="section-lede">{PITCH}</p>
            </div>
          </Reveal>

          <div className="problem-grid">
            {PROBLEMS.map((problem, index) => (
              <Reveal key={problem} i={index} className="problem">
                <span className="problem-mark" aria-hidden="true">
                  ✕
                </span>
                <p>{problem}</p>
              </Reveal>
            ))}
          </div>

          <Reveal className="resolution">
            <p>
              <strong>teChia SEO gives you one number per finding:</strong> the
              clicks it stands to win back, over the hours it costs you. Sort by
              it and the next hour of work is already chosen.
            </p>
          </Reveal>
        </div>
      </section>

      {/* ---- 3. how this is different -------------------------------------- */}
      <section className="section" id="different">
        <div className="container">
          <Reveal className="section-head">
            <p className="section-label">How is this different?</p>
            <h2 className="section-heading">A list of problems, or a ranked plan</h2>
            <p className="section-lede">
              Both outputs come from the same crawl. The difference is what you
              are expected to do next.
            </p>
          </Reveal>

          <div className="diff">
            <Reveal i={0} className="diff-panel diff-panel-before">
              <span className="diff-icon">
                <Icon name="audit" size={20} />
              </span>
              <p className="diff-kicker">What a list looks like</p>
              <h3 className="diff-title">Three hundred issues, sorted by severity</h3>
              <ul className="diff-list">
                <li>
                  <span className="diff-mark" aria-hidden="true">
                    <Icon name="minus" size={16} />
                  </span>
                  <span>
                    Every finding has a <strong>severity</strong>, which is how
                    bad it is — not how much it is worth.
                  </span>
                </li>
                <li>
                  <span className="diff-mark" aria-hidden="true">
                    <Icon name="minus" size={16} />
                  </span>
                  <span>
                    The order is <strong>the tool&apos;s opinion</strong>, and it
                    is the same order for every site it crawls.
                  </span>
                </li>
                <li>
                  <span className="diff-mark" aria-hidden="true">
                    <Icon name="minus" size={16} />
                  </span>
                  <span>
                    Someone still has to decide{" "}
                    <strong>what to do in the two hours you have</strong>.
                  </span>
                </li>
              </ul>
            </Reveal>

            <div className="diff-arrow" aria-hidden="true">
              <Icon name="arrow-right" size={26} />
            </div>

            <Reveal i={1} className="diff-panel diff-panel-after">
              <span className="diff-icon">
                <Icon name="prioritise" size={20} />
              </span>
              <p className="diff-kicker">What a plan looks like</p>
              <h3 className="diff-title">One number per finding, and a first item</h3>
              <ul className="diff-list">
                <li>
                  <span className="diff-mark" aria-hidden="true">
                    <Icon name="check" size={16} />
                  </span>
                  <span>
                    Every finding carries{" "}
                    <strong>clicks recovered ÷ hours to fix</strong>, computed
                    from your own Search Console data.
                  </span>
                </li>
                <li>
                  <span className="diff-mark" aria-hidden="true">
                    <Icon name="check" size={16} />
                  </span>
                  <span>
                    The order is <strong>specific to your site</strong>, because
                    it is derived from what your pages already earn.
                  </span>
                </li>
                <li>
                  <span className="diff-mark" aria-hidden="true">
                    <Icon name="check" size={16} />
                  </span>
                  <span>
                    The top of the list <strong>is today&apos;s job</strong>. No
                    deciding left to do.
                  </span>
                </li>
              </ul>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ---- 4. what it does ----------------------------------------------- */}
      <section className="section section-alt" id="features">
        <div className="container">
          <Reveal className="section-head">
            <p className="section-label">What it does</p>
            <h2 className="section-heading">Four things, no paid data behind them</h2>
            <p className="section-lede">
              Each one is built on data we already hold. No paid data provider is
              required for any of it.
            </p>
          </Reveal>

          <div className="feature-grid">
            {FEATURES.map((feature, index) => (
              <Reveal key={feature.title} i={index} className="card feature">
                <span className="feature-icon">
                  <Icon name={feature.icon} size={20} />
                </span>
                <h3 className="feature-title">{feature.title}</h3>
                <p>{feature.body}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ---- 5. what it finds ---------------------------------------------- */}
      <section className="section" id="detectors">
        <div className="container">
          <Reveal className="section-head">
            <p className="section-label">What it finds</p>
            <h2 className="section-heading">Four detectors, four specific losses</h2>
            <p className="section-lede">
              Each one runs against your Search Console data and names a specific
              loss rather than a general best practice. The graphics below show
              the shape each detector looks for — they are illustrative and carry
              no values.
            </p>
          </Reveal>

          <div className="feature-grid">
            {DETECTORS.map((detector, index) => (
              <Reveal key={detector.title} i={index} className="card feature">
                <span className="feature-icon">
                  <Icon name={detector.icon} size={20} />
                </span>

                <div className="detector-viz" aria-hidden="true">
                  {detector.viz === "split" ? (
                    <span className="detector-split">
                      <i style={{ width: "46%" }} />
                      <i style={{ width: "34%" }} />
                    </span>
                  ) : (
                    detector.bars.map((height, barIndex) => (
                      <span
                        key={barIndex}
                        className={
                          detector.hot?.includes(barIndex) ? "is-hot" : undefined
                        }
                        style={{ height: `${Math.round(height * 100)}%` }}
                      />
                    ))
                  )}
                </div>

                <h3 className="feature-title">{detector.title}</h3>
                <p>{detector.body}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ---- 6. safety ------------------------------------------------------ */}
      <section className="section section-alt" id="security">
        <div className="container">
          <Reveal className="section-head">
            <p className="section-label">Your clients&apos; data</p>
            <h2 className="section-heading">Four promises, in writing</h2>
            <p className="section-lede">
              An SEO tool that reads a client&apos;s Search Console data is
              holding commercially sensitive information. That is treated as a
              constraint here, not a feature.
            </p>
          </Reveal>

          <div className="security-grid">
            {SECURITY.map((item, index) => (
              <Reveal key={item.badge} i={index} className="security-card">
                <span className="security-badge">{item.badge}</span>
                <span className="security-icon">
                  <Icon name={item.icon} size={19} />
                </span>
                <h3 className="security-title">{item.title}</h3>
                <p>{item.body}</p>
              </Reveal>
            ))}
          </div>

          <div className="split security-tail">
            <div>
              <h3 className="aside-title">What is never done with it</h3>
              <ul className="check-list">
                <li>
                  Client query data is <strong>never used to train a model</strong>.
                  It is sent to the model for that one request and discarded.
                </li>
                <li>
                  We do not sell, share or broker the data — there is no
                  second customer for it to be useful to.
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

      {/* ---- 7. pricing ----------------------------------------------------- */}
      <section className="section" id="pricing-preview">
        <div className="container">
          <Reveal className="section-head">
            <p className="section-label">Pricing</p>
            <h2 className="section-heading">Start free for {TRIAL_DAYS} days</h2>
            <p className="section-lede">
              Cancel by not paying, and your data stays readable until you delete
              it.
            </p>
          </Reveal>

          <div className="price-teaser">
            {PLANS.map((plan, index) => (
              <Reveal
                key={plan.id}
                i={index}
                className={
                  plan.highlighted
                    ? "price-teaser-card is-featured"
                    : "price-teaser-card"
                }
              >
                <h3 className="price-name">{plan.name}</h3>
                <p className="price-figure">
                  {plan.price}
                  <span className="price-per">{plan.pricePer}</span>
                </p>
                <p className="small muted">{plan.summary}</p>
              </Reveal>
            ))}
          </div>

          <p className="center">
            <Link href="/pricing" className="button button-ghost">
              Compare all plans
              <Icon name="arrow-right" size={16} />
            </Link>
          </p>
        </div>
      </section>

      {/* ---- 8. questions --------------------------------------------------- */}
      <section className="section section-alt" id="faq">
        <div className="container container-narrow">
          <Reveal className="section-head">
            <p className="section-label">FAQ</p>
            <h2 className="section-heading">Questions worth answering</h2>
          </Reveal>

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
            <summary className="faq-q">Will it write my blog for me?</summary>
            <p className="faq-a">
              No, and that is deliberate. Google penalises content produced at
              volume to chase rankings rather than readers — of 220 sites publicly
              using AI content tools, more than half lost a third of their traffic
              or more. It writes <em>briefs</em> instead: the query, the evidence
              behind it, and what to cover. The judgement stays with you.
            </p>
          </details>

          <details className="faq">
            <summary className="faq-q">
              Do you show keyword search volumes?
            </summary>
            <p className="faq-a">
              Only when a volume provider is connected, and then every figure is
              attributed to its source. Google does not publish volume data for
              free, so when we have not measured something we say{" "}
              <em>not measured</em>. We never show a zero for a phrase nobody has
              bought data on.
            </p>
          </details>

          <details className="faq">
            <summary className="faq-q">
              Will it tell me who outranks me?
            </summary>
            <p className="faq-a">
              No. That needs search-result data, and Google does not publish it. We
              compare you against the competitors you name by crawling both with
              identical rules — which is honest and free. Anyone claiming to know
              your competitors&apos; rankings from a crawl is guessing.
            </p>
          </details>

          <details className="faq">
            <summary className="faq-q">
              Do you buy backlinks for me?
            </summary>
            <p className="faq-a">
              No, and we would talk you out of it if we could. Paid links that
              pass ranking value break Google&apos;s spam policy, and the ones
              that do comply carry{" "}
              <code className="inline">rel=&quot;sponsored&quot;</code>, which
              means they pass nothing at all. So we find the outreach that works
              instead: unlinked mentions, broken links worth fixing, and where
              competitors are cited and you are not.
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

      {/* ---- 9. closing ------------------------------------------------------ */}
      <section className="section cta-section">
        <div className="container container-narrow center">
          <h2 className="section-heading">Find out what to fix first</h2>
          <p className="section-lede">
            Point it at a site. The first audit is free and takes about a minute.
          </p>
          <Link href="/scan" className="button button-lg">
            Scan your site free
            <Icon name="arrow-right" size={17} />
          </Link>
          <p className="small muted hero-note">
            No account, no card, and we do not sell your address.
          </p>
        </div>
      </section>
    </>
  );
}
