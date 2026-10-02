import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isVolumeConfigured,
  readDataForSeoResponse,
  setVolumeProvider,
  fetchVolumes,
  type VolumeMeasurement,
  type VolumeProvider,
  type VolumeRequest,
  type VolumeProviderResult,
} from "../keyword-volume";

afterEach(() => {
  setVolumeProvider(null);
  vi.restoreAllMocks();
});

describe("no provider configured", () => {
  it("reports unconfigured and returns nothing rather than guessing", async () => {
    setVolumeProvider(null);
    expect(isVolumeConfigured()).toBe(false);

    const result = await fetchVolumes({ phrases: ["dental implants"], market: "en-GB" });

    expect(result.ok).toBe(false);
    expect(result.measurements).toHaveLength(0);
    expect(result.reason).toMatch(/no keyword-volume provider/i);
  });
});

describe("DataForSEO response parsing", () => {
  const shape = (items: unknown[]) => [
    { tasks: [{ result: items, status_code: 20000 }] },
  ];

  it("reads volume, competition and cpc", () => {
    const parsed = readDataForSeoResponse(
      shape([{ keyword: "dental implants", search_volume: 5400, competition: 0.62, cpc: 1.85 }]),
      ["dental implants"],
    );

    expect(parsed[0]).toEqual({
      phrase: "dental implants",
      volume: 5400,
      competition: 62,
      cpc: 1.85,
    });
  });

  it("treats -1 as no data rather than a negative figure", () => {
    // DataForSEO's sentinel for absent. Read as a number it would show a keyword
    // with minus 1 searches a month.
    const parsed = readDataForSeoResponse(
      shape([{ keyword: "obscure phrase", search_volume: -1, cpc: -1 }]),
      ["obscure phrase"],
    );

    expect(parsed[0]!.volume).toBeNull();
    expect(parsed[0]!.cpc).toBeNull();
  });

  it("maps a named competition to a 0-100 index", () => {
    const parsed = readDataForSeoResponse(
      shape([{ keyword: "a", search_volume: 10, competition: "HIGH" }]),
      ["a"],
    );
    expect(parsed[0]!.competition).toBe(75);
  });

  it("returns null for a competition label it does not know", () => {
    const parsed = readDataForSeoResponse(
      shape([{ keyword: "a", search_volume: 10, competition: "SPICY" }]),
      ["a"],
    );
    expect(parsed[0]!.competition).toBeNull();
  });

  it("gives every requested phrase an answer, including the ones it omitted", () => {
    // Without this, the caller cannot tell "provider had no data" from "provider
    // never looked", and would re-request the same phrase forever.
    const parsed = readDataForSeoResponse(shape([]), ["a", "b", "c"]);

    expect(parsed).toHaveLength(3);
    expect(parsed.every((m) => m.volume === null)).toBe(true);
  });

  it("survives a response shape it has never seen", () => {
    // An undocumented third-party payload. It must produce nulls, not a crash.
    for (const junk of [null, "nope", 42, [], {}, { tasks: "wrong" }]) {
      expect(() => readDataForSeoResponse(junk, ["a"])).not.toThrow();
    }
    expect(readDataForSeoResponse({ tasks: "wrong" }, ["a"])[0]!.volume).toBeNull();
  });

  it("skips an item with no keyword rather than reporting an empty phrase", () => {
    const parsed = readDataForSeoResponse(shape([{ search_volume: 100 }]), ["a"]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.phrase).toBe("a");
  });
});

describe("provider contract", () => {
  it("surfaces a failure reason instead of an empty list", async () => {
    // An empty list is indistinguishable from "no data", and the caller would
    // cache that emptiness as though it were a measurement.
    const failing: VolumeProvider = {
      name: "failing",
      maxBatchSize: 100,
      fetch: async () => ({ ok: false, measurements: [], reason: "quota exceeded" }),
    };
    setVolumeProvider(failing);

    const result = await fetchVolumes({ phrases: ["a"], market: "en-GB" });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("quota exceeded");
  });

  it("turns a thrown provider into a result rather than an exception", async () => {
    const throwing: VolumeProvider = {
      name: "throwing",
      maxBatchSize: 100,
      fetch: async () => {
        throw new Error("socket hang up");
      },
    };
    setVolumeProvider(throwing);

    const result = await fetchVolumes({ phrases: ["a"], market: "en-GB" });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("socket hang up");
  });

  it("returns an empty list for no phrases without calling the provider", async () => {
    const spy = vi.fn(
      async (): Promise<VolumeProviderResult> => ({ ok: true, measurements: [] }),
    );
    setVolumeProvider({ name: "spy", maxBatchSize: 100, fetch: spy });

    const result = await fetchVolumes({ phrases: [], market: "en-GB" });

    expect(spy).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
  });
});

describe("batching is the unit economics", () => {
  it("caps a batch at the provider's stated maximum", async () => {
    // $0.06 buys 1,000 phrases. A caller sending 1,000 one-at-a-time spends 1,000x
    // that for identical data, so the ceiling has to be honoured rather than
    // trusted to the caller.
    const seen: VolumeRequest[] = [];
    const provider: VolumeProvider = {
      name: "batchy",
      maxBatchSize: 2,
      fetch: async (req) => {
        seen.push(req);
        return {
          ok: true,
          measurements: req.phrases.map((phrase) => ({
            phrase,
            volume: 1,
            competition: null,
            cpc: null,
          })),
        };
      },
    };
    setVolumeProvider(provider);

    await fetchVolumes({ phrases: ["a", "b", "c", "d", "e"], market: "en-GB" });

    expect(seen.length).toBe(3);
    expect(seen.every((r) => r.phrases.length <= 2)).toBe(true);
  });

  it("stops at the first failed batch", async () => {
    const seen: VolumeRequest[] = [];
    const provider: VolumeProvider = {
      name: "flaky",
      maxBatchSize: 1,
      fetch: async (req) => {
        seen.push(req);
        if (seen.length === 2) return { ok: false, measurements: [], reason: "HTTP 429" };
        return {
          ok: true,
          measurements: req.phrases.map((phrase) => ({
            phrase,
            volume: 1,
            competition: null,
            cpc: null,
          })),
        };
      },
    };
    setVolumeProvider(provider);

    const result = await fetchVolumes({ phrases: ["a", "b", "c"], market: "en-GB" });

    expect(result.ok).toBe(false);
    expect(seen).toHaveLength(2);
    // Whatever arrived before the failure is kept, not thrown away and re-bought.
    expect(result.measurements).toHaveLength(1);
  });

  it("returns typed measurements for every phrase it handled", async () => {
    const provider: VolumeProvider = {
      name: "typed",
      maxBatchSize: 10,
      fetch: async (req): Promise<VolumeProviderResult> => ({
        ok: true,
        measurements: req.phrases.map(
          (phrase): VolumeMeasurement => ({ phrase, volume: 5, competition: 10, cpc: null }),
        ),
      }),
    };
    setVolumeProvider(provider);

    const result = await fetchVolumes({ phrases: ["x", "y"], market: "en-GB" });
    expect(result.measurements.map((m) => m.phrase)).toEqual(["x", "y"]);
  });
});
