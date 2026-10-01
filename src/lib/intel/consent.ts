/**
 * Consent for third-party AI processing.
 *
 * Search Console data is a client's commercial information: it reveals what
 * they rank for, where their traffic comes from, and what they are trying to
 * sell. When a strategy report is generated, some of it is sent to an AI
 * provider.
 *
 * That is a data disclosure the client has to be told about, and for an agency
 * it is the agency that carries the obligation — not us. So consent is:
 *
 *   - explicit, never implied by connecting Search Console
 *   - per site, so one client's decision never applies to another's
 *   - revocable, and revocation takes effect immediately
 *   - enforced at the point of sending, not just described in the UI
 *
 * The defaults here are deliberately closed. Consent is opt-in; the analysis
 * layer works without it.
 */

export const AI_CONSENT_VERSION = "2026-10-01";

export interface ConsentState {
  granted: boolean;
  /** When consent was given, or null. */
  grantedAt: Date | null;
  /** Who gave it, for the record. */
  grantedBy: string | null;
  /** Version of the wording that was agreed to. */
  version: string | null;
}

/**
 * The wording shown alongside the checkbox.
 *
 * Deliberately specific: naming the provider and the fields avoids the vague
 * "we may use AI" phrasing that invalidates consent in practice.
 */
export const AI_CONSENT_DISCLOSURE = {
  version: AI_CONSENT_VERSION,
  summary: "Page URLs, search queries, and their performance metrics will be sent to our AI provider to generate written recommendations.",
  bullets: [
    "Your page URLs and the search queries they receive",
    "Clicks, impressions, click-through rate and average position for those queries",
    "The scores and findings the tool has computed from them",
  ],
  notes: [
    "This data is not used to train any model.",
    "It is sent only when you generate a written report, not on every sync.",
    "You can turn this off at any time; the scores, rankings and findings keep working either way.",
  ],
} as const;

/** Consent must be actively granted. */
export const ConsentGrantSchema = {
  granted: true,
} as const;

export type ConsentDecision =
  | { allowed: true }
  | { allowed: false; reason: string };

/**
 * Decide whether AI processing may proceed.
 *
 * Kept pure so the rule can be tested directly and reused by any caller that
 * might later try to bypass the gate.
 */
export function evaluateConsent(
  state: ConsentState,
  options: { aiEnabled: boolean },
): ConsentDecision {
  if (!options.aiEnabled) {
    return { allowed: false, reason: "AI generation is disabled on this deployment." };
  }

  if (!state.granted) {
    return {
      allowed: false,
      reason:
        "You have not consented to sending this site's data to an AI provider. " +
        "The rankings and findings below are still accurate — they are computed, not generated.",
    };
  }

  // A consent record written before the current wording was in force needs
  // re-agreement, otherwise we would be relying on terms the user never saw.
  if (state.version !== AI_CONSENT_VERSION) {
    return {
      allowed: false,
      reason:
        "The AI processing disclosure has changed since this site consented. " +
        "Please review and confirm it again.",
    };
  }

  return { allowed: true };
}