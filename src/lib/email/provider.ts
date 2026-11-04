import { prisma } from "@/lib/db";
import { emailReadiness, type EmailReadiness } from "./readiness";
import { securityEvent } from "@/lib/security/events";

/**
 * Outbound email: the provider seam, plus a delivery record for every attempt.
 *
 * ## Why a seam rather than calling Resend directly
 *
 * A free scan that emails a report is the single best conversion mechanism this
 * product has — better than anything the competitor does, because they gate the
 * email behind a checkout and we do not. But it must degrade honestly:
 *
 * - No API key configured? The scan still runs and the results still show on
 *   screen. The person is told plainly that the email could not be sent.
 * - Provider down? Same, and the attempt is recorded so somebody can retry it.
 *
 * The failure that must never happen is collecting an email address and then
 * silently not using it. That is the pattern the whole feature exists to beat.
 *
 * ## Why every attempt is recorded
 *
 * Three of this product's failure modes were invisible before this table
 * existed, and all three are ordinary states rather than bugs:
 *
 * 1. **`RESEND_API_KEY` unset.** The provider is a `NullProvider`. The scan
 *    reports it; the password reset *cannot*, because telling someone their reset
 *    email failed is an account-existence oracle. So "password resets are
 *    broken" was knowable only by grepping stdout.
 * 2. **A swallowed rejection.** A 402 for exhausted quota looks identical to an
 *    unconfigured deployment unless somebody reads logs.
 * 3. **A send nobody noticed.** `/admin/email` is where that becomes a row.
 *
 * Recording the rendered `text` and `html` rather than regenerating them is
 * deliberate: re-rendering would use *current* data — a rescored site, a
 * withdrawn tier, a consumed reset token — so "send it again" would send
 * something different from what was originally sent. For a support tool that
 * quotes a customer what they received, that is worse than useless.
 *
 * ## Transactional vs marketing
 *
 * Everything through here is **transactional**: the person asked for it. It is
 * sent regardless of marketing consent, because consent to be emailed a report
 * you requested is implicit in the request. It carries no opt-out link, because
 * it is not a marketing email and pretending otherwise would be a lie about its
 * nature. `marketingOptIn` is a separate flag for anything else, and no such
 * sender exists yet.
 */

export interface EmailAttachment {
  filename: string;
  /**
   * Base64-encoded bytes. Resend's HTTP API takes base64 here; the SDK accepts
   * a Buffer, but this layer talks to the API directly.
   */
  content: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /**
   * Optional attachments. Only the site-report email uses these today, and the
   * delivery row deliberately stores the message body rather than the bytes:
   * a report can be regenerated, and keeping every PDF in the database would
   * turn the delivery log into a file store.
   */
  attachments?: EmailAttachment[];
}

export interface EmailResult {
  ok: boolean;
  /** Present when the message was handed to a provider. */
  id?: string;
  /** Why it was not sent. Safe to show an operator, never a stranger. */
  reason?: string;
  /** The delivery row, so a caller can link its own record to the attempt. */
  deliveryId?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<EmailResult>;
}

/** No provider configured. Used in development and in tests. */
class NullProvider implements EmailProvider {
  readonly name = "none";

  async send(message: EmailMessage): Promise<EmailResult> {
    return {
      ok: false,
      reason: "No email provider is configured on this deployment.",
    };
  }
}

/**
 * The exact JSON Resend receives.
 *
 * Exported so the attachment shape can be tested without a network call or a
 * database row. Getting this wrong is silent: the API accepts a message with an
 * `attachments` field it does not recognise and simply delivers the mail
 * without the document.
 */
export function toResendPayload(message: EmailMessage, from: string) {
  return {
    from,
    to: [message.to],
    subject: message.subject,
    html: message.html,
    text: message.text,
    ...(message.attachments?.length
      ? {
          attachments: message.attachments.map((attachment) => ({
            filename: attachment.filename,
            content: attachment.content,
          })),
        }
      : {}),
    // Transactional, not marketing. Saying so explicitly keeps it out of
    // campaign audiences and documents that no opt-out is expected.
    tags: [{ name: "category", value: "transactional" }],
  };
}

