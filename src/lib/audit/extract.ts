import { parse, type HTMLElement, type Node } from "node-html-parser";
import { PageFactsSchema, type PageFacts } from "./types";

/** Elements whose text is chrome, not content. Stripped before counting words. */
const BOILERPLATE_SELECTORS = [
  "script",
  "style",
  "noscript",
  "template",
  "nav",
  "header",
  "footer",
  "aside",
  "form",
  "svg",
  "iframe",
];

/** Containers that, when present, are the actual article body. */
const CONTENT_SELECTORS = ["article", "main", "[role=main]", "#content", ".content"];

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Read an attribute as `string | null`.
 *
 * node-html-parser returns `undefined` for an absent attribute, but our schema
 * models "absent" as `null`. Normalising here keeps every call site simple and
 * stops schema validation from failing on ordinary pages.
 */
function attr(element: HTMLElement, name: string): string | null {
  return element.getAttribute(name) ?? null;
}

/** Read a meta tag's content by name, else by property (Open Graph). */
function metaContent(
  root: HTMLElement,
  key: string,
  attr: "name" | "property" = "name",
): string | null {
  const el = root.querySelector(`meta[${attr}="${key}"]`);
  const value = el?.getAttribute("content");
  return value && value.trim() ? collapse(value) : null;
}

/** Find the charset declared in the meta tag, case-insensitively. */
function readCharset(root: HTMLElement): string | null {
  const declared = root.querySelector("meta[charset]")?.getAttribute("charset");
  if (declared?.trim()) return declared.trim();

  const content = root.querySelector('meta[http-equiv="content-type" i]')?.getAttribute("content");
  if (!content) return null;
  const match = /charset=([\w-]+)/i.exec(content);
  return match?.[1] ?? null;
}

/**
 * Collect JSON-LD blocks. We keep the raw text even when it fails to parse —
 * a malformed JSON-LD block is itself a finding worth reporting.
 */
function readJsonLd(root: HTMLElement): PageFacts["jsonLd"] {
  const scripts = root.querySelectorAll('script[type="application/ld+json"]');
  return scripts.map((script) => {
    const raw = script.rawText?.trim() ?? script.text?.trim() ?? "";
    if (!raw) {
      return { raw: "", error: "Block is empty", type: null };
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      // Many sites emit an array, or @graph, which both hide the real @type.
      const type = extractJsonLdType(parsed);
      return { raw, error: null, type };
    } catch (error) {
      return {
        raw,
        error: error instanceof Error ? error.message : "Invalid JSON",
        type: null,
      };
    }
  });
}

/** Best-effort @type extraction across array / @graph / single-object shapes. */
function extractJsonLdType(parsed: unknown): string | null {
  if (Array.isArray(parsed)) {
    for (const entry of parsed) {
      const found = extractJsonLdType(entry);
      if (found) return found;
    }
    return null;
  }
  if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;

    const graph = record["@graph"];
    if (Array.isArray(graph)) {
      for (const entry of graph) {
        const found = extractJsonLdType(entry);
        if (found) return found;
      }
    }

    const type = record["@type"];
    if (typeof type === "string") return type;
    if (Array.isArray(type) && typeof type[0] === "string") return type[0];
  }
  return null;
}

/**
 * Count words in visible text.
 *
 * We prefer a real content container when the page has one, because counting
 * nav + footer words makes every page look substantial and hides thin content.
 */
function countWords(root: HTMLElement): { content: number; raw: number } {
  const rawText = collapse(root.text ?? "");
  const raw = rawText ? rawText.split(/\s+/).filter(Boolean).length : 0;

  const scratch = parse(root.toString(), {
    lowerCaseTagName: false,
    comment: false,
    blockTextElements: { script: false, noscript: false, style: false, pre: true },
  });

  for (const selector of BOILERPLATE_SELECTORS) {
    scratch.querySelectorAll(selector).forEach((el) => el.remove());
  }

  const container = findContentContainer(scratch);
  const text = collapse(container?.text ?? "");
  const content = text ? text.split(/\s+/).filter(Boolean).length : 0;

  return { content, raw };
}

/** The narrowest element that plausibly holds the article body. */
function findContentContainer(root: HTMLElement): HTMLElement {
  for (const selector of CONTENT_SELECTORS) {
    const match = root.querySelector(selector);
    if (match) return match;
  }
  return root;
}

