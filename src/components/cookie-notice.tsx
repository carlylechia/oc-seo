"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

/**
 * Cookie notice.
 *
 * ## Why this exists at all
 *
 * We set exactly one cookie — the session cookie, without which sign-in cannot
 * work. Under UK and EU rules strictly necessary cookies do not require consent.
 *
 * So this is deliberately **not** a consent dialog with Accept / Reject that
 * gates the page. There is nothing to reject: there is no analytics, no tag
 * manager, no pixel, no retargeting and no third-party script. A dialog
 * offering to refuse the only cookie we set would be theatre, and would make the
 * one thing a user actually needs — the login form — harder to reach.
 *
 * It is a **transparency notice**: here is what we set, here is why, here is how
 * to refuse it (delete our data and don't log in), and here is the full policy.
 * That is the honest version, and it is also the version that reads as
 * trustworthy.
 *
 * Dismissed state is remembered in `localStorage` so it appears once rather than
 * on every page view.
 */

const STORAGE_KEY = "cookie-notice-dismissed";

export function CookieNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY)) return;
    } catch {
      // Private browsing can throw on localStorage access. Showing the notice
      // every time is better than crashing or silently hiding it.
    }
    // Plain setState, no `requestAnimationFrame`.
    //
    // This used to wait on a rAF so the slide-up animation would have a frame to
    // play in. That was unnecessary — a freshly-inserted element always runs its
    // CSS animation — and actively harmful: **rAF does not fire in a hidden tab.**
    // Anyone who opened the site in a background tab, or switched away while it
    // loaded, would never see the notice at all until they happened to focus the
    // tab, at which point it would slide in unexpectedly. A notice that silently
    // fails to appear is worse than no notice.
    setVisible(true);
  }, []);

  function dismiss() {
    setVisible(false);
    try {
      localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      /* nothing we can do, and nothing that matters */
    }
  }

  if (!visible) return null;

  return (
    <div className="cookie-notice" role="region" aria-label="Cookie notice">
      <div className="cookie-notice-inner">
        <p className="cookie-notice-text">
          <strong>One cookie, and it is necessary.</strong> We set a session
          cookie so you can stay signed in. No analytics, no advertising, no
          tracking, no third-party scripts.{" "}
          <Link href="/legal/privacy" className="cookie-notice-link">
            Read the privacy policy
          </Link>
          .
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="button button-sm cookie-notice-dismiss"
        >
          Understood
        </button>
      </div>
    </div>
  );
}