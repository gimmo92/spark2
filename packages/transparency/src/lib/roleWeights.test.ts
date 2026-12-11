import { describe, expect, it } from "vitest";
import { MAX_BANDS, MIN_BANDS, bandOf, bandRange, cleanBands } from "./roleWeights";

describe("job grading bands", () => {
  it("keeps the 10-point bands by default", () => {
    expect([bandRange(0), bandRange(3), bandRange(9)]).toEqual([[1, 10], [31, 40], [91, 100]]);
    expect([bandOf(10), bandOf(36), bandOf(40), bandOf(41), bandOf(100)]).toEqual([0, 3, 3, 4, 9]);
  });
  it("puts every score in the band whose range holds it, whatever the number of bands", () => {
    for (let n = MIN_BANDS; n <= MAX_BANDS; n++) {
      for (let s = 1; s <= 100; s++) {
        const [lo, hi] = bandRange(bandOf(s, n), n);
        expect(lo <= s && s <= hi).toBe(true);
      }
      expect(bandRange(n - 1, n)[1]).toBe(100);
    }
  });
  it("cleans the saved number", () => {
    expect([cleanBands(undefined), cleanBands(1), cleanBands(7), cleanBands(99)]).toEqual([10, 2, 7, 20]);
  });
});
