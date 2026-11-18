"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { PROCESS_KIND_HEADER, PROCESS_LABEL_HEADER } from "@/lib/ui/process-store";

/**
 * Remove a site from this account's list.
 *
 * A two-step confirm, not a dialog: the button turns into a yes/no pair with
 * the site's name repeated beside it, so the click that deletes is a second,
 * separate decision rather than a reflex. One click on "Remove" only arms
 * the control; a second, deliberate click on "Yes, remove" performs it. Fear
 * of a modal and impatience with a dialog both lose to a confirmation that
 * lives in the flow.
 *
 * The server side checks ownership again, so this button cannot be a
 * capability: it only reveals intent, and the row is only deleted when the
 * account actually owns it.
 */
export function RemoveSiteButton({ siteId, origin }: { siteId: string; origin: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  async function doRemove() {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/sites/${encodeURIComponent(siteId)}`, {
        method: "DELETE",
        headers: {
          [PROCESS_LABEL_HEADER]: `Removing ${origin}`,
          [PROCESS_KIND_HEADER]: "save",
        },
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setFailed(body.error ?? "Could not remove that site.");
        setBusy(false);
        setArmed(false);
        return;
      }
      // Refresh so the row disappears from the server-rendered table without
      // a manual reload.
      router.refresh();
    } catch {
      setFailed("Could not reach the server.");
      setBusy(false);
      setArmed(false);
    }
  }

  if (failed) {
    return <span className="form-error small">{failed}</span>;
  }

  if (!armed) {
    return (
      <button
        type="button"
        className="button button-ghost button-sm"
        onClick={() => setArmed(true)}
        aria-label={`Remove ${origin} from your sites`}
      >
        <Icon name="trash" size={15} /> Remove
      </button>
    );
  }

  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <span className="small muted">Remove {origin}?</span>
      <button
        type="button"
        className="button button-sm"
        onClick={doRemove}
        disabled={busy}
      >
        {busy ? (
          <>
            <Spinner /> Removing…
          </>
        ) : (
          "Yes, remove"
        )}
      </button>
      <button
        type="button"
        className="button button-ghost button-sm"
        onClick={() => setArmed(false)}
        disabled={busy}
      >
        Keep it
      </button>
    </span>
  );
}
