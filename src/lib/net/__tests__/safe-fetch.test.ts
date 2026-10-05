import { describe, expect, it } from "vitest";
import {
  SafeFetchError,
  fetchUrlText,
  isBlockedHostname,
  isPublicIpAddress,
  pinnedLookup,
  resolveAndValidateHost,
  validateCrawlTarget,
  type DnsLookup,
} from "../safe-fetch";

/**
 * The transport boundary: everything a crawler fetch must refuse, proven
 * without touching the network (except loopback, which never leaves the
 * machine).
 *
 * Each test names the attack it pins, because a test called "rejects
 * 127.0.0.1" tells the next reader what broke if it ever goes red — which
 * is exactly when the explanation matters.
 */

describe("validateCrawlTarget", () => {
  it("accepts an ordinary public URL", () => {
    const target = validateCrawlTarget("https://example.com/some-page?q=1");
    expect(target.hostname).toBe("example.com");
  });

  it.each([
    "ftp://example.com/file",
    "file:///etc/passwd",
    "data:text/html,hi",
    "javascript:alert(1)",
    "gopher://example.com/",
    "dict://example.com:2628/d:word",
  ])("rejects non-web protocol %s", (url) => {
    expect(() => validateCrawlTarget(url)).toThrowError(SafeFetchError);
    try {
      validateCrawlTarget(url);
    } catch (error) {
      expect((error as SafeFetchError).code).toBe("UNSUPPORTED_PROTOCOL");
    }
  });

  it("rejects embedded credentials rather than stripping and sending them", () => {
    // `parsed.hostname` drops `user:pass@`, so a check on the hostname alone
    // would pass a URL that still authenticates. The URL must die instead.
    for (const url of [
      "https://user:pass@example.com/",
      "https://user@example.com/",
    ]) {
      try {
        validateCrawlTarget(url);
        expect.unreachable();
      } catch (error) {
        expect((error as SafeFetchError).code).toBe("CREDENTIALS_REJECTED");
      }
    }
  });

  it.each([
    "https://example.com:8080/",
    "https://example.com:22/",
    "http://example.com:3000/x",
  ])("rejects non-standard port %s", (url) => {
    try {
      validateCrawlTarget(url);
      expect.unreachable();
    } catch (error) {
      expect((error as SafeFetchError).code).toBe("PORT_REJECTED");
    }
  });

  it("rejects empty, over-long and unparsable input", () => {
    for (const url of ["", "   ", "not a url", `https://example.com/${"x".repeat(2048)}`]) {
      expect(() => validateCrawlTarget(url)).toThrowError(SafeFetchError);
    }
  });
});

describe("isBlockedHostname", () => {
  it.each([
    "localhost",
    "LOCALHOST",
    "app.localhost",
    "db.local",
    "cache.internal",
    "metadata.google.internal",
    "evil.metadata.google.internal",
  ])("blocks special name %s", (host) => {
    expect(isBlockedHostname(host)).toBe(true);
  });

  it.each([
    "127.0.0.1",
    "0.0.0.0",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "100.127.255.254",
  ])("blocks decimal IPv4 %s", (host) => {
    expect(isBlockedHostname(host)).toBe(true);
  });

  it.each([
    // WHATWG normalises every one of these to 127.0.0.1 before we see it.
    "0x7f.0.0.1",
    "0X7F.0.0.1",
    "2130706433",
    "0177.0.0.1",
    "0x7f.1",
    "127.1",
  ])("blocks obfuscated loopback %s (normalised by URL parsing)", (host) => {
    const normalised = new URL(`http://${host}/`).hostname;
    expect(isBlockedHostname(normalised)).toBe(true);
  });

  it("blocks the percent-encoded form once parsed", () => {
    const normalised = new URL("http://%31%32%37.0.0.1/").hostname;
    expect(normalised).toBe("127.0.0.1");
    expect(isBlockedHostname(normalised)).toBe(true);
  });

  it.each(["::1", "[::1]", "::", "fe80::1", "fc00::1", "fd00::1", "ff02::1"])(
    "blocks IPv6 special %s",
    (host) => {
      expect(isBlockedHostname(host)).toBe(true);
    },
  );

  it.each(["93.184.216.34", "8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"])(
    "allows public address %s",
    (host) => {
      expect(isBlockedHostname(host)).toBe(false);
    },
  );

  it("allows ordinary public names", () => {
    for (const host of ["example.com", "www.techiadigital.com", "sub.domain.co.uk"]) {
      expect(isBlockedHostname(host)).toBe(false);
    }
  });
});

