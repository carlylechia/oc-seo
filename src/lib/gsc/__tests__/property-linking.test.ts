import { describe, it, expect } from "vitest";
import { originFromProperty } from "@/lib/gsc/service";
import { matchPropertyForOrigin } from "@/lib/gsc/search-console";
import { normalizeSiteUrl } from "@/lib/gsc/property-url";

/**
 * These pin the property-linking rules the agency workflow depends on.
 *
 * The refactor changed the unit of OAuth from "one connection per site" to
 * "one account holding many properties". The failure mode that matters is
 * subtle: a property resolved to the wrong origin would create a second site
 * record for the same website, splitting its history in two.
 */

describe("originFromProperty", () => {
  it("maps a domain property to a bare https origin", () => {
    expect(originFromProperty("sc-domain:Example.com")).toBe("https://example.com");
  });

  it("reduces a URL prefix to its origin", () => {
    // Both / and /blog/ are the same site as far as our identity is concerned;
    // keeping the path would create a duplicate record for one website.
    expect(originFromProperty("https://example.com/")).toBe("https://example.com");
    expect(originFromProperty("https://example.com/blog/")).toBe("https://example.com");
  });

  it("strips www so a prefix property matches its domain property", () => {
    expect(originFromProperty("https://www.example.com/")).toBe("https://example.com");
  });
});

describe("normalizeSiteUrl before linking", () => {
  it("collapses spellings that Google treats as different resources", () => {
    // Left un-normalised, http://x.com and https://x.com/ are two distinct
    // properties and would both attach to the same site, with the second
    // silently overwriting the first.
    expect(normalizeSiteUrl("http://example.com")).toBe("https://example.com/");
    expect(normalizeSiteUrl("https://example.com/blog")).toBe("https://example.com/blog/");
    expect(normalizeSiteUrl("https://example.com/blog/")).toBe("https://example.com/blog/");
  });

  it("is idempotent, so re-attaching does not drift", () => {
    const once = normalizeSiteUrl("http://www.example.com/blog");
    expect(normalizeSiteUrl(once)).toBe(once);
  });
});

describe("one account, many properties", () => {
  const accountProperties = [
    "sc-domain:techiadigital.com",
    "https://client-a.com/",
    "https://client-b.com/",
    "sc-domain:client-c.com",
  ];

  it("matches each site to its own property on the same account", () => {
    // The agency case: one consent, many clients. Each link must resolve to
    // the right property without another OAuth round trip.
    const sites = accountProperties.map((propertyUrl) => ({
      propertyUrl,
      siteUrl: propertyUrl,
    }));

    expect(
      matchPropertyForOrigin(sites, "https://techiadigital.com")?.siteUrl,
    ).toBe("sc-domain:techiadigital.com");
    expect(
      matchPropertyForOrigin(sites, "https://client-a.com")?.siteUrl,
    ).toBe("https://client-a.com/");
    expect(
      matchPropertyForOrigin(sites, "https://client-c.com")?.siteUrl,
    ).toBe("sc-domain:client-c.com");
  });

  it("returns no match for a site the account cannot see", () => {
    const sites = [{ siteUrl: "sc-domain:techiadigital.com" }];
    expect(matchPropertyForOrigin(sites, "https://unknown-client.com")).toBeNull();
  });

  it("prefers the domain property over a prefix for the same host", () => {
    // Attaching the prefix would miss every other subdomain, so the broader
    // property is the better default when both are available.
    const sites = [
      { siteUrl: "https://example.com/" },
      { siteUrl: "sc-domain:example.com" },
    ];
    expect(matchPropertyForOrigin(sites, "https://example.com")?.siteUrl).toBe(
      "sc-domain:example.com",
    );
  });

  it("does not treat a subdomain property as covering the apex", () => {
    // blog.example.com is a different site from example.com. Linking it to the
    // apex would attribute one property's traffic to another.
    const sites = [{ siteUrl: "sc-domain:blog.example.com" }];
    expect(matchPropertyForOrigin(sites, "https://example.com")).toBeNull();
  });

  it("is stable across repeated calls, so re-linking is idempotent", () => {
    const sites = [{ siteUrl: "sc-domain:example.com" }];
    const first = matchPropertyForOrigin(sites, "https://example.com");
    const second = matchPropertyForOrigin(sites, "https://example.com");
    expect(first?.siteUrl).toBe(second?.siteUrl);
  });
});