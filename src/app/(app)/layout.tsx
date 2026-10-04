import type { Metadata } from "next";
import { BRAND, DESCRIPTION, SITE_URL } from "@/lib/brand";
import { getAccountSummary } from "@/lib/auth/session";
import { canAdmin } from "@/lib/auth/admin";
import { loadAllSites } from "@/lib/site/overview";
import { AppShell } from "@/components/app-shell";

/**
 * App shell layout.
 *
 * The `<html>` and `<body>` tags live in the root layout, not here: Next
 * requires exactly one of each per route, and route groups do not nest. So this
 * is a plain wrapper and the document is defined once at the root.
 *
 * ## Why this does not redirect
 *
 * It deliberately reads the session rather than enforcing one. Each page keeps
 * its own check, because `/app` redirects to `/signin?next=/app` — and a
 * redirect from the *layout* would lose the query string, silently dropping the
 * deep link that sends a signed-out visitor back to where they were heading.
 *
 * When there is no session the shell renders empty and the page beneath it
 * redirects or 404s in the same request, so no stray chrome is ever sent.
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

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const account = await getAccountSummary();

  // Owner-scoped, so the sidebar can only ever list sites this account is
  // allowed to see — the same query the dashboard itself uses.
  const sites = account ? await loadAllSites() : [];

  return (
    <AppShell
      sites={sites.map((site) => ({
        id: site.id,
        name: site.name,
        origin: site.origin,
        score: site.latestCrawl?.score ?? null,
      }))}
      userName={account?.name ?? null}
      planLabel={account ? account.plan.name : "Trial"}
      isAdmin={account ? canAdmin(account.email, account.isAdmin) : false}
    >
      {children}
    </AppShell>
  );
}
