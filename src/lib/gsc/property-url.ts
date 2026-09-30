/**
 * Normalise a Search Console property identifier.
 *
 * Two forms exist in the wild and the API treats them as different resources:
 *   - `sc-domain:example.com`  (domain property, covers all subdomains)
 *   - `https://example.com/`   (URL-prefix property, covers one prefix)
 *
 * They are not interchangeable and swapping one for the other produces a 404
 * that is very hard to debug. This rejects anything that is not one of the two
 * recognised shapes rather than silently forwarding junk to Google.
 */

export function normalizeSiteUrl(input: string): string {
  const trimmed = input.trim();

  if (trimmed.startsWith("sc-domain:")) {
    const domain = trimmed.slice("sc-domain:".length).trim().toLowerCase();
    if (!domain || domain.includes("/") || domain.includes(" ")) {
      throw new Error(`Invalid domain property: ${input}`);
    }
    return `sc-domain:${domain}`;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`Invalid Search Console property: ${input}`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Search Console properties must be http or https: ${input}`);
  }

  // Normalise the shape so two spellings of the same prefix do not create two
  // connections. Google treats a missing trailing slash as a distinct resource.
  url.protocol = "https:";
  url.hash = "";
  url.search = "";
  if (!url.pathname.endsWith("/")) url.pathname += "/";

  return url.toString();
}

/** Human-readable label for a property, for display in a picker. */
export function describeProperty(propertyUrl: string): string {
  if (propertyUrl.startsWith("sc-domain:")) {
    return `${propertyUrl.slice("sc-domain:".length)} (whole domain)`;
  }
  return propertyUrl;
}