import { extractPageFacts } from "./extract";
import {
  normalizeUrl,
  isLikelyNonContentPath,
  isSameSite,
  toOrigin,
  safeAbsolute,
} from "./url";
import {
  fetchUrlText,
  validateCrawlTarget,
  SafeFetchError,
  MAX_AUX_BYTES,
  MAX_COMPRESSED_BYTES,
  MAX_DECOMPRESSED_BYTES,
} from "@/lib/net/safe-fetch";
import { SiteContextSchema, type AuditReport, type Issue, type PageFacts, type SiteContext } from "./types";
import { auditPage, auditSite } from "./rules";
import { scoreReport } from "./scoring";
import { IssueArraySchema } from "./types";

export interface CrawlOptions {
  /** Hard ceiling on pages to fetch. Protects us and the target site. */
  maxPages?: number;
  /** Per-request timeout in ms. */
  timeoutMs?: number;
  /** Stop when the site returns this many consecutive failures. */
  maxConsecutiveFailures?: number;
  /** Polite delay between requests to the same host, in ms. */
  delayMs?: number;
  /**
   * Injected for tests.
   *
   * A supplied transport bypasses the safe-fetch gates below (DNS pinning,
   * byte caps, redirect revalidation) — it exists so unit tests can feed
   * canned HTML to the parser without network. Production never passes one:
   * every route and service calls with the default, and the default is the
   * guarded path. If you are reaching for this in non-test code, stop and
   * use the safe path instead.
   */
  fetchImpl?: typeof fetch;
  /** Called as pages are fetched, for progress display. */
  onProgress?: (info: { fetched: number; url: string; status: number | null }) => void;
  /**
   * Backstop on link depth from the start URL. `maxPages` already caps total
   * work; this caps how deep a chain can run, so a spider trap of nested
   * links (calendars, filters, pagination) cannot churn the queue.
   */
  maxDepth?: number;
  /** Wall-clock ceiling for the whole crawl. The route's maxDuration sits above this. */
  deadlineMs?: number;
}

const DEFAULTS = {
  maxPages: 50,
  timeoutMs: 15_000,
  maxConsecutiveFailures: 5,
  delayMs: 250,
  maxDepth: 12,
  deadlineMs: 240_000,
} as const;

/** We only analyse HTML. Skip anything else we encounter. */
const HTML_CONTENT_TYPE = /^text\/html|application\/xhtml/i;

const USER_AGENT =
  process.env.CRAWLER_USER_AGENT ??
  "OC-SEO-Audit/0.1 (+https://techiadigital.com/bot)";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch a URL with a timeout, returning the response and body.
 * Never throws: network failures come back as a null result so the crawl can
 * record the failure and keep going.
 *
 * Two transports live here. The guarded path (`fetchUrlText`) validates,
 * resolves, pins, caps and revalidates — see `src/lib/net/safe-fetch.ts`.
 * The injected path is byte-for-byte the old behaviour, kept so unit tests
 * can feed canned HTML to the parser. `validateCrawlTarget` still runs first
 * either way: syntax gates cost nothing and apply to every transport.
 */
async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch | undefined,
  opts: { maxBytes?: number; allowedContentTypes?: RegExp } = {},
): Promise<
  | { response: { status: number; headers: Headers; url: string; ok: boolean }; body: string }
  | { error: string }
> {
  try {
    // Cheap syntax gate first so malformed queue entries never reach a socket.
    // Full DNS + pinning enforcement happens inside fetchUrlText.
    validateCrawlTarget(url);
  } catch (error) {
    return {
      error:
        error instanceof SafeFetchError
          ? error.message
          : `Not a fetchable URL: ${url}`,
    };
  }

  if (fetchImpl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(url, {
        signal: controller.signal,
        redirect: "follow",
        headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
      });
      const body = await response.text();
      return {
        response: {
          status: response.status,
          headers: response.headers,
          url: response.url,
          ok: response.ok,
        },
        body,
      };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.name === "AbortError"
            ? `Timed out after ${timeoutMs}ms`
            : error.message
          : "Unknown fetch error";
      return { error: message };
    } finally {
      clearTimeout(timer);
    }
  }

  try {
    const result = await fetchUrlText(url, {
      timeoutMs,
      maxCompressedBytes: opts.maxBytes ?? MAX_COMPRESSED_BYTES,
      maxDecompressedBytes: opts.maxBytes
        ? Math.ceil(opts.maxBytes * 1.25)
        : MAX_DECOMPRESSED_BYTES,
      allowedContentTypes: opts.allowedContentTypes,
    });
    const headers = new Headers();
    for (const [key, value] of Object.entries(result.headers)) {
      headers.set(key, Array.isArray(value) ? value.join(", ") : value);
    }
    return {
      response: {
        status: result.statusCode,
        headers,
        url: result.finalUrl,
        ok: result.statusCode >= 200 && result.statusCode < 300,
      },
      body: result.body,
    };
  } catch (error) {
    return {
      error:
        error instanceof SafeFetchError ? error.message : "Unknown fetch error",
    };
  }
}

