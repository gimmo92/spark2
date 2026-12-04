import { describe, expect, it } from "vitest";
import { aroundMid, costToMinimum, distribution, genderGap, midpointProgression, overlap, positionOf, rangeSpread, structureStats } from "./salaryBands";

describe("salary bands", () => {
  it("builds a band around the midpoint, rounded", () => {
    expect(aroundMid(30_123, 15, 500)).toEqual({ min: 25_500, mid: 30_000, max: 34_500 });
    expect(rangeSpread({ min: 20_000, mid: 25_000, max: 30_000 })).toBe(50);
  });

  it("measures progression and overlap between adjacent bands", () => {
    const low = { min: 20_000, mid: 25_000, max: 30_000 };
    const high = { min: 25_000, mid: 30_000, max: 35_000 };
    expect(midpointProgression(low, high)).toBeCloseTo(20);
    expect(overlap(low, high)).toBe(50);
    expect(overlap(low, { min: 31_000, mid: 35_000, max: 40_000 })).toBe(0);
    expect(structureStats([high, low])).toMatchObject({ overlap: 50 });
  });

  it("places pay in the range quarters", () => {
    const b = { min: 20_000, mid: 25_000, max: 30_000 };
    expect(positionOf(19_000, b)).toBe("below");
    expect(positionOf(20_000, b)).toBe(0);
    expect(positionOf(26_000, b)).toBe(2);
    expect(positionOf(30_000, b)).toBe(3);
    expect(positionOf(31_000, b)).toBe("above");
    expect(distribution([19_000, 26_000, 31_000], b)).toMatchObject({ below: 1, 2: 1, above: 1 });
  });

  it("costs the raises to the minimum, part-time pro rata", () => {
    expect(costToMinimum([{ pay: 18_000 }, { pay: 19_000, partTimePct: 50 }, { pay: 25_000 }], 20_000)).toBe(2_500);
  });

  it("computes the gender gap only with enough people per gender", () => {
    const p = [
      { pay: 30_000, gender: "M" },
      { pay: 30_000, gender: "M" },
      { pay: 27_000, gender: "F" },
      { pay: 27_000, gender: "F" },
    ];
    expect(genderGap(p, 2)).toBeCloseTo(10);
    expect(genderGap(p, 3)).toBeNull();
  });
});
