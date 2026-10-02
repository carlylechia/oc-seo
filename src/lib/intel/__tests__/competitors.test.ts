import { describe, expect, it } from "vitest";
import {
  MIN_PAGES_FOR_TOPIC_COMPARISON,
  compareCompetitor,
  labelFor,
  type CompetitorProfile,
} from "../competitors";

const profile = (over: Partial<CompetitorProfile> = {}): CompetitorProfile => ({
  label: "example.com",
  score: 60,
  pagesCrawled: 40,
  // `Partial` makes overrides optional but the return type demands them, so the
  // default has to be spelled out rather than inferred away.
  pagesFailed: 0,
  topics: [],
  issueCounts: {},
  ...over,
});

const you = profile({
  label: "yoursite.com",
  score: 60,
  topics: ["dental implants", "teeth whitening"],
  issueCounts: { "meta.title.missing": 5, "image.missing_alt": 12 },
});

const them = profile({
  label: "competitor.com",
  score: 78,
  topics: ["dental implants", "dental implant cost", "invisalign"],
  issueCounts: { "meta.title.missing": 1, "structured_data.missing": 30 },
});

describe("topic comparison", () => {
  const result = compareCompetitor(you, them);

  it("finds subjects they cover that we do not", () => {
    expect(result.topicsTheyCover).toContain("invisalign");
    // "dental implants" is on both sides.
    expect(result.topicsTheyCover).not.toContain("dental implants");
  });

  it("finds subjects we cover that they do not", () => {
    expect(result.topicsYouCover).toContain("teeth whitening");
  });

  it("treats a longer variant of a shared topic as the same subject", () => {
    // "dental implant cost" contains "dental implant". Reporting it as a gap
    // they cover and we do not is the most obvious way to get this wrong.
    expect(result.topicsTheyCover).not.toContain("dental implant cost");
  });

  it("deduplicates a topic repeated across pages", () => {
    const noisy = profile({
      topics: ["dental implants", "dental implants", "dental implants"],
    });
    const once = compareCompetitor(noisy, them);

    // Three copies of one phrase is one subject, not three.
    expect(once.topicsTheyCover.filter((t) => t === "dental implants")).toHaveLength(0);
  });

  it("is symmetric — the gap reads the same from both sides", () => {
    const forward = compareCompetitor(you, them);
    const backward = compareCompetitor(them, you);

    // What they cover that you do not is what you do not cover that they do.
    expect(backward.topicsYouCover).toEqual(forward.topicsTheyCover);
    expect(backward.topicsTheyCover).toEqual(forward.topicsYouCover);
  });
});

describe("technical comparison", () => {
  const result = compareCompetitor(you, them);

  it("reports rules where we are worse", () => {
    expect(result.rulesWorseThanThem.map((r) => r.ruleCode)).toContain(
      "image.missing_alt",
    );
    expect(result.rulesWorseThanThem.map((r) => r.ruleCode)).toContain(
      "meta.title.missing",
    );
  });

  it("reports rules where they are worse", () => {
    // The whole point. A one-sided comparison is the vendor talking to itself.
    expect(result.rulesBetterThanThem.map((r) => r.ruleCode)).toContain(
      "structured_data.missing",
    );
  });

  it("puts the biggest relative gap first", () => {
    // 12 vs 0 is a bigger story than 5 vs 1.
    expect(result.rulesWorseThanThem[0]!.ruleCode).toBe("image.missing_alt");
  });

  it("omits rules where the two sides are equal", () => {
    const equal = compareCompetitor(
      profile({ issueCounts: { "a.rule": 3 } }),
      profile({ issueCounts: { "a.rule": 3 } }),
    );
    expect(equal.rulesWorseThanThem).toHaveLength(0);
    expect(equal.rulesBetterThanThem).toHaveLength(0);
  });

  it("carries both an advantage and a disadvantage", () => {
    const comparisons = compareCompetitor(you, them).comparisons.map((c) => c.kind);
    expect(comparisons).toContain("TECH_ADVANTAGE");
    expect(comparisons).toContain("TECH_ADVANTAGE_THEIRS");
  });
});

