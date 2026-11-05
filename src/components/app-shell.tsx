"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { APP_NAV } from "@/lib/brand";
import { Logo } from "@/components/logo";
import { Icon, type IconName } from "@/components/icon";
import { SignOutButton } from "@/components/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";

/**
 * The signed-in shell: sidebar, top bar, main.
 *
 * ## Why the sidebar is short
 *
 * The obvious design is a long rail — Overview, Sites, Audits, Search Console,
 * Competitors, Content briefs, Strategy, Settings. Almost none of those are
 * routes in this application. Search Console, competitors, briefs, keywords and
 * strategy are panels on one site's page; Settings does not exist. Rendering
 * eight entries where three go somewhere real is how a dashboard teaches people
 * to click things that do nothing.
 *
 * So the rail carries what is actually navigable: Overview, then this
 * account's own sites, each one a real destination. Everything else lives
 * inside the site it belongs to.
 *
 * ## Why it is a client component
 *
 * Three pieces of state, all of which belong to the shell rather than to any
 * page: whether the mobile drawer is open, which link is current (from
 * `usePathname`), and the scroll position of the top bar. The data — the site
 * list, the account, the plan — is fetched on the server and passed in, so the
 * sites a user can see are still decided by the same owner-scoped query as
 * everywhere else.
 */

export interface SidebarSite {
  id: string;
  name: string | null;
  origin: string;
  /** Latest crawl score, or null when nothing has finished yet. */
  score: number | null;
}

interface AppShellProps {
  sites: SidebarSite[];
  /** Display name. The email lives only in the profile page, never in chrome. */
  userName: string | null;
  planLabel: string;
  /** Set when the account is an admin: only those see the Admin rail link. */
  isAdmin?: boolean;
  children: React.ReactNode;
}

/** Human label for the current route. Derived, so it can never disagree with reality. */
function titleFor(pathname: string, sites: SidebarSite[]): string {
  if (pathname === "/app") return "Overview";
  if (pathname === "/profile") return "Profile";
  // One entry per admin screen rather than a blanket "/admin" match: with six of
  // them, a top bar that always said "Admin" gave no way to tell which page you
  // were on, and these are the pages where that matters most.
  const adminTitles: [string, string][] = [
    ["/admin/users", "Users"],
    ["/admin/requests", "Upgrade requests"],
    ["/admin/sites", "Sites"],
    ["/admin/admins", "Admins"],
    ["/admin/email", "Email"],
  ];
  for (const [prefix, title] of adminTitles) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return title;
  }
  if (pathname.startsWith("/admin")) return "Admin";

  const site = sites.find((s) => pathname.startsWith(`/sites/${s.id}`));
  if (site) return site.name ?? site.origin;

  if (pathname.startsWith("/audits/")) return "Audit report";
  if (pathname.startsWith("/gsc/")) return "Search Console";
  return "";
}