/** Walk every descendant collecting the values we need. */
function collectLinks(root: HTMLElement, baseUrl: string): PageFacts["links"] {
  return root
    .querySelectorAll("a")
    .map((el) => {
      const href = el.getAttribute("href");
      if (!href) return null;

      // `new URL` happily resolves mailto:, tel: and javascript:, but those are
      // not crawlable pages. Leave absoluteUrl null so the crawler skips them
      // while `href` still preserves the evidence for link rules.
      let absoluteUrl: string | null = null;
      try {
        const resolved = new URL(href, baseUrl);
        if (resolved.protocol === "http:" || resolved.protocol === "https:") {
          absoluteUrl = resolved.toString();
        }
      } catch {
        absoluteUrl = null;
      }

      return {
        href: collapse(href),
        absoluteUrl,
        rel: attr(el, "rel"),
        text: collapse(el.text ?? ""),
      };
    })
    .filter((link): link is NonNullable<typeof link> => link !== null);
}

function collectImages(root: HTMLElement): PageFacts["images"] {
  return root.querySelectorAll("img").map((el) => ({
    src: attr(el, "src") ?? attr(el, "data-src") ?? "",
    // A bare `alt=""` is a deliberate decorative marker; only a *missing*
    // alt attribute counts as a missing description.
    alt: attr(el, "alt"),
    hasWidth: el.hasAttribute("width"),
    hasHeight: el.hasAttribute("height"),
    loading: attr(el, "loading"),
  }));
}

function collectHeadings(root: HTMLElement): PageFacts["headings"] {
  return root
    .querySelectorAll("h1, h2, h3, h4, h5, h6")
    .map((el) => {
      const tag = el.rawTagName.toLowerCase();
      return {
        level: Number.parseInt(tag.slice(1), 10),
        text: collapse(el.text ?? ""),
      };
    })
    .filter((heading) => heading.level >= 1 && heading.level <= 6);
}

/**
 * Build PageFacts from a raw response. Pure: no network, no database.
 *
 * `finalUrl` is the URL after redirects, which matters because canonical and
 * href checks must resolve against where the page actually landed.
 */
export function extractPageFacts(input: {
  url: string;
  finalUrl: string;
  statusCode: number;
  html: string;
  headers?: Record<string, string>;
}): PageFacts {
  const { url, finalUrl, statusCode, html } = input;

  // Lower-case header keys so `x-robots-tag` lookups are predictable.
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.headers ?? {})) {
    headers[key.toLowerCase()] = value;
  }

  const root = parse(html, {
    lowerCaseTagName: false,
    comment: false,
    blockTextElements: { script: true, noscript: true, style: true, pre: true },
  });

  const titleEl = root.querySelector("title");
  const title = titleEl ? collapse(titleEl.text ?? "") : null;

  const htmlEl = root.querySelector("html");
  const langAttr = htmlEl?.getAttribute("lang") ?? null;

  const { content: wordCount, raw: rawWordCount } = countWords(root);

  const facts: PageFacts = {
    url,
    finalUrl,
    statusCode,
    contentType: headers["content-type"],
    headers,

    title: title && title.length ? title : null,
    metaDescription: metaContent(root, "description"),
    metaRobots: metaContent(root, "robots"),
    canonicalUrl: root.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null,
    lang: langAttr?.trim() || null,
    charset: readCharset(root),
    viewport: metaContent(root, "viewport"),

    openGraph: {
      title: metaContent(root, "og:title", "property"),
      description: metaContent(root, "og:description", "property"),
      image: metaContent(root, "og:image", "property"),
      url: metaContent(root, "og:url", "property"),
      type: metaContent(root, "og:type", "property"),
      siteName: metaContent(root, "og:site_name", "property"),
    },
    twitterCard: metaContent(root, "twitter:card"),

    h1: collectHeadings(root)
      .filter((heading) => heading.level === 1)
      .map((heading) => heading.text),
    headings: collectHeadings(root),

    links: collectLinks(root, finalUrl),
    images: collectImages(root),
    jsonLd: readJsonLd(root),

    wordCount,
    rawWordCount,
    byteSize: Buffer.byteLength(html, "utf8"),
  };

  // Validate at the boundary so a parsing bug surfaces here rather than in a rule.
  return PageFactsSchema.parse(facts);
}