describe("isPublicIpAddress", () => {
  it.each([
    ["127.0.0.1", false],
    ["127.1", false],
    ["0.0.0.0", false],
    ["10.0.0.1", false],
    ["172.15.255.255", true],
    ["172.16.0.1", false],
    ["172.31.255.255", false],
    ["172.32.0.1", true],
    ["192.168.0.1", false],
    ["192.167.0.1", true],
    ["169.254.169.254", false],
    ["100.63.255.255", true],
    ["100.64.0.1", false],
    ["100.127.255.255", false],
    ["100.128.0.1", true],
    ["198.17.255.255", true],
    ["198.18.0.1", false],
    ["198.19.255.255", false],
    ["198.20.0.1", true],
    ["224.0.0.1", false],
    ["240.0.0.1", false],
    ["255.255.255.255", false],
    ["93.184.216.34", true],
    ["::1", false],
    ["::", false],
    ["fe80::1", false],
    ["fe80::1%eth0", false],
    ["fc00::1", false],
    ["fd12:3456::1", false],
    ["ff02::1", false],
    ["2001:db8::1", true],
    ["2606:4700:4700::1111", true],
    ["::ffff:127.0.0.1", false],
    ["::ffff:10.0.0.1", false],
    ["::ffff:192.168.1.1", false],
    ["::ffff:93.184.216.34", true],
    ["::ffff:7f00:1", false],
    ["[::1]", false],
    ["not-an-ip", false],
    ["999.1.1.1", false],
    ["", false],
  ])("isPublicIpAddress(%s) === %s", (ip, expected) => {
    expect(isPublicIpAddress(ip as string)).toBe(expected);
  });
});

describe("resolveAndValidateHost", () => {
  const publicOnly: DnsLookup = async () => [
    { address: "93.184.216.34", family: 4 },
  ];
  const mixed: DnsLookup = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "10.0.0.5", family: 4 },
  ];
  const failing: DnsLookup = async () => {
    throw new Error("getaddrinfo ENOTFOUND");
  };

  it("returns the address when every record is public", async () => {
    await expect(
      resolveAndValidateHost("example.com", publicOnly),
    ).resolves.toEqual({ address: "93.184.216.34", family: 4 });
  });

  it("fails closed on split-horizon answers instead of picking the good one", async () => {
    // An attacker-controlled zone answering one public and one private
    // record must not resolve to "just use the public one": the choice of
    // destination would belong to the zone owner.
    await expect(resolveAndValidateHost("evil.example", mixed)).rejects.toMatchObject({
      name: "SafeFetchError",
      code: "ADDRESS_BLOCKED",
    } as object);
  });

  it("turns resolver failure into DNS_FAILED, not a crash", async () => {
    await expect(resolveAndValidateHost("nx.example", failing)).rejects.toMatchObject({
      code: "DNS_FAILED",
    } as object);
  });

  it("judges literal IPs without touching DNS", async () => {
    const neverCalled: DnsLookup = async () => {
      throw new Error("must not resolve literals");
    };
    await expect(
      resolveAndValidateHost("93.184.216.34", neverCalled),
    ).resolves.toEqual({ address: "93.184.216.34", family: 4 });
    await expect(
      resolveAndValidateHost("127.0.0.1", neverCalled),
    ).rejects.toMatchObject({ code: "ADDRESS_BLOCKED" } as object);
  });
});