class ResendProvider implements EmailProvider {
  readonly name = "resend";

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: EmailMessage): Promise<EmailResult> {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(toResendPayload(message, this.from)),
    });

    if (!response.ok) {
      const body = await response.text();
      // Truncated: a provider error page can be enormous, and a secret could
      // appear in it. Log enough to diagnose, not enough to leak.
      return {
        ok: false,
        reason: `Resend rejected the message (HTTP ${response.status}): ${body.slice(0, 180)}`,
      };
    }

    const body = (await response.json()) as { id?: string };
    return { ok: true, id: body.id };
  }
}

let provider: EmailProvider | null = null;
/** The self-test provider is kept separately: it must never be the default. */
let selfTestProvider: EmailProvider | null = null;

/**
 * Decide whether this message may leave, and with which provider.
 *
 * Split out so the rule is testable on its own and readable without following
 * the provider construction.
 */
export function selfTestAllowed(
  to: string,
  kind: EmailKind,
): { ok: true; selfTest: boolean } | { ok: false; reason: string } {
  const readiness = emailReadiness();

  if (!readiness.hasApiKey || !readiness.hasFrom) {
    return { ok: false, reason: readiness.problems[0] ?? "Email is not configured." };
  }

  if (readiness.sending) {
    return { ok: true, selfTest: false };
  }

  // Not `sending`, so the sender is either unusable or the onboarding domain.
  if (readiness.usesOnboardingDomain) {
    if (kind !== "test") {
      // The case this whole rule exists for: a customer's password reset must
      // never be attempted through a domain that cannot reach them.
      return {
        ok: false,
        reason:
          "EMAIL_FROM uses Resend's shared onboarding domain, which only delivers to the address that owns the API key. Verify a real domain before sending to customers.",
      };
    }
    if (!readiness.selfTestTo) {
      return {
        ok: false,
        reason:
          "Set EMAIL_SELF_TEST_TO to your own address to test the onboarding domain, or verify a real domain.",
      };
    }
    // Trimmed as well as lowercased: an address pasted into the console field
    // carries trailing whitespace often enough that refusing it would read as
    // "the self-test is broken" rather than "clean your input".
    if (to.trim().toLowerCase() !== readiness.selfTestTo) {
      return {
        ok: false,
        reason: `While on the onboarding domain, messages can only go to ${readiness.selfTestTo}.`,
      };
    }
    return { ok: true, selfTest: true };
  }

  // Configured but `sending` is false for some other reason.
  return {
    ok: false,
    reason: readiness.problems[0] ?? "Email is not configured on this deployment.",
  };
}

function build(selfTest: boolean): EmailProvider {
  // The key is read here and nowhere else, so it stays out of the readiness
  // object that gets passed to the admin console and written to logs.
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) return new NullProvider();
  return new ResendProvider(apiKey, from);
}

function getProvider(selfTest = false): EmailProvider {
  if (selfTest) {
    if (!selfTestProvider) selfTestProvider = build(true);
    return selfTestProvider;
  }
  if (!provider) provider = build(false);
  return provider;
}

/**
 * Test seam.
 *
 * Resets both caches: the customer provider and the self-test provider are
 * deliberately separate objects, and leaving one seeded from a previous test
 * would mean a test could pass against the wrong provider.
 */
export function setEmailProvider(next: EmailProvider | null): void {
  provider = next;
  selfTestProvider = next;
}

export type EmailKind =
  | "scan_report"
  | "password_reset"
  | "upgrade_request"
  | "account_created"
  | "site_report"
  | "test";

export interface SendOptions {
  /** Recorded so "why was this sent" is one query, not a join across three. */
  userId?: string;
  leadId?: string;
  upgradeRequestId?: string;
}

