import { describe, expect, it } from "vitest";
import { DEFAULT_SCOPE } from "./benchmark";
import { jobAdsKey, jobAdsStats, type JobAd } from "./jobAds";

const ad = (min: number, max: number): JobAd => ({ title: "PM", url: `https://x.it/${min}`, min, max });

describe("job ads", () => {
  it("median of the range midpoints, lowest and highest pay", () => {
    expect(jobAdsStats([ad(30000, 34000), ad(40000, 40000), ad(35000, 45000)])).toEqual({ n: 3, low: 30000, high: 45000, median: 40000 });
    expect(jobAdsStats([ad(30000, 30000), ad(40000, 40000)])?.median).toBe(35000);
    expect(jobAdsStats([])).toBeNull();
  });

  it("key ignores case, titles order and sector / size", () => {
    expect(jobAdsKey("Project Manager", ["b", "A"], DEFAULT_SCOPE)).toBe(jobAdsKey("project manager", ["a", "B"], { ...DEFAULT_SCOPE, size: "media" as never }));
    expect(jobAdsKey("Project Manager", [], DEFAULT_SCOPE)).not.toBe(jobAdsKey("Project Manager", [], { ...DEFAULT_SCOPE, seniority: "senior" }));
  });
});
