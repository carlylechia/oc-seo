import { SITE_URL } from "@/lib/brand";

/**
 * Is email actually working, and if not, what exactly is missing?
 *
 * ## Why this exists
 *
 * "Email is not configured" is not an actionable error message, and it was the
 * only message this product had. Four different states all produced it:
 *
 * - No `RESEND_API_KEY`.
 * - No `EMAIL_FROM`.
 * - `EMAIL_FROM` on Resend's shared `onboarding@resend.dev`, which accepts mail
 *   **only to the address that owns the API key**. Configured, and useless for
 *   every customer.
 * - `EMAIL_FROM` on a domain that is not verified in Resend, so every send fails
 *   at the provider.
 *
 * The fourth is the one that matters for the next step: buying a domain and
 * setting `EMAIL_FROM` to it is *not* enough — the domain also has to be
 * verified in Resend, and until it is, every message bounces. A console that
 * said only "configured" would send the operator confidently into that.
 *
 * ## What it deliberately does not do
 *
 * It does not check DNS. Whether SPF and DKIM are published correctly is not
 * knowable from this application, and guessing would be worse than saying so —
 * a check that returned "looks fine" while the domain was unverified would be a
 * lie. The console says what to configure and lets the operator send a test,
 * because a real send is the only real proof.
 */

export interface EmailReadiness {
  /** A message can actually leave this deployment. */
  sending: boolean;
  /** Keys present, in the order they have to be fixed. */
  hasApiKey: boolean;
  hasFrom: boolean;
  from: string | null;
  /** Host of `EMAIL_FROM`, e.g. `reports.techiadigital.com`. */
  fromDomain: string | null;
  /** Host of `NEXT_PUBLIC_SITE_URL`. */
  siteDomain: string | null;

  /**
   * Resend's shared onboarding domain. Only delivers to the account's own
   * address, which makes it useless for customer-facing mail and is the single
   * most likely thing to be left in place by accident.
   */
  usesOnboardingDomain: boolean;
  /** `EMAIL_FROM`'s host is not the site's host. Not fatal, often intended. */
  fromDomainDiffers: boolean;
  /** The site is still on a `*.vercel.app` slug, so links will say so. */
  siteIsDeploymentSlug: boolean;

  /** True when a customer's address is the only one that would be delivered to. */
  onboardingRestrictsRecipient: boolean;

  /**
   * The one address a self-test is permitted to, while still on the onboarding
   * domain. Null when unset or when a real domain is in use.
   *
   * ## Why this exists
   *
   * Resend's onboarding domain refuses to deliver to anyone but the API key's
   * owner, so refusing to send *anything* on it is the right default — but it
   * makes setup untestable. The operator has a key, has not bought a domain
   * yet, and has no way to confirm that the key works, the templates render, or
   * that the admin console is wired correctly. That is the state this project is
   * in right now.
   *
   * So: one explicitly configured address, opt-in, named by the operator. It
   * cannot reach a customer by accident because it is a single literal they
   * chose, and customer-facing senders still refuse to use the onboarding
   * domain. The console labels it as a self-test rather than presenting it as
   * email working.
   */
  selfTestTo: string | null;
  /** True when a self-test can be sent right now, onboarding domain or not. */
  canSelfTest: boolean;

  /**
   * Ordered, human-readable. Empty means nothing is wrong.
   *
   * Strictly: things that are **wrong and fixable**. A correctly configured
   * deployment on a domain nobody has confirmed in Resend is not in here — that
   * is a `caveats` entry, not a problem, and conflating them would leave the
   * console reading "1 to fix" permanently on a deployment that is configured
   * perfectly well.
   */
  problems: string[];
  /**
   * What cannot be checked from this application. Kept separate so it can be
   * shown as context rather than as an alarm — a red count an operator can do
   * nothing about trains people to ignore red counts.
   */
  caveats: string[];
  /** Ordered, so the console does not have to decide what to show first. */
  steps: string[];
}

function hostOf(value: string | undefined | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // `EMAIL_FROM` is normally `Name <a@b.com>`; `NEXT_PUBLIC_SITE_URL` is a full
  // URL. Both shapes have to work, and they are parsed differently:
  //
  // - A full URL is parsed as one, because wrapping it in `https://` again
  //   produces `https://https://…`, whose authority is the literal string
  //   "https" — which reads as a *valid* hostname and silently compares wrong.
  // - Otherwise take the angled address if present, and treat the rest as a bare
  //   address.
  try {
    const asUrl = new URL(trimmed);
    if (asUrl.protocol.startsWith("http")) return asUrl.hostname.toLowerCase();
  } catch {
    // Not a URL. Expected for `Name <a@b.com>`.
  }

  const angled = /<([^>]+)>/.exec(trimmed);
  const candidate = (angled?.[1] ?? trimmed).trim();
  if (!candidate) return null;
  try {
    return new URL(`https://${candidate}`).hostname.toLowerCase();
  } catch {
    return /^[^\s@]+@[^\s@]+$/.test(candidate)
      ? candidate.split("@")[1]!.toLowerCase()
      : null;
  }
}