function headersToRecord(headers: Headers): Record<string, string> {
  const record: Record<string, string> = {};
  headers.forEach((value, key) => {
    record[key.toLowerCase()] = value;
  });
  return record;
}

/**
 * Parse robots.txt well enough to respect it.
 *
 * This is a simplified implementation: it takes the most specific matching
 * user-agent group, and the first Disallow encountered wins within a group,
 * which matches the widely-implemented behaviour of major crawlers.
 */
export function isAllowedByRobots(robotsTxt: string | null, pathname: string, userAgent = USER_AGENT): boolean {
  if (!robotsTxt) return true;

  const lines = robotsTxt.split(/\r?\n/);
  const ua = userAgent.toLowerCase();

  const groups: { agents: string[]; disallow: string[]; allow: string[] }[] = [];
  let current: { agents: string[]; disallow: string[]; allow: string[] } | null = null;
  let lastWasAgent = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;

    const separator = line.indexOf(":");
    if (separator === -1) continue;

    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], disallow: [], allow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }

    lastWasAgent = false;
    if (!current) continue;

    if (key === "disallow") current.disallow.push(value);
    if (key === "allow") current.allow.push(value);
  }

  // Prefer the group naming us specifically, else the wildcard group.
  const specific = groups.find((group) => group.agents.some((agent) => agent !== "*" && ua.includes(agent)));
  const wildcard = groups.find((group) => group.agents.includes("*"));
  const group = specific ?? wildcard;
  if (!group) return true;

  const matches = (patterns: string[]) =>
    patterns.some((pattern) => {
      if (!pattern) return false;
      // Support the '*' wildcard and '$' end-anchor that crawlers honour.
      const regex = new RegExp(
        `^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")}`,
      );
      return regex.test(pathname);
    });

  if (matches(group.allow)) return true;
  return !matches(group.disallow);
}

/** Pull Sitemap: directives out of robots.txt. */
function sitemapsFromRobots(robotsTxt: string | null, origin: string): string[] {
  if (!robotsTxt) return [];
  const urls: string[] = [];
  for (const line of robotsTxt.split(/\r?\n/)) {
    const match = /^\s*sitemap\s*:\s*(\S+)/i.exec(line);
    const href = match?.[1];
    if (!href) continue;
    const absolute = safeAbsolute(href, origin);
    if (absolute) urls.push(absolute);
  }
  return urls;
}

/**
 * Extract <loc> entries from a sitemap or sitemap index, following one level
 * of index so a sitemap of sitemaps still resolves to page URLs.
 */
export async function readSitemap(
  url: string,
  fetchImpl: typeof fetch | undefined,
  timeoutMs: number,
): Promise<string[]> {
  const result = await fetchWithTimeout(url, timeoutMs, fetchImpl, {
    maxBytes: MAX_AUX_BYTES,
  });
  if ("error" in result) return [];

  const { response, body } = result;
  if (!response.ok) return [];

  // Extract <loc> values, dropping any that fail the regex capture.
  const locs = (text: string): string[] =>
    [...text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)]
      .map((match) => match[1])
      .filter((value): value is string => Boolean(value));

  // A sitemap index points at more sitemaps rather than pages.
  if (/<sitemapindex/i.test(body)) {
    const nested = await Promise.all(
      locs(body)
        .slice(0, 5)
        .map((loc) => readSitemap(loc, fetchImpl, timeoutMs)),
    );
    return nested.flat();
  }

  return locs(body);
}

/** Fetch robots.txt for a site. */
async function readRobots(
  origin: string,
  fetchImpl: typeof fetch | undefined,
  timeoutMs: number,
): Promise<SiteContext["robotsTxt"]> {
  const result = await fetchWithTimeout(`${origin}/robots.txt`, timeoutMs, fetchImpl, {
    maxBytes: MAX_AUX_BYTES,
  });
  if ("error" in result) return { statusCode: null, body: null };
  return { statusCode: result.response.status, body: result.body };
}

/**
 * Crawl a site and produce a full audit report.
 *
 * Queue strategy is breadth-first from the root. `maxPages` is a hard ceiling:
 * we stop even if there is more to fetch, so a large site cannot run away.
 */
export interface CrawlOutcome extends AuditReport {
  /** Parsed page facts, for callers that want the raw data (tests, CLI). */
  pageFacts: PageFacts[];
}

