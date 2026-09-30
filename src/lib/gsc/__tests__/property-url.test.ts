import { describe, it, expect } from "vitest";
import { normalizeSiteUrl, describeProperty } from "@/lib/gsc/property-url";

describe("normalizeSiteUrl", () => {
  it("passes through a domain property", () => {
    expect(normalizeSiteUrl("sc-domain:Example.com")).toBe("sc-domain:example.com");
  });

  it("rejects a malformed domain property", () => {
    // A domain property with a path is not a thing, and forwarding it to
    // Google produces an opaque 404.
    expect(() => normalizeSiteUrl("sc-domain:example.com/path")).toThrow();
    expect(() => normalizeSiteUrl("sc-domain:")).toThrow();
  });

  it("forces https and a trailing slash on URL-prefix properties", () => {
    // Google treats these as distinct resources, so the same prefix written two
    // ways would create two separate connections.
    expect(normalizeSiteUrl("http://example.com")).toBe("https://example.com/");
    expect(normalizeSiteUrl("https://example.com/blog")).toBe("https://example.com/blog/");
    expect(normalizeSiteUrl("https://example.com/blog/")).toBe("https://example.com/blog/");
  });

  it("strips query and fragment, which are not part of a property", () => {
    expect(normalizeSiteUrl("https://example.com/?a=1#x")).toBe("https://example.com/");
  });

  it("rejects nonsense input", () => {
    expect(() => normalizeSiteUrl("not a url")).toThrow();
    expect(() => normalizeSiteUrl("ftp://example.com")).toThrow();
    expect(() => normalizeSiteUrl("")).toThrow();
  });
});

describe("describeProperty", () => {
  it("labels a domain property clearly", () => {
    expect(describeProperty("sc-domain:example.com")).toBe("example.com (whole domain)");
  });

  it("passes a URL prefix through", () => {
    expect(describeProperty("https://example.com/")).toBe("https://example.com/");
  });
});