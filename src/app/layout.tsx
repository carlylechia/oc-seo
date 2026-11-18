import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Playfair_Display } from "next/font/google";
import "./globals.css";
import { BRAND, COMPANY, DESCRIPTION, SITE_URL } from "@/lib/brand";
import { CookieNotice } from "@/components/cookie-notice";
import { GlobalLoader } from "@/components/global-loader";

/**
 * Root layout.
 *
 * Owns `<html>` and `<body>` and nothing else. Each route group supplies its own
 * shell — `(marketing)` for public pages, `(app)` for signed-in ones, `(auth)`
 * for the bare login form — because route groups do not nest and a document may
 * only be declared once.
 */

/**
 * Inter, self-hosted by `next/font` at build time.
 *
 * The previous stack was `ui-sans-serif, -apple-system, ...`, which renders
 * differently on every OS. That is why the marketing pages and the app felt like
 * two products: the same heading looked like Helvetica on a Mac and something
 * else entirely on Windows.
 *
 * Variable font, so weights 400–700 are one file and one request rather than one
 * per weight. `display: swap` with a matching fallback keeps first paint stable
 * instead of reflowing when the real font arrives.
 */
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
  // Trimmed to Latin. The full character set is several hundred kilobytes we
  // would never render, and the automatic fallback metric keeps the
  // system-substitute from being visibly wider while the font loads.
  adjustFontFallback: true,
});

/**
 * Playfair Display, for the display voice.
 *
 * A high-contrast transitional serif: delicate hairlines, dramatic thick/thin
 * modulation, and an italic with the calligraphic swashes the brief asks for.
 * It is loaded as a variable face with both styles, so a heading can move from
 * roman to italic without a second family or a synthesised slant.
 *
 * Deliberately scoped to display type — headings, the wordmark, prices, scores
 * and the ticker. Body copy, controls, tables and labels stay in Inter, because
 * Playfair's hairlines are beautiful at 68px and disappear at 13px on a dark
 * canvas. That split is what keeps the editorial character without trading
 * away the legibility the product needs.
 */
const display = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  style: ["normal", "italic"],
  adjustFontFallback: true,
});

/**
 * JetBrains Mono, for the code and tabular figures we already render.
 *
 * `JetBrains_Mono` rather than a generic `ui-monospace` because several places in
 * the UI show numbers in columns — scores, impressions, positions — and a font
 * with true tabular figures keeps those aligned. `monospace` is a request for
 * *some* fixed-pitch font and gives no such guarantee.
 */
const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  // Without this, Next warns and social cards build relative URLs, which Slack
  // and LinkedIn then refuse to render.
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${BRAND} — ${DESCRIPTION.split(".")[0]}`,
    template: `%s · ${BRAND}`,
  },
  description: DESCRIPTION,
  applicationName: BRAND,
  authors: [{ name: COMPANY }],
  openGraph: {
    type: "website",
    siteName: BRAND,
    title: `${BRAND} — ${DESCRIPTION.split(".")[0]}`,
    description: DESCRIPTION,
    url: SITE_URL,
  },
  twitter: {
    card: "summary_large_image",
    title: `${BRAND} — ${DESCRIPTION.split(".")[0]}`,
    description: DESCRIPTION,
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  // Two values rather than one: the browser chrome should match the theme the
  // page is about to paint, and `prefers-color-scheme` is the only signal
  // available before JavaScript runs. The toggle rewrites these tags when a
  // stored choice differs from the OS.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f9fc" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1120" },
  ],
  width: "device-width",
  initialScale: 1,
  // Zoom is not disabled — pinch-zoom staying available is an accessibility
  // requirement, and disabling it is a WCAG 1.4.4 failure.
};

/**
 * Runs before the first paint, in `<head>`.
 *
 * A theme chosen in React cannot paint until the bundle has parsed, which is
 * long enough to show a white page to someone who chose dark — the flash is
 * worse than having no dark mode. This is the smallest possible script that
 * reads the stored choice (falling back to the OS) and puts it on `<html>`
 * before the body exists.
 *
 * It is inline rather than a module on purpose: an external file would need a
 * round trip, which is exactly the delay being avoided. The `try` covers
 * browsers that throw on `localStorage` access in private mode; the CSS default
 * is a working light theme, so failure is graceful.
 *
 * Keep in step with `ThemeToggle`, which writes the same key.
 */
const THEME_SCRIPT = `(function(){try{var k="theme";var s=localStorage.getItem(k);var t=s==="light"||s==="dark"?s:(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");var r=document.documentElement;r.dataset.theme=t;r.style.colorScheme=t;}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    // The pre-paint script adds `data-theme` and an inline `color-scheme`
    // before React hydrates, so the server HTML and the first client render
    // intentionally differ on this element.
    <html
      lang="en-GB"
      className={`${inter.variable} ${mono.variable} ${display.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <GlobalLoader />
        {children}
        <CookieNotice />
      </body>
    </html>
  );
}