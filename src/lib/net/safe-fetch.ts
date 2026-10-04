import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";

/**
 * Safe outbound fetch for crawler-controlled URLs.
 *
 * ## Why this file exists
 *
 * The crawler fetches attacker-chosen URLs (public scan form, audit form,
 * competitor form, sitemap `<loc>` entries, `Location` headers). The previous
 * transport was the global `fetch` with `redirect: "follow"` and `await
 * response.text()` — no DNS validation, no redirect revalidation, no size
 * caps, no same-site enforcement. That combination is an SSRF proxy, an
 * internal port scanner via timing, and a decompression bomb away from an
 * out-of-memory crash, all reachable without an account.
 *
 * This module is the single choke point. Every server-initiated request to a
 * user-influenced URL goes through `fetchUrlText`, which enforces, in order:
 *
 * 1. **Syntax** (`validateCrawlTarget`): WHATWG parse, http/https only, no
 *    credentials, no non-standard ports, length cap, hostile hostname shapes.
 * 2. **Resolution** (`resolveAndValidateHost`): every A/AAAA record must be a
 *    publicly routable address. One bad record fails the whole host — split
 *    DNS is exactly the threat, so a mix never resolves to "just the good one".
 * 3. **Pinning** (custom `lookup`): the socket connects to a validated
 *    address. Node resolves again at connect time by default, which is the
 *    TOCTOU window DNS rebinding lives in; overriding `lookup` closes it
 *    because the validated answer is the one dialled. Host header and TLS
 *    SNI still carry the original hostname, so virtual hosting and
 *    certificates keep working.
 * 4. **Redirects**: followed manually, at most `MAX_REDIRECTS`, with every hop
 *    re-entering step 1–3. A `Location` header is just another untrusted URL.
 * 5. **Body caps**: compressed bytes and decompressed bytes counted
 *    separately through the gunzip stream. A 10KB gzip bomb expanding to
 *    gigabytes dies at the cap instead of in the allocator.
 *
 * ## What this does NOT do
 *
 * It does not hide the server's egress IP (any fetch reveals it to the
 * target) and it cannot protect against a resolver that lies consistently —
 * if DNS itself returns a public address controlled by the attacker that
 * later routes internally, no client-side check can see that. The valuable
 * threats (metadata IPs, private ranges, rebinding races, redirect chains)
 * are closed; the remainder is documented, not pretended away.
 */

export const MAX_URL_LENGTH = 2048;
/** Redirect hops followed per request. Undici's default is 20; 5 is plenty
    for legitimate sites and bounds redirect-chain amplification. */
export const MAX_REDIRECTS = 5;
/** Cap on bytes off the wire, before decompression. */
export const MAX_COMPRESSED_BYTES = 8 * 1024 * 1024;
/** Cap on bytes after decompression. The gap between the two is the bomb. */
export const MAX_DECOMPRESSED_BYTES = 10 * 1024 * 1024;
/** robots.txt and sitemaps are metadata, not content; they never need megabytes. */
export const MAX_AUX_BYTES = 512 * 1024;
/** Default per-request timeout. The caller (crawler, sync) adds its own
    global deadline on top. */
export const DEFAULT_TIMEOUT_MS = 15_000;

export type SafeFetchErrorCode =
  | "INVALID_URL"
  | "UNSUPPORTED_PROTOCOL"
  | "CREDENTIALS_REJECTED"
  | "PORT_REJECTED"
  | "HOST_BLOCKED"
  | "DNS_FAILED"
  | "ADDRESS_BLOCKED"
  | "TOO_MANY_REDIRECTS"
  | "TOO_LARGE"
  | "TIMEOUT"
  | "FETCH_FAILED"
  | "BAD_CONTENT_TYPE";

/**
 * All failures come back as this, with a machine-readable `code` and a
 * human-readable message that is safe to show: it names the reason and the
 * hostname, never credentials, tokens, or resolver internals.
 */
export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode;

  constructor(code: SafeFetchErrorCode, message: string) {
    super(message);
    this.name = "SafeFetchError";
    this.code = code;
  }
}

export interface ValidatedTarget {
  /** Normalised URL string, safe to fetch. */
  url: string;
  hostname: string;
  port: string;
}

