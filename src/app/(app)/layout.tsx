import type { Metadata } from "next";
import { BRAND, DESCRIPTION, SITE_URL } from "@/lib/brand";
import { AppFooter, AppHeader } from "@/components/site-header";

/**
 * App shell layout.
 *
 * The `<html>` and `<body>` tags live in the root layout, not here: Next
 * requires exactly one of each per route, and route groups do not nest. So this
 * is a plain wrapper and the document is defined once at the root.
 */

export const metadata: Metadata = {
  title: {
    default: `${BRAND} — ${DESCRIPTION.split(".")[0]}`,
    template: `%s · ${BRAND}`,
  },
  robots: {
    // The app has no login, but it is not something to index either: the pages
    // are per-customer data and thin on their own. Marketing routes override
    // this back to indexable.
    index: false,
    follow: false,
  },
  alternates: { canonical: SITE_URL },
};

export default function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <AppHeader />
      <main className="app-main">{children}</main>
      <AppFooter />
    </>
  );
}