export async function crawlAndAudit(
  startUrl: string,
  options: CrawlOptions = {},
): Promise<CrawlOutcome> {
  const {
    maxPages = DEFAULTS.maxPages,
    timeoutMs = DEFAULTS.timeoutMs,
    maxConsecutiveFailures = DEFAULTS.maxConsecutiveFailures,
    delayMs = DEFAULTS.delayMs,
    fetchImpl,
    onProgress,
    maxDepth = DEFAULTS.maxDepth,
    deadlineMs = DEFAULTS.deadlineMs,
  } = options;

  const origin = toOrigin(startUrl);
  if (!origin) throw new Error(`Not a crawlable URL: ${startUrl}`);

  const robotsTxt = await readRobots(origin, fetchImpl, timeoutMs);
  const sitemapCandidates = sitemapsFromRobots(robotsTxt?.body ?? null, origin);

  const sitemapUrls: string[] =
    sitemapCandidates.length > 0
      ? (await Promise.all(sitemapCandidates.slice(0, 3).map((url) => readSitemap(url, fetchImpl, timeoutMs)))).flat()
      : await readSitemap(`${origin}/sitemap.xml`, fetchImpl, timeoutMs);

  const site: SiteContext = SiteContextSchema.parse({
    origin,
    robotsTxt,
    sitemapUrls,
  });

  // Site-wide findings are computed once and reported against the site origin.
  const issues: Issue[] = auditSite(site);

  // The crawl boundary, enforced at enqueue time below: this origin, and
  // paths robots.txt allows. A poisoned sitemap or a malicious link cannot
  // drag the crawl onto another host, and a disallowed path is never fetched
  // — the product promises to respect robots.txt, and the promise is kept
  // here rather than in the report text.
  const robotsBody = robotsTxt?.body ?? null;
  const allowedHere = (url: string): boolean => {
    if (!isSameSite(url, origin)) return false;
    try {
      if (!isAllowedByRobots(robotsBody, new URL(url).pathname)) return false;
    } catch {
      return false;
    }
    return true;
  };

  const rootNormalized = normalizeUrl(origin);
  const queue: { url: string; depth: number }[] =
    rootNormalized && allowedHere(rootNormalized)
      ? [{ url: rootNormalized, depth: 0 }]
      : [];
  const seen = new Set<string>(queue.map((entry) => entry.url));
  const facts: PageFacts[] = [];

  let pagesFailed = 0;
  let consecutiveFailures = 0;
  const startedAt = Date.now();

  while (queue.length > 0 && facts.length < maxPages) {
    if (Date.now() - startedAt > deadlineMs) break;

    const { url: next, depth } = queue.shift()!;

    const result = await fetchWithTimeout(next, timeoutMs, fetchImpl, {
      allowedContentTypes: HTML_CONTENT_TYPE,
    });

    if ("error" in result) {
      pagesFailed += 1;
      consecutiveFailures += 1;
      onProgress?.({ fetched: facts.length, url: next, status: null });
      if (consecutiveFailures >= maxConsecutiveFailures) break;
      continue;
    }

    const { response, body } = result;
    const contentType = response.headers.get("content-type") ?? undefined;
    const status = response.status;

    // Only HTML gets analysed; other content types are noted and skipped.
    if (status >= 400 || !contentType || !HTML_CONTENT_TYPE.test(contentType)) {
      pagesFailed += 1;
      consecutiveFailures += 1;
      onProgress?.({ fetched: facts.length, url: next, status });
      if (consecutiveFailures >= maxConsecutiveFailures) break;
      continue;
    }

    consecutiveFailures = 0;

    const page = extractPageFacts({
      url: next,
      finalUrl: response.url || next,
      statusCode: status,
      html: body,
      headers: headersToRecord(response.headers),
    });

    facts.push(page);
    // Attribute each finding to the page that produced it so the report can
    // group by page without re-running the rules.
    issues.push(...auditPage(page, site).map((issue) => ({ ...issue, pageUrl: page.url })));
    onProgress?.({ fetched: facts.length, url: next, status });

    // Queue internal links we have not seen, skipping obvious boilerplate.
    // Depth, same-site and robots gates all apply here: this is the only
    // place new URLs enter the crawl, so it is the only place they need
    // checking. A link the site does not want crawled, or pointing
    // elsewhere, dies here rather than at fetch time.
    if (facts.length < maxPages && depth < maxDepth) {
      for (const link of page.links) {
        if (!link.absoluteUrl) continue;
        const normalized = normalizeUrl(link.absoluteUrl, page.finalUrl);
        if (!normalized || seen.has(normalized)) continue;
        if (queue.length + facts.length >= maxPages * 3) break;

        const { pathname } = new URL(normalized);
        if (isLikelyNonContentPath(pathname)) continue;
        if (!allowedHere(normalized)) continue;

        seen.add(normalized);
        queue.push({ url: normalized, depth: depth + 1 });
      }
    }

    // Sitemap URLs are prioritised as a crawl source: they are the site's own
    // declaration of what it wants indexed, so they beat guessed internal links.
    // Same gates: a sitemap is site-supplied input, and `safeAbsolute` does not
    // check where it points.
    if (facts.length < maxPages) {
      for (const sitemapUrl of sitemapUrls) {
        const normalized = normalizeUrl(sitemapUrl);
        if (normalized && !seen.has(normalized) && allowedHere(normalized)) {
          seen.add(normalized);
          queue.unshift({ url: normalized, depth: 0 });
        }
      }
    }

    if (delayMs > 0) await sleep(delayMs);
  }

  // Validate before returning so a rule bug cannot corrupt stored data.
  const validatedIssues = IssueArraySchema.parse(issues);
  const report = scoreReport({
    origin,
    pages: facts,
    issues: validatedIssues,
    pagesFailed,
  });

  return { ...report, pageFacts: facts };
}