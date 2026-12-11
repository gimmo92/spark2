import { describe, expect, it } from "vitest";
import { adsRange } from "./adsRange";

const s = { min: 32000, q1: 37000, median: 42000, q3: 49000, max: 60000 };
const ad = (n: number) => ({ title: "x", url: `https://x.it/${n}`, min: n, max: n });

describe("range from the job ads", () => {
  it("moves the range to the ads' median", () => {
    const out = adsRange(s, [ad(30000), ad(35500), ad(40000)]);
    expect(out).toEqual({ min: 27000, q1: 31300, median: 35500, q3: 41400, max: 50700 });
    expect(adsRange(out, [ad(30000), ad(35500), ad(40000)]).median).toBe(35500);
  });
  it("needs three ads", () => expect(adsRange(s, [ad(30000), ad(31000)])).toBe(s));
});
