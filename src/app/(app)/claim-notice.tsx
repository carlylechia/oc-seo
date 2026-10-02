"use client";

import { useEffect, useState } from "react";

/**
 * One-shot confirmation after signing up.
 *
 * Reads the claim result the auth form left in `sessionStorage` and shows it
 * once. `sessionStorage` rather than `localStorage` on purpose: a message about
 * "the scans you just made" is only meaningful for the tab that made them, and
 * leaving it in `localStorage` would greet the user with it again tomorrow.
 */
export function ClaimNotice() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const stored = sessionStorage.getItem("claimMessage");
    if (!stored) return;
    sessionStorage.removeItem("claimMessage");
    // Set after paint so the element mounts with its content rather than
    // appearing mid-transition and sliding in from off-screen.
    setMessage(stored);
  }, []);

  if (!message) return null;

  return (
    <div className="claim-notice" role="status">
      <span className="claim-notice-mark" aria-hidden="true">
        ✓
      </span>
      <p>{message}</p>
    </div>
  );
}