const ONBOARDING_HOSTS = new Set(["onboarding.resend.dev", "resend.dev"]);

export function emailReadiness(): EmailReadiness {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim() || null;
  const fromDomain = hostOf(from);
  const siteDomain = hostOf(SITE_URL);
  const siteIsDeploymentSlug = Boolean(
    siteDomain?.endsWith(".vercel.app") || siteDomain?.includes(".vercel.app"),
  );

  const hasApiKey = Boolean(apiKey);

  // One address, named by the operator, for proving the chain works before a
  // domain exists. Normalised the same way as everything else so a typo in case
  // cannot quietly make it match nothing.
  const selfTestRaw = process.env.EMAIL_SELF_TEST_TO?.trim().toLowerCase() || null;
  const selfTestTo =
    selfTestRaw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(selfTestRaw) ? selfTestRaw : null;
  const hasFrom = Boolean(from) && fromDomain !== null;
  const usesOnboardingDomain = fromDomain !== null && ONBOARDING_HOSTS.has(fromDomain);
  const fromDomainDiffers = Boolean(fromDomain && siteDomain && fromDomain !== siteDomain);

  const problems: string[] = [];
  const caveats: string[] = [];
  const steps: string[] = [];

  if (!hasApiKey) {
    problems.push("RESEND_API_KEY is not set.");
    steps.push(
      "Create a free account at resend.com, then copy the API key from the dashboard into RESEND_API_KEY.",
    );
  }

  if (!from) {
    problems.push("EMAIL_FROM is not set.");
    steps.push(
      'Set EMAIL_FROM to a sender on a domain you control, e.g. "teChia SEO <reports@yourdomain.com>".',
    );
  } else if (fromDomain === null) {
    // A parse failure is worth saying out loud: it usually means the value is a
    // bare word or a typo, and the provider would reject it at send time.
    problems.push(`EMAIL_FROM (${from}) is not a usable sender address.`);
    steps.push('EMAIL_FROM must be an address, optionally as "Name <address@example.com>".');
  }

  if (usesOnboardingDomain) {
    problems.push(
      "EMAIL_FROM uses Resend's shared onboarding domain, which can only deliver to the address that owns the API key.",
    );
    steps.push(
      "Verify your own domain in Resend and point EMAIL_FROM at it, or every customer email will be rejected. Until then, set EMAIL_SELF_TEST_TO to your own address to check the key, the templates and this console end to end — that can only ever reach you.",
    );
  }

  if (hasFrom && !usesOnboardingDomain && fromDomain) {
    // A caveat, not a problem. Whether the domain is verified, and whether SPF
    // and DKIM are published correctly, is DNS — not knowable from here. The
    // honest phrasing is "I cannot see this", and the console pairs it with a
    // real test send, which is the only actual proof.
    caveats.push(
      `Whether ${fromDomain} is verified, and whether its SPF and DKIM records are correct, cannot be checked from this application — that is DNS, on Resend's side of the boundary.`,
    );
    steps.push(
      `Add ${fromDomain} under Resend → Domains and publish the SPF and DKIM records it asks for, then send a test from /admin/email. Only a delivered message proves it works.`,
    );
  }

  if (siteIsDeploymentSlug) {
    problems.push(
      `NEXT_PUBLIC_SITE_URL is still the deployment slug (${siteDomain}), so links inside every email will say so.`,
    );
    steps.push(
      "Point NEXT_PUBLIC_SITE_URL at the real domain before sending anything to a customer — the reset link in particular must match the origin the customer signs in on.",
    );
  }

  // `sending` is deliberately narrower than "keys present": the onboarding
  // domain is configured and will not deliver to a customer, so reporting it as
  // working is how an operator ships a password reset that silently fails.
  const sending = hasApiKey && hasFrom && !usesOnboardingDomain;

  return {
    sending,
    hasApiKey,
    hasFrom,
    from,
    fromDomain,
    siteDomain,
    usesOnboardingDomain,
    fromDomainDiffers,
    siteIsDeploymentSlug,
    onboardingRestrictsRecipient: usesOnboardingDomain,
    selfTestTo,
    // A self-test needs a key, and either a real domain or the explicit
    // allow-list. It is deliberately *not* gated on `sending`, because the whole
    // point is to be usable before the domain exists.
    canSelfTest: hasApiKey && hasFrom && (sending || selfTestTo !== null),
    problems,
    caveats,
    steps,
  };
}

/**
 * The public-safe version.
 *
 * The full readiness object names environment variables, missing keys and
 * unverified domains. Any of that in a response body tells a stranger exactly
 * how the deployment is misconfigured. The scan page gets this instead: one
 * honest sentence, no infrastructure detail.
 */
export function publicEmailMessage(): string {
  return emailReadiness().sending
    ? ""
    : "We could not send the email just now. Nothing is wrong with your request.";
}