import { describe, expect, it } from "vitest";
import { DEFAULT_SCOPE } from "./benchmark";
import { jobAdsKey, jobAdsStats, sparkRange, type JobAd } from "./jobAds";

const ad = (min: number, max: number): JobAd => ({ title: "PM", url: `https://x.it/${min}`, min, max });

describe("job ads", () => {
  it("Spark estimate: median of the ads ± 10%", () => {
    expect(sparkRange(jobAdsStats([ad(30000, 34000), ad(38000, 42000), ad(50000, 50000)])!.median)).toEqual({ low: 36000, high: 44000 });
  });
  it("median of the range midpoints, lowest and highest pay", () => {
    expect(jobAdsStats([ad(30000, 34000), ad(40000, 40000), ad(35000, 45000)])).toEqual({ n: 3, low: 30000, high: 45000, median: 40000 });
    expect(jobAdsStats([ad(30000, 30000), ad(40000, 40000)])?.median).toBe(35000);
    expect(jobAdsStats([])).toBeNull();
  });

  it("key ignores case, titles order and sector / size", () => {
    expect(jobAdsKey("Project Manager", ["b", "A"], DEFAULT_SCOPE)).toBe(jobAdsKey("project manager", ["a", "B"], { ...DEFAULT_SCOPE, size: "media" as never }));
    expect(jobAdsKey("Project Manager", [], DEFAULT_SCOPE)).not.toBe(jobAdsKey("Project Manager", [], { ...DEFAULT_SCOPE, seniority: "senior" }));
    expect(jobAdsKey("Project Manager", [], DEFAULT_SCOPE, "Energia")).not.toBe(jobAdsKey("Project Manager", [], DEFAULT_SCOPE));
  });
});

describe("salary text", () => {
  it("reads annual, monthly and English formats", async () => {
    const { parseSalary } = await import("./jobAds");
    expect(parseSalary("35.000–40.000 € all'anno")).toEqual({ min: 35000, max: 40000 });
    expect(parseSalary("RAL 30-35k")).toEqual({ min: 30000, max: 35000 });
    expect(parseSalary("2.000–2.400 € al mese")).toEqual({ min: 26000, max: 31200, monthly: true });
    expect(parseSalary("54,770.35–67,093.68 a year")).toEqual({ min: 54770, max: 67094 });
    expect(parseSalary("€ 42.000")).toEqual({ min: 42000, max: 42000 });
  });
  it("skips net, hourly and unclear pay", async () => {
    const { parseSalary } = await import("./jobAds");
    expect(parseSalary("1.600 € netti al mese")).toBeNull();
    expect(parseSalary("16.25–18.44 an hour")).toBeNull();
    expect(parseSalary("12 € all'ora")).toBeNull();
    expect(parseSalary("2.000 €")).toBeNull();
  });
});

describe("ad details", () => {
  it("keeps only what the ad states", async () => {
    const { adDetails } = await import("./jobAds");
    expect(adDetails({ settore: " Energia ", seniority: "Senior", contratto: "", esperienza: "3-5 anni" })).toEqual({ sector: "Energia", seniority: "Senior", experience: "3-5 anni" });
  });
});
