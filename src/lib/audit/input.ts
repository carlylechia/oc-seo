import { z } from "zod";

/** Public hostnames we accept for an audit. */
const ALLOWED_PROTOCOLS = ["http:", "https:"];

/**
 * Input for requesting an audit.
 *
 * Guarded against SSRF: we crawl arbitrary URLs on request, so we must never
 * let a caller point the crawler at the machine's own network. Private and
 * reserved ranges are rejected before any fetch happens.
 */
export const AuditRequestSchema = z
  .object({
    url: z.string().min(1).max(2048),
    maxPages: z.number().int().min(1).max(500).default(25),
  })
  .superRefine((value, ctx) => {
    let parsed: URL;
    try {
      parsed = new URL(value.url);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "Enter a full URL including https://",
      });
      return;
    }

    if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "Only http and https URLs can be audited",
      });
      return;
    }

    // Credentials would be sent to the target as an Authorization header.
    // `hostname`-only checks silently drop them while the fetch still
    // authenticates, so the URL dies here instead.
    if (parsed.username !== "" || parsed.password !== "") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "URLs with embedded credentials cannot be audited",
      });
      return;
    }

    // WHATWG strips default ports, so anything left is explicit. Only the
    // web ports are reachable: the crawler normalises ports away before
    // fetching, and anything else is a probe (`:8080`, `:22`, `:3306`).
    if (parsed.port !== "" && parsed.port !== "80" && parsed.port !== "443") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "Only the standard web ports can be audited",
      });
      return;
    }

    if (isBlockedHostname(parsed.hostname)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "That host cannot be audited",
      });
    }
  });

export type AuditRequest = z.infer<typeof AuditRequestSchema>;

/** Parse and validate audit input, throwing on failure. */
export function parseAuditRequest(input: unknown): AuditRequest {
  return AuditRequestSchema.parse(input);
}

/**
 * Reject hosts that resolve to loopback, link-local, or private address space.
 *
 * This is a name-based check. It is not a substitute for validating resolved
 * IPs at connect time, but it blocks the obvious cases and the overwhelming
 * majority of SSRF attempts.
 */
export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");

  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;

  // IPv4 private and reserved ranges.
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127 || a === 0) return true; // loopback, this-network
    if (a === 10) return true; // private
    if (a === 172 && b >= 16 && b <= 31) return true; // private
    if (a === 192 && b === 168) return true; // private
    if (a === 169 && b === 254) return true; // link-local, incl. cloud metadata
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier NAT
    return false;
  }

  // IPv6 loopback and unique-local.
  if (host === "::1" || host === "::") return true;
  if (/^fc|^fd/i.test(host)) return true; // unique local
  if (/^fe80/i.test(host)) return true; // link local

  return false;
}