/**
 * Pure syntax gate. No DNS, no network — safe to run on untrusted input
 * anywhere, including inside Zod refinements and unit tests.
 */
export function validateCrawlTarget(raw: string): ValidatedTarget {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) {
    throw new SafeFetchError("INVALID_URL", "That URL is not valid.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SafeFetchError("INVALID_URL", "That URL is not valid.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SafeFetchError(
      "UNSUPPORTED_PROTOCOL",
      "Only http and https URLs can be fetched.",
    );
  }

  // Credentials in the URL would be sent to the target as an Authorization
  // header. `parsed.hostname` silently drops them, which is worse than
  // rejecting: the check would pass on a URL that still authenticates.
  if (parsed.username !== "" || parsed.password !== "") {
    throw new SafeFetchError(
      "CREDENTIALS_REJECTED",
      "URLs with embedded credentials cannot be fetched.",
    );
  }

  // WHATWG already strips default ports, so anything left is explicit. Only
  // the web ports are fetchable: anything else is either a mistake or a
  // probe (`https://internal:8080/admin`, `:22`, `:3306`).
  if (parsed.port !== "" && parsed.port !== "80" && parsed.port !== "443") {
    throw new SafeFetchError(
      "PORT_REJECTED",
      "Only the standard web ports can be fetched.",
    );
  }

  const hostname = parsed.hostname;
  if (!hostname || isBlockedHostname(hostname)) {
    throw new SafeFetchError(
      "HOST_BLOCKED",
      "That host cannot be fetched.",
    );
  }

  return { url: parsed.toString(), hostname, port: parsed.port };
}

/**
 * Hostname shapes that never leave this machine legitimately.
 *
 * Name-based only — the docstring on the old `isBlockedHostname` said it
 * plainly, and it stays true here: this is the fast path, and
 * `resolveAndValidateHost` is the enforcement.
 */
export function isBlockedHostname(hostname: string): boolean {
  // Strip brackets (IPv6 literals) and a trailing dot (root FQDN form) so
  // `[::1]`, `::1` and `example.com.` all match the same rules.
  let host = hostname.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) {
    host = host.slice(1, -1);
  }
  if (host.endsWith(".") && host.length > 1) {
    host = host.slice(0, -1);
  }

  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  // Cloud metadata. The IP is blocked below; the name has to die here,
  // because blocking one without the other leaves the obvious bypass.
  if (host === "metadata.google.internal") return true;
  if (host.endsWith(".metadata.google.internal")) return true;

  // WHATWG URL parsing normalises hex, octal, integer and percent-encoded
  // IPv4 forms to dotted decimal before we ever see them (verified against
  // this runtime: `0x7f.0.0.1`, `2130706433`, `0177.0.0.1` all arrive as
  // `127.0.0.1`), so a dotted-decimal test here is complete for IPv4.
  if (net.isIP(host) !== 0 && !isPublicIpAddress(host)) return true;

  return false;
}

function ipv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums as [number, number, number, number];
}

