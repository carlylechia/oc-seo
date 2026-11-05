"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import type { MARKETING_NAV } from "@/lib/brand";
import { ThemeToggle } from "@/components/theme-toggle";

/**
 * The public header: links, the account control, and the mobile toggle.
 *
 * ## Why this is a client component and the rest of the shell is not
 *
 * `MarketingHeader` reads a session, which makes it a server component, and
 * only the *toggle* needs interactivity — a boolean and an `aria-expanded`. So
 * the whole header lives here with the interactivity, and receives its Logo as
 * `children` from the server parent. Nothing else about the header needs
 * JavaScript.
 *
 * ## Why the old mobile nav was broken
 *
 * Below 620px the previous version set `order: 3; width: 100%; overflow-x: auto`
 * on the link row. That is not a menu: you scrolled sideways through links to
 * find the page you wanted, with no indication of how many there were. This is a
 * disclosure — one button, one panel, closed by Escape, by clicking outside, or
 * by following a link.
 *
 * ## The three details that are easy to get wrong
 *
 * **Closed means unreachable.** The panel uses `visibility: hidden`, not
 * `display: none`, so it can transition — but `visibility` also removes the
 * links from the tab order. A panel that is visually hidden but still focusable
 * is one of the most common disclosure bugs, and screen-reader users hit it
 * first.
 *
 * **Escape closes, and focus returns to the toggle.** Without the return, focus
 * is left on a link that has just been hidden, and the next Tab press vanishes
 * into the page with no visible origin.
 *
 * **Resize past the breakpoint closes it.** Without this, opening the menu on a
 * phone and rotating to landscape leaves a panel hanging over a desktop layout
 * that no longer has a toggle to close it with.
 */

type NavItem = { readonly href: string; readonly label: string };

interface SiteHeaderProps {
  /** Links, passed from `MARKETING_NAV` so the source stays in one place. */
  items: readonly NavItem[];
  /** True when the visitor has a session — swaps "Sign in" for "Dashboard". */
  authed: boolean;
  /** The wordmark, rendered on the server. */
  children: React.ReactNode;
}

export function SiteHeader({ items, authed, children }: SiteHeaderProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const headerRef = useRef<HTMLElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };

    const onPointer = (event: MouseEvent) => {
      const header = headerRef.current;
      if (header && !header.contains(event.target as Node)) setOpen(false);
    };

    const onResize = () => {
      if (window.innerWidth > 900) setOpen(false);
    };

    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  return (
    <header className="marketing-header" ref={headerRef}>
      <div className="container marketing-header-inner">
        {children}

        <button
          type="button"
          ref={toggleRef}
          className="nav-toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="visually-hidden">{open ? "Close menu" : "Open menu"}</span>
          {/* Two glyphs in one button, swapped by CSS on `aria-expanded`. The
              labels differ so a screen reader says something useful rather than
              repeating "menu" in both states. */}
          <svg
            className="icon-menu"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          <svg
            className="icon-close"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        {/* `display: contents` on desktop promotes the two children into the
            header's flex row, so the drawer needs no separate desktop rules —
            there is effectively no drawer until there is a phone to hold it. */}
        <div id={panelId} className={`nav-drawer${open ? " is-open" : ""}`}>
          <nav className="marketing-nav" aria-label="Main">
            {items.map((item) => (
              <Link key={item.href} href={item.href} className="nav-link" onClick={close}>
                {item.label}
              </Link>
            ))}
          </nav>

          {/* Two destinations, because there are two jobs: the free scan is for
              someone who has never heard of us, the dashboard is for someone
              who already has an account. */}
          <div className="marketing-actions">
            <Link href="/scan" className="button button-sm nav-cta" onClick={close}>
              Scan your site
            </Link>
            {authed ? (
              <Link href="/app" className="nav-link nav-link-strong" onClick={close}>
                Dashboard
              </Link>
            ) : (
              <Link href="/signin" className="nav-link" onClick={close}>
                Sign in
              </Link>
            )}
          </div>
        </div>

        {/* Outside the drawer on purpose: the theme is a page-wide setting,
            not a navigation item, and it must be reachable without opening
            the mobile menu first. On desktop it sits after the action links;
            on mobile it sits beside the disclosure button. */}
        <ThemeToggle />
      </div>
    </header>
  );
}