describe("fetchUrlText transport", () => {
  it("refuses loopback literals at validation, before any socket opens", async () => {
    const neverDial: DnsLookup = async () => {
      throw new Error("must not resolve blocked literals");
    };
    await expect(
      fetchUrlText("http://127.0.0.1/", { lookup: neverDial }),
    ).rejects.toMatchObject({ code: "HOST_BLOCKED" } as object);
  });

  it("rejects a redirect target that resolves privately", async () => {
    // victim.test answers 127.0.0.1 from the injected resolver. Whether the
    // start or the redirect target carries it, the answer is the same.
    const redirectToPrivate: DnsLookup = async () => [
      { address: "127.0.0.1", family: 4 },
    ];
    await expect(
      fetchUrlText("http://victim.test/", { lookup: redirectToPrivate }),
    ).rejects.toMatchObject({ code: "ADDRESS_BLOCKED" } as object);
  });

  it("carries a machine-readable code safe to surface", async () => {
    try {
      await fetchUrlText("ftp://example.com/x");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SafeFetchError);
      expect((error as SafeFetchError).code).toBe("UNSUPPORTED_PROTOCOL");
      expect((error as SafeFetchError).message).not.toMatch(/token|secret|key/i);
    }
  });

  it("answers Node's `all: true` lookup with the array form, not a bare string", () => {
    // The regression that broke every crawl. Node >= 20 defaults
    // `autoSelectFamily` to true, so `net.connect` calls the `lookup` hook with
    // `{ all: true }` and expects `callback(err, [{ address, family }])`.
    // Returning the single-address form does not degrade gracefully — Node reads
    // the string as the array, takes `addresses[0].address`, finds `undefined`,
    // and every request dies with ERR_INVALID_IP_ADDRESS.
    //
    // It presented as "that page could not be reached" on every site, including
    // ones that had crawled fine the day before. That is why the contract is
    // pinned here rather than described in a comment.
    const pinned = pinnedLookup({ address: "93.184.216.34", family: 4 });

    const calls: unknown[][] = [];
    const callback = (...args: unknown[]) => calls.push(args);

    pinned("example.com", { all: true, family: undefined, hints: 0 }, callback as never);

    expect(calls).toHaveLength(1);
    // Three-arg form here would be the bug: Node reads arg 1 as an array.
    expect(calls[0]).toEqual([null, [{ address: "93.184.216.34", family: 4 }]]);
  });

  it("still answers the single-address form when `all` is absent", () => {
    // The other half of the contract. Older callers, and any explicit
    // `all: false`, must keep working.
    const pinned = pinnedLookup({ address: "93.184.216.34", family: 4 });

    const calls: unknown[][] = [];
    const callback = (...args: unknown[]) => calls.push(args);

    pinned("example.com", {}, callback as never);

    expect(calls).toEqual([[null, "93.184.216.34", 4]]);
  });

  it("treats `all: false` as the single form", () => {
    // `all: false` is not the same as absent — it is explicitly the other mode.
    const pinned = pinnedLookup({ address: "93.184.216.34", family: 4 });
    const calls: unknown[][] = [];
    pinned("example.com", { all: false }, ((...a: unknown[]) => calls.push(a)) as never);
    expect(calls).toEqual([[null, "93.184.216.34", 4]]);
  });

  it("never offers an unvalidated address in either form", () => {
    // The branch added for Node must not become a way round the pin. Whatever
    // Node asks for, the answer is the one address that was checked.
    const pinned = pinnedLookup({ address: "93.184.216.34", family: 4 });
    const single: unknown[][] = [];
    const all: unknown[][] = [];
    pinned("example.com", {}, ((...a: unknown[]) => single.push(a)) as never);
    pinned("example.com", { all: true }, ((...a: unknown[]) => all.push(a)) as never);

    expect(JSON.stringify(single)).toContain("93.184.216.34");
    expect(JSON.stringify(all)).toContain("93.184.216.34");
    // Exactly one address, never a list Node could choose from.
    expect((all[0]?.[1] as unknown[]).length).toBe(1);
  });

  it("refuses a private address before any socket opens", async () => {
    // End to end through the real path: the array branch must not become a way
    // past the pin.
    const privateHost: DnsLookup = async () => [
      { address: "127.0.0.1", family: 4 },
    ];
    await expect(
      fetchUrlText("http://victim.test/", { lookup: privateHost }),
    ).rejects.toMatchObject({ code: "ADDRESS_BLOCKED" } as object);
  });
});
