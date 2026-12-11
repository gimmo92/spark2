import { describe, expect, it } from "vitest";
import { checkIn, currentCycle, cycleRange, descendants, expectedProgress, healthOf, isStale, krProgress, newKr, newOkr, okrErrors, okrProgress, okrTree, parseNum, type KeyResult } from "./okr";

const kr = (p: Partial<KeyResult>): KeyResult => ({ ...newKr(), title: "x", ...p });

describe("okr", () => {
  it("knows the cycles", () => {
    expect(currentCycle("2026-12-11")).toBe("2026-Q4");
    expect(cycleRange("2026-Q2")).toEqual({ start: "2026-04-01", end: "2026-06-30" });
    expect(cycleRange("2026")).toEqual({ start: "2026-01-01", end: "2026-12-31" });
    expect(expectedProgress("2026-Q4", "2026-12-31")).toBe(100);
    expect(expectedProgress("2027", "2026-12-31")).toBe(0);
  });
  it("measures key results both ways, clamped", () => {
    expect(krProgress(kr({ start: 80, target: 100, current: 90 }))).toBe(50);
    expect(krProgress(kr({ start: 12, target: 4, current: 8 }))).toBe(50);
    expect(krProgress(kr({ start: 0, target: 10, current: 15 }))).toBe(100);
    expect(krProgress(kr({ start: 0, target: 10, current: -5 }))).toBe(0);
  });
  it("weights the key results", () => {
    expect(okrProgress({ keyResults: [kr({ target: 10, current: 10, weight: 3 }), kr({ target: 10, current: 0, weight: 1 })] })).toBe(75);
    expect(okrProgress({ keyResults: [kr({ target: 10, current: 10, weight: 0 }), kr({ target: 10, current: 0, weight: 0 })] })).toBe(50);
  });
  it("compares progress with the time gone", () => {
    const o = (current: number) => ({ cycle: "2026-Q4", keyResults: [kr({ target: 100, current })] });
    expect(healthOf(o(100), "2026-12-31")).toBe("completato");
    expect(healthOf(o(92), "2026-12-31")).toBe("in_linea");
    expect(healthOf(o(75), "2026-12-31")).toBe("a_rischio");
    expect(healthOf(o(40), "2026-12-31")).toBe("in_ritardo");
  });
  it("asks for an update after two weeks, only in a running cycle", () => {
    const o = newOkr({ cycle: "2026-Q4", createdAt: "2026-10-01" });
    expect(isStale(o, "2026-10-10")).toBe(false);
    expect(isStale(o, "2026-11-10")).toBe(true);
    expect(isStale({ ...o, closed: true }, "2026-11-10")).toBe(false);
    expect(isStale(o, "2027-01-10")).toBe(false);
    expect(isStale(checkIn(o, {}, { confidence: "alta", at: "2026-11-05" }), "2026-11-10")).toBe(false);
  });
  it("records a check-in", () => {
    const k = kr({ target: 10 });
    const o = checkIn(newOkr({ keyResults: [k] }), { [k.id]: 4 }, { confidence: "media", note: " ok " });
    expect(o.keyResults[0]!.current).toBe(4);
    expect(o.checkIns[0]).toMatchObject({ progress: 40, note: "ok" });
  });
  it("builds the alignment tree without loops", () => {
    const a = newOkr({ id: "a", level: "azienda" });
    const b = newOkr({ id: "b", parentId: "a" });
    const c = newOkr({ id: "c", parentId: "b" });
    const d = newOkr({ id: "d", parentId: "gone" });
    expect([...descendants([a, b, c, d], "a")]).toEqual(["a", "b", "c"]);
    const t = okrTree([a, b, c, d]);
    expect(t.map((n) => n.okr.id)).toEqual(["a", "d"]);
    expect(t[0]!.children[0]!.children[0]!.okr.id).toBe("c");
  });
  it("reads numbers as typed", () => {
    expect(["3,5", "3.5", "1.200", "1.200,50", "-2", "", "-", "x"].map(parseNum)).toEqual([3.5, 3.5, 1200, 1200.5, -2, null, null, null]);
  });
  it("validates", () => {
    expect(okrErrors(newOkr())).toContain("Scrivi l'obiettivo");
    expect(okrErrors(newOkr({ title: "t", ownerId: "u", keyResults: [kr({})] }))).toEqual([]);
    expect(okrErrors(newOkr({ title: "t", ownerId: "u", keyResults: [kr({ start: 5, target: 5 })] }))).toHaveLength(1);
  });
});