/** Expand an IPv6 address to 8 hextets, or null when malformed. */
function expandIpv6(ip: string): number[] | null {
  // Zone IDs (`fe80::1%eth0`) never have a legitimate use server-side.
  // Strip-and-continue would turn a scoped address into a global judgement,
  // so a zone fails closed instead.
  if (ip.includes("%")) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;

  const parseGroup = (group: string): number[] | null => {
    if (group === "") return [];
    const out: number[] = [];
    for (const part of group.split(":")) {
      // Embedded IPv4 (`::ffff:192.0.2.1`) expands to two hextets.
      if (part.includes(".")) {
        const octets = ipv4Octets(part);
        if (!octets) return null;
        out.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
        continue;
      }
      if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
      out.push(parseInt(part, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const full = parseGroup(halves[0] ?? "");
    return full && full.length === 8 ? full : null;
  }

  const head = parseGroup(halves[0] ?? "");
  const tail = parseGroup(halves[1] ?? "");
  if (!head || !tail) return null;
  // An embedded IPv4 tail counts as two hextets inside the 8-group budget.
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  return [...head, ...new Array(missing).fill(0), ...tail];
}

/**
 * True only for globally routable unicast addresses.
 *
 * Pure and total: malformed input returns false rather than throwing, so a
 * weird address fails closed at every call site without a try/catch.
 */
export function isPublicIpAddress(ip: string): boolean {
  let addr = ip.trim();
  if (addr.startsWith("[") && addr.endsWith("]")) {
    addr = addr.slice(1, -1);
  }

  const version = net.isIP(addr);
  if (version === 4) {
    const octets = ipv4Octets(addr);
    if (!octets) return false;
    const [a, b] = octets;
    if (a === 10) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 127 || a === 0) return false;
    if (a === 169 && b === 254) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 198 && b >= 18 && b <= 19) return false;
    if (a >= 224) return false;
    return true;
  }

  if (version === 6) {
    const groups = expandIpv6(addr.toLowerCase());
    if (!groups) return false;
    const h0 = groups[0];
    if (h0 === undefined) return false;
    if (groups.every((g) => g === 0)) return false; // ::
    // ::1 is all zeros except the last group — check the tail, not the head.
    if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) {
      return false;
    }
    if ((h0 & 0xff00) === 0xff00) return false; // multicast ff00::/8
    if ((h0 & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
    if ((h0 & 0xfe00) === 0xfc00) return false; // unique-local fc00::/7
    // IPv4-mapped (::ffff:0:0/96): judge the embedded address, because
    // `::ffff:127.0.0.1` dials 127.0.0.1 no matter what the outer form says.
    if (
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0xffff &&
      groups[6] !== undefined &&
      groups[7] !== undefined
    ) {
      const embedded = `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
      return isPublicIpAddress(embedded);
    }
    return true;
  }

  return false;
}

export type DnsLookup = (
  hostname: string,
) => Promise<Array<{ address: string; family: number }>>;

/** Production resolver: every address, verbatim order. */
export async function systemLookup(
  hostname: string,
): Promise<Array<{ address: string; family: number }>> {
  try {
    return await dns.promises.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new SafeFetchError(
      "DNS_FAILED",
      "That host could not be resolved.",
    );
  }
}

/**
 * Resolve a hostname and require every returned address to be public.
 *
 * A mix of public and private records fails the whole host. Split-horizon
 * and round-robin DNS mean "just use the first good one" hands the choice
 * of destination to whoever controls the zone — which, for a crawler fed
 * attacker URLs, is the attacker.
 */
export async function resolveAndValidateHost(
  hostname: string,
  lookup: DnsLookup = systemLookup,
): Promise<{ address: string; family: number }> {
  // Literal IPs skip DNS but not judgement.
  const bare = hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
  if (net.isIP(bare) !== 0) {
    if (!isPublicIpAddress(bare)) {
      throw new SafeFetchError("ADDRESS_BLOCKED", "That host cannot be fetched.");
    }
    return { address: bare, family: net.isIP(bare) };
  }

  const records = await lookup(hostname).catch(() => {
    // A throwing resolver and a silent one are the same outcome: no trustworthy
    // answer. The raw error stays inside — resolver messages can name internal
    // DNS infrastructure, which is nobody's business but ours.
    throw new SafeFetchError("DNS_FAILED", "That host could not be resolved.");
  });
  if (records.length === 0) {
    throw new SafeFetchError("DNS_FAILED", "That host could not be resolved.");
  }
  for (const record of records) {
    if (!isPublicIpAddress(record.address)) {
      throw new SafeFetchError(
        "ADDRESS_BLOCKED",
        "That host cannot be fetched.",
      );
    }
  }
  const first = records[0];
  if (!first) {
    throw new SafeFetchError("DNS_FAILED", "That host could not be resolved.");
  }
  return first;
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxRedirects?: number;
  maxCompressedBytes?: number;
  maxDecompressedBytes?: number;
  /** Checked against response headers before a single body byte is read. */
  allowedContentTypes?: RegExp;
  headers?: Record<string, string>;
  /** Injected in tests to answer for fake domains. Production omits it. */
  lookup?: DnsLookup;
}

export interface SafeFetchResult {
  statusCode: number;
  /** Lower-cased header names. */
  headers: Record<string, string | string[]>;
  body: string;
  /** URL of the final response after redirects. */
  finalUrl: string;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number,
) => void;

/**
 * A `lookup` for `http.request` that dials only a validated address.
 *
 * This is the DNS-rebinding pin: Node would otherwise resolve the hostname
 * again at connect time, reopening the race between the check above and the
 * socket below. The validated answer is captured in the closure, so the
 * connection cannot go anywhere the validation did not approve.
 */
/**
 * The `lookup` that dials the already-validated address.
 *
 * ## Why this has to branch on `options.all`
 *
 * Node's `lookup` hook has two signatures and picks between them from the
 * `options` argument it passes:
 *
 * - `options.all` falsy → `callback(err, address, family)`
 * - `options.all === true` → `callback(err, [{ address, family }])`
 *
 * Since Node 20 `net.connect` defaults `autoSelectFamily` to true and therefore
 * calls the hook with **`all: true`** for Happy Eyeballs. Returning the
 * single-address form then does not "work with one address" — Node reads the
 * string as the array, takes `addresses[0].address`, finds `undefined`, and the
 * request dies with `ERR_INVALID_IP_ADDRESS`.
 *
 * That failure is silent and total: every crawl fails at the first fetch with
 * "That page could not be reached", which looks like the target site being down
 * rather than a bug in here. It is the reason this function branches instead of
 * always answering one way.
 *
 * Only the validated address is ever returned, in both forms. Handing Node a
 * list we have not checked would reopen exactly the rebinding hole the pinning
 * exists to close.
 */
export function pinnedLookup(
  validated: { address: string; family: number },
): (hostname: string, options: object, callback: LookupCallback) => void {
  return (_hostname, options, callback: LookupCallback) => {
    const wantsAll = Boolean(
      (options as { all?: boolean } | undefined)?.all,
    );
    if (wantsAll) {
      callback(null, [validated]);
    } else {
      callback(null, validated.address, validated.family);
    }
  };
}

function decodeStream(
  res: http.IncomingMessage,
): NodeJS.ReadableStream & AsyncIterable<Buffer> {
  const encoding = (res.headers["content-encoding"] || "")
    .toString()
    .toLowerCase()
    .trim();
  if (encoding === "gzip" || encoding === "x-gzip") {
    return res.pipe(zlib.createGunzip()) as NodeJS.ReadableStream &
      AsyncIterable<Buffer>;
  }
  if (encoding === "deflate") {
    return res.pipe(zlib.createInflate()) as NodeJS.ReadableStream &
      AsyncIterable<Buffer>;
  }
  if (encoding === "br") {
    return res.pipe(zlib.createBrotliDecompress()) as NodeJS.ReadableStream &
      AsyncIterable<Buffer>;
  }
  return res as unknown as NodeJS.ReadableStream & AsyncIterable<Buffer>;
}

async function requestOnce(
  target: ValidatedTarget,
  validated: { address: string; family: number },
  options: Required<
    Pick<
      SafeFetchOptions,
      "timeoutMs" | "maxCompressedBytes" | "maxDecompressedBytes"
    >
  > &
    Pick<SafeFetchOptions, "allowedContentTypes" | "headers">,
): Promise<{
  statusCode: number;
  headers: Record<string, string | string[]>;
  body: string;
}> {
  const transport = target.url.startsWith("https:") ? https : http;

  return new Promise((resolve, reject) => {
    const request = transport.request(
      target.url,
      {
        method: "GET",
        // No connection reuse: a pooled socket could outlive the validation
        // that approved it, and sharing sockets across targets is how one
        // tenant's connection ends up serving another's request.
        agent: false,
        lookup: pinnedLookup(validated),
        headers: {
          "user-agent":
            process.env.CRAWLER_USER_AGENT ??
            "OC-SEO-Audit/0.1 (+https://techiadigital.com/bot)",
          accept: "text/html,application/xhtml+xml",
          "accept-encoding": "gzip, deflate, br",
          ...(options.headers ?? {}),
        },
      },
      (response) => {
        const statusCode = response.statusCode ?? 0;
        const headers: Record<string, string | string[]> = {};
        for (const [key, value] of Object.entries(response.headers)) {
          if (value !== undefined) headers[key.toLowerCase()] = value;
        }

        // Error pages carry no content we analyse; skip the body rather than
        // spending the byte budget on a 404 page the caller will discard.
        if (statusCode >= 400) {
          response.destroy();
          resolve({ statusCode, headers, body: "" });
          return;
        }

        if (
          options.allowedContentTypes &&
          typeof headers["content-type"] === "string" &&
          !options.allowedContentTypes.test(headers["content-type"])
        ) {
          response.destroy();
          reject(
            new SafeFetchError(
              "BAD_CONTENT_TYPE",
              "That URL did not return a readable page.",
            ),
          );
          return;
        }

        let compressed = 0;
        let decompressed = 0;
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => {
          compressed += chunk.length;
          if (compressed > options.maxCompressedBytes) {
            response.destroy(
              new SafeFetchError("TOO_LARGE", "That page is too large to audit."),
            );
          }
        });

        const decoded = decodeStream(response);
        decoded.on("data", (chunk: Buffer) => {
          decompressed += chunk.length;
          if (decompressed > options.maxDecompressedBytes) {
            response.destroy(
              new SafeFetchError("TOO_LARGE", "That page is too large to audit."),
            );
          } else {
            chunks.push(chunk);
          }
        });
        decoded.on("end", () => {
          resolve({
            statusCode,
            headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
        decoded.on("error", (error: Error) => {
          // A corrupt stream and a bomb look identical from here: bytes that
          // will not become a page. Either way the fetch fails closed.
          if (error instanceof SafeFetchError) reject(error);
          else
            reject(
              new SafeFetchError("FETCH_FAILED", "That page could not be read."),
            );
        });
        response.on("error", (error: Error) => {
          if (error instanceof SafeFetchError) reject(error);
          else
            reject(
              new SafeFetchError("FETCH_FAILED", "That page could not be read."),
            );
        });
      },
    );

    request.on("timeout", () => {
      request.destroy(
        new SafeFetchError("TIMEOUT", "That page took too long to respond."),
      );
    });
    request.setTimeout(options.timeoutMs);
    request.on("error", (error: Error) => {
      if (error instanceof SafeFetchError) reject(error);
      else
        reject(
          new SafeFetchError("FETCH_FAILED", "That page could not be reached."),
        );
    });
    request.end();
  });
}

/**
 * Fetch text from a URL through every gate in this file.
 *
 * Redirects are followed manually so each hop re-enters validation,
 * resolution and pinning: a `Location` header is just another untrusted URL,
 * and the classic bypass is a public start page redirecting at `169.254.169.254`.
 */
export async function fetchUrlText(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  const maxCompressedBytes = options.maxCompressedBytes ?? MAX_COMPRESSED_BYTES;
  const maxDecompressedBytes =
    options.maxDecompressedBytes ?? MAX_DECOMPRESSED_BYTES;

  let current = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const target = validateCrawlTarget(current);
    const validated = await resolveAndValidateHost(
      target.hostname,
      options.lookup,
    );

    const { statusCode, headers, body } = await requestOnce(
      target,
      validated,
      {
        timeoutMs,
        maxCompressedBytes,
        maxDecompressedBytes,
        allowedContentTypes: options.allowedContentTypes,
        headers: options.headers,
      },
    );

    const location = Array.isArray(headers.location)
      ? headers.location[0]
      : headers.location;
    if (
      (statusCode === 301 ||
        statusCode === 302 ||
        statusCode === 303 ||
        statusCode === 307 ||
        statusCode === 308) &&
      typeof location === "string"
    ) {
      if (hop === maxRedirects) {
        throw new SafeFetchError(
          "TOO_MANY_REDIRECTS",
          "That URL redirects too many times.",
        );
      }
      try {
        current = new URL(location, current).toString();
      } catch {
        throw new SafeFetchError("INVALID_URL", "That URL is not valid.");
      }
      continue;
    }

    return { statusCode, headers, body, finalUrl: current };
  }

  throw new SafeFetchError(
    "TOO_MANY_REDIRECTS",
    "That URL redirects too many times.",
  );
}
