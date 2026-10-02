/**
 * Single source of truth for the brand.
 *
 * Every user-visible string and every place the product identifies itself
 * reads from here, so a rename is one edit rather than a grep across the app.
 * That matters more than usual: the name is load-bearing for SEO, so having it
 * scattered through JSX means it drifts out of sync with itself.
 */

/** The product name, used in titles, the wordmark and the footer. */
export const BRAND = "Techia SEO";

/**
 * The parent company. Deliberately *not* part of the product name.
 *
 * An agency selling this to its clients wants the product name, not its
 * vendor's name. The company appears once in the footer as a maker credit and
 * as the entity named in the legal pages.
 */
export const COMPANY = "Techia Digital Solutions";

export const COMPANY_URL = "https://techiadigital.com";

/**
 * One-line positioning. Used in metadata, the hero, and the social card.
 *
 * Leads with the differentiating claim — ranking fixes by value per hour —
 * rather than "an SEO tool", because that is what separates this from every
 * free crawler and is the reason to pay.
 */
export const TAGLINE = "Know what to fix first.";

export const DESCRIPTION =
  "Crawl a site for technical SEO issues, then connect Search Console to rank every fix by the traffic it recovers per hour of your time.";

/** Long-form, for the landing page's closing argument. */
export const PITCH =
  "Most SEO tools hand you a list of problems and leave you to guess which ones matter. Techia SEO reads your Search Console alongside the crawl and ranks every issue by the clicks it should win back, divided by the hours it takes to fix. The first item on the list is the one to do today.";

/**
 * Canonical origin, used for metadataBase, canonical URLs and sitemaps.
 *
 * The fallback is the deployment slug, which carries the old "oc-seo" project
 * name. That is a Vercel project identifier, not part of the brand, and it will
 * change when this moves to a real domain — so set NEXT_PUBLIC_SITE_URL rather
 * than relying on it.
 */
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://oc-seo.vercel.app";

/** Support address, used in the footer and the legal pages. */
export const CONTACT_EMAIL = "techiacourses@gmail.com";

/** Primary navigation for the marketing shell. */
export const MARKETING_NAV = [
  { href: "/pricing", label: "Pricing" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#faq", label: "FAQ" },
] as const;

/**
 * Navigation for the signed-in app shell.
 *
 * Deliberately does **not** contain a "Dashboard" entry.
 *
 * The logo is the app's home link (it points at `/app`), so a "Dashboard" item
 * here is a second link to the identical destination sitting next to it. That was
 * the original complaint, and it survived the first fix: the duplicate was
 * removed from the markup and reintroduced by `APP_NAV`.
 *
 * `Pricing` stays because it is genuinely somewhere else. If the app grows more
 * sections, add them here — but never a link to `/app`.
 */
export const APP_NAV = [{ href: "/pricing", label: "Pricing" }] as const;
