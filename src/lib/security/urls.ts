/**
 * Render guard for URLs that end up in anchors.
 *
 * Crawled pages, sitemap entries and model output all flow into `href`s in
 * the workspace. Zod's `z.string().url()` only proves a string *parses* as a
 * URL — `javascript:alert(1)` parses fine — so parsing is not a scheme
 * allowlist. This is: http and https, no credentials, nothing else. A URL
 * that fails renders as plain text, never as a link.
 */
export function isHttpHref(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }
  if (parsed.username !== "" || parsed.password !== "") return false;
  return true;
}
