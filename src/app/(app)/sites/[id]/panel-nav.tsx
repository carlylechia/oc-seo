"use client";

import { useEffect, useRef, useState } from "react";

/**
 * In-page section nav for the site workspace.
 *
 * ## Why it exists
 *
 * `/sites/[id]` is one document with seven panels in it — overview, Search
 * Console, keywords, competitors, briefs, strategy, findings. They are not
 * routes: each is a section of the same server render, so the only two honest
 * ways to move between them are scrolling and linking to a fragment. This is
 * the second one.
 *
 * A sidebar entry per panel would be the dishonest version. The rail would
 * suggest seven destinations and take six of them to a `#` that does not
 * exist, which is worse than no navigation at all because it promises
 * something the product does not have.
 *
 * ## The current marker
 *
 * `IntersectionObserver` marks the section you are actually in, and the link
 * carries `aria-current`. It matters that this is an *observer* and not a
 * scroll handler: a scroll handler runs on every frame and re-renders the
 * component each time, while an observer fires when a section actually
 * crosses a threshold — which is exactly when the answer changes.
 *
 * `rootMargin` pulls the activation line up to just under the sticky top bar,
 * so a heading hidden behind the chrome is not the thing you are told you
 * are looking at.
 */

interface PanelNavItem {
  /** Target `id`, without the hash. */
  id: string;
  label: string;
}

export function PanelNav({ items }: { items: PanelNavItem[] }) {
  const [current, setCurrent] = useState<string | null>(null);
  const navRef = useRef<HTMLElement | null>(null);

  // Set to `done` after the first observation so a section that is merely
  // *partly* visible on load does not steal the marker from the one at the
  // top of the viewport.
  const settled = useRef(false);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const nav = navRef.current;
    if (!nav) return;

    const links = Array.from(
      nav.querySelectorAll<HTMLAnchorElement>("a[href^='#']"),
    );
    const sections = links
      .map((link) => document.getElementById(link.hash.slice(1)))
      .filter((el): el is HTMLElement => el !== null);
    if (sections.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          // Nearest the activation line wins, not merely the first reported.
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length === 0) return;
        settled.current = true;
        setCurrent(visible[0]!.target.id);
      },
      {
        // The activation line sits just under the sticky top bar, so the
        // section you are reading is the one with its top edge above it.
        rootMargin: "-96px 0px -55% 0px",
        threshold: 0,
      },
    );

    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  }, [items]);

  // Before the observer reports anything, the first section is the honest
  // default — the page opens at the top of it.
  useEffect(() => {
    if (!settled.current) setCurrent((c) => c ?? items[0]?.id ?? null);
  }, [items]);

  return (
    <nav className="panel-nav" aria-label="Sections of this site" ref={navRef}>
      {items.map((item) => {
        const active = current === item.id;
        return (
          <a
            key={item.id}
            href={`#${item.id}`}
            className={active ? "is-current" : undefined}
            aria-current={active ? "true" : undefined}
            onClick={() => setCurrent(item.id)}
          >
            {item.label}
          </a>
        );
      })}
    </nav>
  );
}
