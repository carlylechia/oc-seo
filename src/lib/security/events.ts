/**
 * Structured security events.
 *
 * Production security needs visibility, and `console.log("blocked", url)`
 * is how tokens end up in log drains. Every event here carries a fixed set
 * of safe fields — type, outcome, coarse identifiers — and never request
 * bodies, URLs with credentials, tokens, emails, or full datasets. Vercel
 * captures stdout, so JSON lines are queryable without any pipeline.
 */

export type SecurityEventType =
  | "rate_limited"
  | "ssrf_blocked"
  | "auth_denied"
  | "plan_denied"
  | "gsc_connected"
  | "gsc_disconnected"
  | "consent_changed"
  | "claim_completed"
  | "site_deleted"
  | "upgrade_requested"
  | "admin_user_plan_changed"
  | "admin_request_approved"
  | "admin_request_rejected"
  | "admin_role_changed"
  | "admin_user_created"
  | "admin_user_deleted"
  | "email_failed";

export function securityEvent(
  type: SecurityEventType,
  details: Record<string, string | number | boolean | null | undefined>,
  level: "info" | "warn" = "info",
): void {
  const entry = {
    ts: new Date().toISOString(),
    security: true,
    event: type,
    ...details,
  };
  if (level === "warn") console.warn(JSON.stringify(entry));
  else console.log(JSON.stringify(entry));
}