export function AppShell({ sites, userName, planLabel, isAdmin = false, children }: AppShellProps) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  // Escape closes the mobile drawer and returns focus to the control that
  // opened it. Without the return, focus is left inside a panel that has just
  // slid off-screen and the next Tab press disappears with no visible origin.
  useEffect(() => {
    if (!drawerOpen) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onPointer = (event: MouseEvent) => {
      const shell = shellRef.current;
      if (shell) {
        const sidebar = shell.querySelector(".app-sidebar");
        const target = event.target as Node;
        if (sidebar?.contains(target) || toggleRef.current?.contains(target)) return;
      }
      setDrawerOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth > 900) setDrawerOpen(false);
    };

    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
      window.removeEventListener("resize", onResize);
    };
  }, [drawerOpen]);

  // Following a link closes the drawer. Without this the panel stays open over
  // the page you just navigated to.
  useEffect(() => setDrawerOpen(false), [pathname]);

  // Top bar picks up a shadow only once content is underneath it.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const title = titleFor(pathname, sites);
  const onOverview = pathname === "/app";
  const onProfile = pathname === "/profile";

  return (
    <div
      className={`app-shell${drawerOpen ? " is-drawer-open" : ""}`}
      ref={shellRef}
    >
      <aside className="app-sidebar" id="app-sidebar">
        <div className="app-sidebar-brand">
          <Logo href="/app" />
        </div>

        <nav aria-label="Main">
          <Link
            href="/app"
            className={`side-link${onOverview ? " is-current" : ""}`}
            aria-current={onOverview ? "page" : undefined}
            title="Overview"
          >
            <Icon name="dashboard" size={18} />
            <span>Overview</span>
          </Link>

          {sites.length > 0 ? (
            <>
              <p className="app-sidebar-section" id="sites-label">
                Your sites
              </p>
              <ul className="side-list" aria-labelledby="sites-label">
                {sites.map((site) => {
                  const current = pathname.startsWith(`/sites/${site.id}`);
                  const tone =
                    site.score === null
                      ? ""
                      : site.score >= 80
                        ? " is-good"
                        : site.score >= 50
                          ? " is-warn"
                          : " is-bad";

                  return (
                    <li key={site.id}>
                      <Link
                        href={`/sites/${site.id}`}
                        className={`side-link${current ? " is-current" : ""}`}
                        aria-current={current ? "page" : undefined}
                        title={site.name ?? site.origin}
                      >
                        <span className={`side-site-dot${tone}`} aria-hidden="true" />
                        <span className="side-site-name">{site.name ?? site.origin}</span>
                        {site.score !== null ? (
                          <span className="side-count">{site.score}</span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="side-empty">
              No sites yet.{" "}
              <Link href="/scan">
                Run a scan
              </Link>{" "}
              and it will appear here.
            </p>
          )}
        </nav>

        <div className="app-sidebar-foot">
          {isAdmin ? (
            <Link
              href="/admin"
              className={`side-link${pathname.startsWith("/admin") ? " is-current" : ""}`}
              aria-current={pathname.startsWith("/admin") ? "page" : undefined}
              title="Admin"
            >
              <Icon name="settings" size={18} />
              <span>Admin</span>
            </Link>
          ) : null}
          <Link
            href="/profile"
            className={`side-link${onProfile ? " is-current" : ""}`}
            aria-current={onProfile ? "page" : undefined}
            title="Profile"
          >
            <Icon name="settings" size={18} />
            <span>Profile</span>
          </Link>

          {APP_NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="side-link"
              title={item.label}
            >
              <Icon name="pricing" size={18} />
              <span>{item.label}</span>
            </Link>
          ))}

          {userName ? (
            <div className="side-account">
              {/* The name, not the address. An email in persistent chrome is
                  readable over a shoulder and in every screenshot; it belongs
                  in the profile page, behind one click, not in the rail. */}
              <Link href="/profile" className="side-account-name" title={userName}>
                {userName}
              </Link>
              <SignOutButton />
            </div>
          ) : null}
        </div>
      </aside>

      {/* Scrim only exists while the drawer is open; `hidden` rather than a
          media query so it never sits over the desktop layout. */}
      {drawerOpen ? (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="Close menu"
          onClick={closeDrawer}
        />
      ) : null}

      <div className="app-body">
        <header className={`app-topbar${scrolled ? " is-scrolled" : ""}`}>
          <button
            type="button"
            ref={toggleRef}
            className="nav-toggle app-drawer-toggle"
            aria-expanded={drawerOpen}
            aria-controls="app-sidebar"
            onClick={() => setDrawerOpen((value) => !value)}
          >
            <span className="visually-hidden">
              {drawerOpen ? "Close navigation" : "Open navigation"}
            </span>
            <Icon name={drawerOpen ? "close" : "menu"} size={20} />
          </button>

          {title ? <h1 className="app-topbar-title">{title}</h1> : null}

          {/* Only the plan here. The account email belongs to the sidebar's
              account block — showing it in both places would be the same
              information twice, and the top bar's job is to say *where* you
              are, not *who* you are. */}
          <div className="app-topbar-meta">
            <ThemeToggle />
            <span className="plan-chip">{planLabel}</span>
          </div>
        </header>

        <main className="app-main">{children}</main>

        <footer className="app-footer">
          <p className="footer-links">
            <Link href="/legal/terms">Terms</Link> ·{" "}
            <Link href="/legal/privacy">Privacy</Link> ·{" "}
            <Link href="/">Back to the website</Link>
          </p>
          <p className="small muted footer-disclaimer">
            teChia SEO describes issues verifiable from a page source. It is not
            a guarantee of search rankings.
          </p>
        </footer>
      </div>
    </div>
  );
}

/** Icon names referenced by the shell, re-exported so the set stays discoverable. */
export type ShellIcon = Extract<IconName, "dashboard" | "pricing" | "menu" | "close">;
