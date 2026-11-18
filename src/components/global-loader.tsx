"use client";

import { useEffect, useState } from "react";

/**
 * A thin bar at the top of the viewport that moves whenever a request is in
 * flight — audits, reruns, Search Console syncs, report emails, route
 * transitions. It wraps `window.fetch` so every call site is covered without
 * having to thread a loading flag through each one, and it disappears as soon
 * as the last request resolves.
 *
 * It is deliberately non-blocking: the page stays interactive while it runs, so
 * a long audit does not freeze the UI. The bar only says "work is happening".
 */
export function GlobalLoader() {
  const [pending, setPending] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.fetch !== "function") return;

    const original = window.fetch.bind(window);
    let count = 0;

    function setCount(next: number) {
      count = next;
      setPending(next);
    }

    window.fetch = async (...args: Parameters<typeof fetch>) => {
      setCount(count + 1);
      try {
        return await original(...args);
      } finally {
        setCount(Math.max(0, count - 1));
      }
    };

    return () => {
      window.fetch = original;
    };
  }, []);

  if (pending <= 0) return null;

  return (
    <div className="global-loader" role="progressbar" aria-label="Loading" aria-busy="true">
      <span className="global-loader-bar" />
    </div>
  );
}
