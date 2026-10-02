/**
 * Outbound email.
 *
 * ## Why a seam rather than calling Resend directly
 *
 * A free scan that emails a report is the single best conversion mechanism this
 * product has — better than anything the competitor does, because they gate the
 * email behind a checkout and we do not. But it must degrade honestly:
 *
 * - No API key configured? The scan still runs and the results still show on
 *   screen. The person is told plainly that the email could not be sent and is
 *   offered a copy of the link instead.
 * - Provider down? Same.
 *
 * The failure that must never happen is collecting an email address and then
 * silently not using it. That is the pattern the whole feature exists to beat.
 *
 * ## Provider
 *
 * Resend, because its free tier is 3,000 emails a month and 100 a day with no
 * paid plan required to start — enough for a lead magnet at pilot scale, and it
 * needs no SMTP relay debugging. Swap `ResendProvider` for another adapter
 * without touching a caller.
 *
 * ## Transactional vs marketing
 *
 * A scan report is **transactional**: the person asked for it by typing their
 * address. It is sent regardless of marketing consent, because consent to be
 * emailed a report you requested is implicit in the request. It carries no
 * unsubscribe link, because it is not a marketing email and pretending otherwise
 * would be a lie about its nature.
 *
 * `marketingOptIn` is a separate, explicit flag for anything else we might send.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailResult {
  ok: boolean;
  /** Present when the message was handed to a provider. */
  id?: string;
  /** Why it was not sent. Safe to show a user. */
  reason?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<EmailResult>;
}

/** No provider configured. Used in development and in tests. */
class NullProvider implements EmailProvider {
  readonly name = "none";

  async send(message: EmailMessage): Promise<EmailResult> {
    // Logged rather than swallowed so the failure is visible in development
    // without spamming production logs.
    console.warn(
      `[email] no provider configured; would have sent "${message.subject}" to ${message.to}`,
    );
    return {
      ok: false,
      reason: "Email is not configured on this deployment.",
    };
  }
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
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        // Transactional, not marketing. Saying so explicitly keeps it out of
        // campaign audiences and documents that no unsubscribe is expected.
        tags: [{ name: "category", value: "transactional" }],
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      // Truncated: a provider error page can be enormous, and a secret could
      // appear in it. Log enough to diagnose, not enough to leak.
      return {
        ok: false,
        reason: `Provider rejected the message (HTTP ${response.status}): ${body.slice(0, 180)}`,
      };
    }

    const body = (await response.json()) as { id?: string };
    return { ok: true, id: body.id };
  }
}

let provider: EmailProvider | null = null;

function getProvider(): EmailProvider {
  if (provider) return provider;

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;

  provider =
    apiKey && from ? new ResendProvider(apiKey, from) : new NullProvider();

  return provider;
}

/** Test seam. */
export function setEmailProvider(next: EmailProvider | null): void {
  provider = next;
}

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  try {
    return await getProvider().send(message);
  } catch (error) {
    // A thrown provider is a failure, not a crash: the caller already has the
    // scan results and can show them on screen regardless.
    return {
      ok: false,
      reason:
        error instanceof Error ? error.message : "Email provider threw an error.",
    };
  }
}

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}
