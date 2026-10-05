"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * The email console, in three parts.
 *
 * ## The readiness panel
 *
 * Says what is wrong and what to do about it, in that order. The thing it most
 * needs to prevent is an operator who has bought a domain, set `EMAIL_FROM`, and
 * walked away believing email works — because the domain still has to be
 * *verified in Resend*, which is DNS, which this application cannot see. A
 * green "configured" here would be a lie, so the panel never shows one: it shows
 * what it can prove and names the rest as unverifiable from here.
 *
 * ## The test send
 *
 * Sends a real reset email to an address the operator types. Deliberately no
 * default: sending to yourself is the one case Resend's shared onboarding domain
 * permits, so a self-send would pass while every customer-facing message failed.
 *
 * ## The delivery log
 *
 * Every attempt, with the reason it failed. The manual path — copy the body, send
 * it from your own mail client, mark it handled — is here because until Resend is
 * configured that is the only way a customer waiting on a reset link actually
 * gets one. Marking it is a separate, explicit act so nothing here can report a
 * send that did not happen.
 */
export function EmailConsole({
  readiness,
  canSend,
  counts,
  deliveries,
  totalDeliveries,
}: {
  readiness: {
    sending: boolean;
    hasApiKey: boolean;
    hasFrom: boolean;
    from: string | null;
    fromDomain: string | null;
    siteDomain: string | null;
    usesOnboardingDomain: boolean;
    siteIsDeploymentSlug: boolean;
    problems: string[];
    /** What cannot be checked from here. Shown as context, never as an alarm. */
    caveats: string[];
    steps: string[];
  };
  canSend: boolean;
  counts: { failed: number; queued: number; sent: number; manual: number; last24h: number };
  deliveries: {
    id: string;
    to: string;
    subject: string;
    kind: string;
    status: string;
    error: string | null;
    text: string;
    createdAt: string;
    sentAt: string | null;
    manualAt: string | null;
    providerId: string | null;
    userEmail: string | null;
    leadSite: string | null;
  }[];
  totalDeliveries: number;
}) {
  const router = useRouter();
  const [to, setTo] = useState("");
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [marked, setMarked] = useState<Record<string, string>>({});

  async function sendTest() {
    if (sending) return;
    setSending(true);
    setSendResult(null);
    try {
      const response = await fetch("/api/admin/email/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        reason?: string;
        id?: string;
      };
      if (!response.ok) {
        setSendResult({
          ok: false,
          text: body.reason ?? body.error ?? "The provider refused that message.",
        });
        return;
      }
      setSendResult({
        ok: true,
        text: `Accepted by the provider${body.id ? ` as ${body.id}` : ""}. If it has not arrived in a couple of minutes, check spam — and note that acceptance is not delivery, so the domain is only proven once somebody receives it.`,
      });
      setTo("");
      router.refresh();
    } catch {
      setSendResult({ ok: false, text: "Could not reach the server. Nothing was sent." });
    } finally {
      setSending(false);
    }
  }

  async function copyBody(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setMarked((m) => ({ ...m, [id]: "Select the text below and copy it by hand." }));
      setOpenId(id);
    }
  }

  async function markManual(id: string) {
    setMarked((m) => ({ ...m, [id]: "Marking…" }));
    try {
      const response = await fetch(`/api/admin/email/deliveries/${id}/manual`, {
        method: "POST",
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setMarked((m) => ({ ...m, [id]: body.error ?? "Could not close that delivery." }));
        return;
      }
      setMarked((m) => ({ ...m, [id]: "Marked as sent by hand." }));
      router.refresh();
    } catch {
      setMarked((m) => ({ ...m, [id]: "Could not reach the server." }));
    }
  }

  return (
    <div>
      <div className="page-head">
        <p className="section-label">Admin · email</p>
        <h2>Email</h2>
        <p className="muted small">
          Everything this deployment has tried to send, and exactly why it did not.
          Three features depend on this working: password reset, free-scan reports
          and upgrade notifications.
        </p>
      </div>

      {/* ---- readiness ---- */}
      <div className={`card admin-readiness${readiness.sending ? " is-ok" : " is-bad"}`}>
        <div className="admin-readiness-head">
          <p className="section-title" style={{ margin: 0 }}>
            {readiness.sending ? "Sending" : "Not sending"}
          </p>
          <span className={`badge ${readiness.sending ? "badge-good" : "badge-warn"}`}>
            {readiness.sending ? "provider configured" : `${readiness.problems.length} to fix`}
          </span>
        </div>

        <dl className="admin-readiness-list">
          <Fact label="RESEND_API_KEY" ok={readiness.hasApiKey} />
          <Fact label="EMAIL_FROM" ok={readiness.hasFrom} value={readiness.from ?? "not set"} />
          <Fact
            label="From domain"
            ok={Boolean(readiness.fromDomain) && !readiness.usesOnboardingDomain}
            value={
              readiness.usesOnboardingDomain
                ? `${readiness.fromDomain} — Resend's shared onboarding domain`
                : (readiness.fromDomain ?? "—")
            }
          />
          <Fact
            label="NEXT_PUBLIC_SITE_URL"
            ok={!readiness.siteIsDeploymentSlug}
            value={
              readiness.siteIsDeploymentSlug
                ? `${readiness.siteDomain} — still the deployment slug`
                : (readiness.siteDomain ?? "—")
            }
          />
        </dl>

        {readiness.caveats.length > 0 ? (
          <div className="admin-caveat">
            <p className="section-title" style={{ margin: "0 0 6px" }}>
              Cannot be checked from here
            </p>
            {readiness.caveats.map((caveat, i) => (
              <p key={i} className="muted small" style={{ margin: "0 0 6px" }}>
                {caveat}
              </p>
            ))}
          </div>
        ) : null}

        {readiness.steps.length > 0 ? (
          <div className="admin-readiness-steps">
            <p className="section-title" style={{ margin: "0 0 8px" }}>
              What to do
            </p>
            <ol className="admin-steps">
              {readiness.steps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
            <p className="muted small" style={{ margin: "10px 0 0" }}>
              Until this is fixed, a customer who cannot sign in has no automatic
              recovery: the reset email is generated and then fails. Use the
              delivery log below — copy the message and send it from your own mail
              client.
            </p>
          </div>
        ) : null}
      </div>

      {/* ---- counts ---- */}
      <div className="admin-summary">
        <span className="badge badge-warn">{counts.failed} failed</span>
        <span className="badge badge-muted">{counts.sent} sent</span>
        <span className="badge badge-muted">{counts.manual} sent by hand</span>
        <span className="badge badge-muted">{counts.last24h} in the last day</span>
      </div>

      {/* ---- test send ---- */}
      <div className="card admin-test-send">
        <p className="section-title">Send a test</p>
        <p className="muted small">
          {canSend
            ? "Sends the password-reset email to an address you type. It is the template with the most that can go wrong — an absolute link, your branded sender, an expiry claim — so if it arrives, the other two will too."
            : "Only the superadmin can send from here. You can still read the readiness report and the delivery log."}
        </p>
        {canSend ? (
          <>
            <div className="admin-create-grid">
              <label className="field">
                <span className="field-label">Send it to</span>
                <input
                  type="email"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  placeholder="you@yourdomain.com"
                  autoComplete="off"
                />
              </label>
            </div>
            <p className="muted small" style={{ margin: "0 0 10px" }}>
              Use an address at the domain you just verified — not your own inbox.
              A message to yourself proves almost nothing, because that is the one
              case Resend&apos;s shared domain allows.
            </p>
            <button
              type="button"
              className="button button-sm"
              disabled={sending || to.trim().length === 0}
              onClick={() => void sendTest()}
            >
              {sending ? "Sending…" : "Send the test"}
            </button>
          </>
        ) : null}
        {sendResult ? (
          <p className={sendResult.ok ? "admin-test-ok" : "form-error"} role="status">
            {sendResult.text}
          </p>
        ) : null}
      </div>

      {/* ---- delivery log ---- */}
      <div className="page-head" style={{ marginTop: 26 }}>
        <p className="section-label">Admin · deliveries</p>
        <h3>Every attempt</h3>
        <p className="muted small">
          {deliveries.length === 0
            ? "Nothing has been sent yet."
            : `The ${deliveries.length} most recent of ${totalDeliveries === deliveries.length ? deliveries.length : `${deliveries.length}+`}.`}{" "}
          Every row keeps the exact text that was attempted, because a support
          question is usually &ldquo;what did they actually receive?&rdquo; — and
          re-rendering it would use today&apos;s data, not theirs.
        </p>
      </div>

      {deliveries.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Nothing yet. The first row appears the moment a customer asks for a
            reset or runs a free scan.
          </p>
        </div>
      ) : (
        <div className="findings">
          {deliveries.map((d) => {
            const open = openId === d.id;
            return (
              <article key={d.id} className="card admin-delivery">
                <div className="admin-delivery-head">
                  <div className="admin-delivery-body">
                    <p className="admin-delivery-to mono">{d.to}</p>
                    <p className="muted small" style={{ margin: 0 }}>
                      {KIND_LABEL[d.kind] ?? d.kind} · {d.subject}
                    </p>
                    <p className="muted small admin-delivery-meta">
                      {new Date(d.createdAt).toLocaleString("en-GB")}
                      {d.leadSite ? ` · ${d.leadSite}` : ""}
                      {d.userEmail ? ` · account ${d.userEmail}` : ""}
                    </p>
                    {d.error ? (
                      <p className="admin-delivery-error">
                        <strong>Not sent.</strong> {d.error}
                      </p>
                    ) : null}
                    {marked[d.id] ? (
                      <p className="muted small">{marked[d.id]}</p>
                    ) : null}
                  </div>
                  <div className="admin-delivery-actions">
                    <StatusChip status={d.status} />
                    <button
                      type="button"
                      className="button button-ghost button-sm"
                      onClick={() => setOpenId(open ? null : d.id)}
                      aria-expanded={open}
                    >
                      {open ? "Hide message" : "View message"}
                    </button>
                  </div>
                </div>

                {open ? (
                  <div className="admin-delivery-manual">
                    <p className="muted small">
                      This is the message as it was composed. To send it yourself:
                      copy the text, paste it into your own mail client, send it to{" "}
                      <span className="mono">{d.to}</span>, then close this row so it
                      stops being counted as a failure.
                    </p>
                    <div className="admin-delivery-buttons">
                      <button
                        type="button"
                        className="button button-sm"
                        onClick={() => void copyBody(d.id, d.text)}
                      >
                        {copied === d.id ? "Copied" : "Copy the text"}
                      </button>
                      {d.status === "failed" || d.status === "queued" ? (
                        <button
                          type="button"
                          className="button button-ghost button-sm"
                          onClick={() => void markManual(d.id)}
                        >
                          I sent this by hand
                        </button>
                      ) : null}
                    </div>
                    <pre className="admin-delivery-text">{d.text}</pre>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  scan_report: "Scan report",
  password_reset: "Password reset",
  upgrade_request: "Upgrade request",
  account_created: "Account created",
  test: "Test",
};

function StatusChip({ status }: { status: string }) {
  const tone =
    status === "sent"
      ? "badge-good"
      : status === "failed"
        ? "badge-warn"
        : status === "manual"
          ? "badge-muted"
          : "badge-warn";
  const label =
    status === "manual" ? "sent by hand" : status === "queued" ? "in flight" : status;
  return <span className={`badge ${tone}`}>{label}</span>;
}

function Fact({
  label,
  ok,
  value,
}: {
  label: string;
  ok: boolean;
  value?: string;
}) {
  return (
    <div className="admin-fact">
      <dt>
        <span className={`admin-fact-dot${ok ? " is-ok" : ""}`} aria-hidden="true" />
        {label}
      </dt>
      <dd>{value ?? (ok ? "set" : "not set")}</dd>
    </div>
  );
}