/**
 * Send, and record the attempt either way.
 *
 * ## The self-test rule
 *
 * `kind: "test"` is the only kind allowed to use Resend's onboarding domain, and
 * then only to the single address in `EMAIL_SELF_TEST_TO`. Every other kind —
 * every message that reaches a customer — requires a real, verified domain.
 *
 * This is enforced here rather than at the call site because the call site is
 * the thing that would be wrong: a convenience flag passed down from a route
 * handler is one refactor away from being set on the wrong send. The invariant
 * is "no customer-facing message ever leaves via the onboarding domain", and it
 * belongs in the one function all of them go through.
 *
 * The record is written **before** the provider is called, then updated with the
 * outcome. That ordering matters: if the process dies mid-request, a
 * half-attempted send still leaves a row saying a message was queued, which is
 * the difference between "this customer never got their reset link" and "we
 * never tried". The reverse order loses exactly that.
 *
 * A database failure must not stop the email. Someone's password reset is more
 * important than our bookkeeping, so if the row cannot be written the message
 * still goes out and the failure is logged loudly.
 */
export async function sendEmail(
  message: EmailMessage,
  kind: EmailKind,
  options: SendOptions = {},
): Promise<EmailResult> {
  const created = await record("queued", message, kind, options);

  const allowed = selfTestAllowed(message.to, kind);
  let result: EmailResult;
  if (!allowed.ok) {
    result = { ok: false, reason: allowed.reason };
  } else {
    try {
      result = await getProvider(allowed.selfTest).send(message);
    } catch (error) {
      result = {
        ok: false,
        reason:
          error instanceof Error ? error.message : "Email provider threw an error.",
      };
    }
  }

  try {
    if (created) {
      await prisma.emailDelivery.update({
        where: { id: created },
        data: result.ok
          ? { status: "sent", sentAt: new Date(), providerId: result.id ?? null, error: null }
          : { status: "failed", error: result.reason?.slice(0, 500) ?? "Unknown reason" },
      });
    }
  } catch (error) {
    console.error(
      "[email] could not record the delivery outcome:",
      error instanceof Error ? error.message : error,
    );
  }

  if (!result.ok) {
    securityEvent("email_failed", { kind, reason: result.reason ?? "unknown" }, "warn");
  }

  return { ...result, deliveryId: created ?? undefined };
}

/** Write a delivery row, tolerating a database that cannot take one. */
async function record(
  status: "queued",
  message: EmailMessage,
  kind: EmailKind,
  options: SendOptions,
): Promise<string | null> {
  try {
    const row = await prisma.emailDelivery.create({
      data: {
        to: message.to,
        subject: message.subject,
        kind,
        status,
        text: message.text,
        html: message.html,
        userId: options.userId ?? null,
        leadId: options.leadId ?? null,
        upgradeRequestId: options.upgradeRequestId ?? null,
      },
      select: { id: true },
    });
    return row.id;
  } catch (error) {
    console.error(
      "[email] could not record the attempt:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * Mark a delivery as sent by a human.
 *
 * This is not a stub — it is the closure for the manual path. While Resend is
 * unconfigured, an operator can paste a delivery's text into their own mail
 * client, and this is how the row stops being a permanently failing one. It also
 * means "did we actually get this to them?" has an answer for every row.
 */
export async function markSentManually(deliveryId: string): Promise<boolean> {
  const result = await prisma.emailDelivery.updateMany({
    where: { id: deliveryId, status: { in: ["queued", "failed"] } },
    data: { status: "manual", manualAt: new Date(), error: null },
  });
  return result.count > 0;
}

/** Why email is or is not working, for the admin console and for logs. */
export { emailReadiness };
export type { EmailReadiness };

/**
 * True when a provider is configured.
 *
 * Prefers `emailReadiness()` over a bare `Boolean(RESEND_API_KEY && EMAIL_FROM)`
 * so "configured" and "will actually send" are the same question. They differ:
 * a `from` on Resend's shared onboarding domain only accepts the account's own
 * address, which is configured but useless.
 */
export function isEmailConfigured(): boolean {
  return emailReadiness().sending;
}