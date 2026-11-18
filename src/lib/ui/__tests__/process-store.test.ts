import { describe, expect, it } from "vitest";
import { describeRequest } from "@/lib/ui/process-store";

describe("describeRequest", () => {
  // The dock's label is what tells someone waiting for a long crawl what is
  // actually running, so the mapping from route to words is worth pinning.
  it("names an audit", () => {
    const described = describeRequest("/api/audits", { method: "POST" });
    expect(described?.label).toBe("Running audit");
    expect(described?.tone).toBe("audit");
  });

  it("names a rerun with the caller's label", () => {
    const described = describeRequest("/api/audits", {
      method: "POST",
      headers: { "x-oc-process": "Auditing example.com", "x-oc-kind": "audit" },
    });
    expect(described?.label).toBe("Auditing example.com");
  });

  it("names a sync and a report", () => {
    expect(describeRequest("/api/gsc/sync", { method: "POST" })?.tone).toBe("sync");
    expect(
      describeRequest("/api/sites/abc/report/send", { method: "POST" })?.label,
    ).toBe("Sending report");
  });

  it("ignores navigation and prefetch traffic", () => {
    expect(describeRequest("/sites/abc", { method: "GET" })).toBeNull();
    expect(describeRequest("/_next/static/chunk.js", { method: "GET" })).toBeNull();
  });

  it("falls back to a neutral label for an unknown API route", () => {
    const described = describeRequest("/api/something-new", { method: "POST" });
    expect(described?.label).toBe("Working");
    expect(described?.tone).toBe("general");
  });
});
