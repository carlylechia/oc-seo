import { describe, expect, it } from "vitest";
import {
  MAX_BRIEFS,
  MIN_BRIEF_IMPRESSIONS,
  buildContentBriefs,
  type BriefInput,
} from "../briefs";

const base: BriefInput = {
  measured: [],
  competitorGaps: [],
  unclaimedTopics: [],
};

describe("under-performing pages — the strongest signal", () => {
  const result = buildContentBriefs({
    ...base,
    measured: [
      {
        phrase: "dental implants cost",
        page: "https://example.com/implants",
        position: 3,
        impressions: 1200,
        clicks: 0,
        expectedCtr: 0.1,
      },
    ],
  });

  const brief = result.briefs[0]!;

  it("proposes a brief", () => {
    expect(brief.reason).toBe("UNDER_PERFORMING");
    expect(brief.targetPhrase).toBe("dental implants cost");
  });

  it("points at the existing page rather than proposing a new one", () => {
    // The page already ranks. Writing a second one would split the signal and
    // solve nothing.
    expect(brief.existingPageUrl).toBe("https://example.com/implants");
    expect(brief.angle).toMatch(/existing page/i);
  });

  it("shows the arithmetic in the basis", () => {
    expect(brief.basis).toContain("1,200 impressions");
    expect(brief.basis).toMatch(/average position 3.0/);
    expect(brief.basis).toContain("120");
  });

  it("demands something original rather than a restatement", () => {
    expect(brief.mustCover.join(" ")).toMatch(/your own|cannot get/i);
  });

  it("says it cannot diagnose why the clicks are missing", () => {
    // We can measure the gap. We cannot see into the page.
    expect(brief.limits.join(" ")).toMatch(/cannot tell you why/i);
  });

  it("outranks a competitor gap", () => {
    const withBoth = buildContentBriefs({
      ...base,
      measured: [
        {
          phrase: "dental implants cost",
          page: "https://example.com/implants",
          position: 3,
          impressions: 1200,
          clicks: 0,
          expectedCtr: 0.1,
        },
      ],
      competitorGaps: [{ phrase: "invisalign cost", competitor: "them.com" }],
    });

    expect(withBoth.briefs[0]!.reason).toBe("UNDER_PERFORMING");
  });
});

describe("it refuses without evidence", () => {
  it("produces nothing and explains why with no Search Console data", () => {
    const result = buildContentBriefs(base);
    expect(result.briefs).toHaveLength(0);
    expect(result.note).toMatch(/Search Console data/i);
  });

  it("ignores a query earning clicks already", () => {
    const result = buildContentBriefs({
      ...base,
      measured: [
        {
          phrase: "healthy query",
          page: "https://example.com/a",
          position: 2,
          impressions: 2000,
          clicks: 400,
          expectedCtr: 0.15,
        },
      ],
    });

    expect(result.briefs).toHaveLength(0);
    expect(result.note).toMatch(/nothing met the bar/i);
  });

  it("ignores impressions below the floor", () => {
    const result = buildContentBriefs({
      ...base,
      measured: [
        {
          phrase: "tiny",
          page: "https://example.com/a",
          position: 4,
          impressions: MIN_BRIEF_IMPRESSIONS - 1,
          clicks: 0,
          expectedCtr: 0.07,
        },
      ],
    });

    expect(result.briefs).toHaveLength(0);
  });
});

describe("competitor gaps are labelled as the weak signal they are", () => {
  const result = buildContentBriefs({
    ...base,
    competitorGaps: [{ phrase: "invisalign cost", competitor: "them.com" }],
  });

  const brief = result.briefs[0]!;

  it("proposes a new page, since we have none", () => {
    expect(brief.existingPageUrl).toBeNull();
  });

  it("names the competitor in the basis", () => {
    expect(brief.basis).toContain("them.com");
  });

  it("says outright that it does not know the demand", () => {
    expect(brief.limits.join(" ")).toMatch(/how many people search/i);
  });

  it("says competitor coverage is weak evidence", () => {
    expect(brief.limits.join(" ")).toMatch(/weak evidence/i);
  });
});

describe("unclaimed topics rank last", () => {
  const result = buildContentBriefs({
    ...base,
    unclaimedTopics: [{ phrase: "some subject matter", page: "https://example.com/x" }],
  });

  it("is scored below everything else", () => {
    expect(result.briefs[0]!.priority).toBeLessThan(30);
  });

  it("suggests checking whether a page already exists first", () => {
    // Cheaper than writing, and more often the actual answer.
    expect(result.briefs[0]!.mustCover.join(" ")).toMatch(/already exists/i);
  });

  it("links the page that mentioned it", () => {
    expect(result.briefs[0]!.internalLinks).toContain("https://example.com/x");
  });
});

describe("no phrase gets two briefs", () => {
  it("dedupes across all three sources", () => {
    const result = buildContentBriefs({
      ...base,
      measured: [
        {
          phrase: "shared phrase",
          page: "https://example.com/a",
          position: 2,
          impressions: 900,
          clicks: 0,
          expectedCtr: 0.15,
        },
      ],
      competitorGaps: [{ phrase: "shared phrase", competitor: "them.com" }],
      unclaimedTopics: [{ phrase: "shared phrase", page: "https://example.com/a" }],
    });

    expect(result.briefs).toHaveLength(1);
    expect(result.briefs[0]!.reason).toBe("UNDER_PERFORMING");
  });
});

describe("the list stays readable", () => {
  it("caps the number of briefs", () => {
    const result = buildContentBriefs({
      ...base,
      unclaimedTopics: Array.from({ length: 40 }, (_, i) => ({
        phrase: `subject number ${i}`,
        page: `https://example.com/${i}`,
      })),
    });

    expect(result.briefs.length).toBeLessThanOrEqual(MAX_BRIEFS);
  });

  it("returns them in descending priority", () => {
    const result = buildContentBriefs({
      ...base,
      measured: [
        {
          phrase: "small gap",
          page: "https://example.com/a",
          position: 8,
          impressions: 60,
          clicks: 0,
          expectedCtr: 0.04,
        },
        {
          phrase: "large gap",
          page: "https://example.com/b",
          position: 2,
          impressions: 5000,
          clicks: 0,
          expectedCtr: 0.15,
        },
      ],
    });

    const priorities = result.briefs.map((b) => b.priority);
    expect([...priorities].sort((a, b) => b - a)).toEqual(priorities);
  });
});
