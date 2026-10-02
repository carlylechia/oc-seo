import type { Metadata, Viewport } from "next";
import "./globals.css";
import { BRAND, DESCRIPTION, SITE_URL } from "@/lib/brand";

/**
 * Root layout.
 *
 * Owns `<html>` and `<body>` and nothing else. Each route group supplies its own
 * shell — `(marketing)` for public pages, `(app)` for signed-in ones — because
 * route groups do not nest and a document may only be declared once.
 */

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
  authors: [{ name: "Techia Digital" }],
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
  themeColor: "#0b0d12",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