describe("it refuses to over-claim", () => {
  it("cavesats a topic comparison built on too few pages", () => {
    const thin = compareCompetitor(
      profile({ pagesCrawled: 2, topics: ["dental implants"] }),
      profile({ pagesCrawled: 3, topics: ["invisalign"] }),
    );

    expect(thin.caveat).toMatch(new RegExp(String(MIN_PAGES_FOR_TOPIC_COMPARISON)));
  });

  it("does not caveat a comparison with enough pages", () => {
    expect(compareCompetitor(you, them).caveat).toBeNull();
  });

  it("cavesats when one side has no usable titles or headings", () => {
    const result = compareCompetitor(profile({ topics: [] }), them);
    expect(result.caveat).toMatch(/no usable titles/i);
  });

  it("cavesats when one side was crawled far more deeply", () => {
    // The bug this prevents: comparing 25 of our pages against 60 of theirs and
    // reporting 435 "subjects you have no page for", when much of that is simply
    // pages we never looked at.
    const result = compareCompetitor(
      profile({ pagesCrawled: 25, topics: ["dental implants"] }),
      profile({ pagesCrawled: 60, topics: ["dental implants", "invisalign"] }),
    );

    expect(result.caveat).toMatch(/crawled much less deeply/i);
    expect(result.caveat).toContain("25");
    expect(result.caveat).toContain("60");
  });

  it("does not caveat when both sides were crawled comparably", () => {
    const result = compareCompetitor(
      profile({ pagesCrawled: 40, topics: ["dental implants"] }),
      profile({ pagesCrawled: 60, topics: ["invisalign"] }),
    );

    // Null, not an empty string: "no caveat" and "a caveat that happens to be
    // blank" are different answers and the UI branches on this.
    expect(result.caveat).toBeNull();
  });

  it("never implies search volume for a topic gap", () => {
    // "They wrote about it" is not "people search for it". Conflating the two is
    // how a comparison becomes a sales claim.
    const result = compareCompetitor(you, them);
    const gap = result.comparisons.find((c) => c.kind === "TOPIC_GAP");
    expect(gap?.detail).toMatch(/no search volume is implied/i);
  });

  it("says outright that it cannot see who ranks", async () => {
    const source = await import("fs").then((fs) =>
      fs.readFileSync(
        new URL("../competitors.ts", import.meta.url).pathname,
        "utf8",
      ),
    );
    expect(source).toMatch(/cannot say who ranks/i);
  });
});

describe("edge cases", () => {
  it("handles both sides empty without throwing", () => {
    const result = compareCompetitor(profile({ topics: [] }), profile({ topics: [] }));
    expect(result.comparisons).toHaveLength(0);
  });

  it("does not report our own site as a competitor gap", () => {
    const result = compareCompetitor(you, profile({ label: "yoursite.com", topics: you.topics }));
    expect(result.topicsTheyCover).toHaveLength(0);
  });

  it("surfaces the competitor's label", () => {
    expect(compareCompetitor(you, them).competitor).toBe("competitor.com");
  });
});

describe("labelFor", () => {
  it("turns a rule code into something readable", () => {
    // Title case, because this string goes in a client-facing report.
    expect(labelFor("meta.title.missing")).toBe("Meta Title Missing");
  });

  it("survives a code with no dots", () => {
    expect(labelFor("brokenlink")).toBe("Brokenlink");
  });
});

describe("dedupeTopics", () => {
  it("collapses the same subject with different punctuation", async () => {
    // Both of these came out of a real comparison as separate subjects.
    const { dedupeTopics } = await import("../competitors");
    const result = dedupeTopics([
      "leados — most crms store data. leados learns from it.",
      "most crms store data.",
    ]);
    expect(result).toHaveLength(1);
  });

  it("keeps genuinely different subjects", async () => {
    const { dedupeTopics } = await import("../competitors");
    const result = dedupeTopics(["dental implants", "invisalign", "teeth whitening"]);
    expect(result).toHaveLength(3);
  });

  it("keeps the fuller phrasing when collapsing", async () => {
    const { dedupeTopics } = await import("../competitors");
    const result = dedupeTopics(["dental implant", "dental implants cost and price guide"]);
    expect(result[0]).toBe("dental implants cost and price guide");
  });

  it("drops one-word and tiny fragments", async () => {
    const { dedupeTopics } = await import("../competitors");
    // Short single words are navigation furniture; a long one can be a real subject.
    expect(dedupeTopics(["blog", "home", "a", "invisalign"])).toEqual(["invisalign"]);
  });
});
