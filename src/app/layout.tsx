import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { BRAND, COMPANY, DESCRIPTION, SITE_URL } from "@/lib/brand";
import { CookieNotice } from "@/components/cookie-notice";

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
  themeColor: "#f7f9fc",
  width: "device-width",
  initialScale: 1,
  // Zoom is not disabled — pinch-zoom staying available is an accessibility
  // requirement, and disabling it is a WCAG 1.4.4 failure.
};


export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-GB" className={`${inter.variable} ${mono.variable}`}>
      <body>
        {children}
        <CookieNotice />
      </body>
    </html>
  );
}