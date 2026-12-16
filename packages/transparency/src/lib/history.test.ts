import { describe, expect, it } from "vitest";
import { demoAnalysis } from "./demoData";
import { delta, payHistory } from "./history";
import { SALARY_METRICS } from "./models/constants";

const opts = { metric: SALARY_METRICS.base, rga: null, company: "", noSuperminimi: false };

describe("pay history", () => {
  const snap = demoAnalysis().toSnapshot();
  const docs = [
    { id: "b", name: "Dicembre", createdAt: "2026-12-01T00:00:00Z", snapshot: snap },
    { id: "a", name: "Giugno", createdAt: "2026-06-01T00:00:00Z", snapshot: snap },
  ];

  it("gives one point per analysis, oldest first, with the dashboard figures", () => {
    const h = payHistory(docs, opts);
    expect(h.map((p) => p.id)).toEqual(["a", "b"]);
    const p = h[0]!;
    expect(p.people).toBe(p.men + p.women);
    expect(p.gapMean).not.toBeNull();
    expect(p.avgMen! > p.avgWomen!).toBe(true);
    expect(p.womenPct!).toBeGreaterThan(0);
    expect(p.topQuartileWomenPct!).toBeGreaterThanOrEqual(0);
  });

  it("filters by company and skips unreadable snapshots", () => {
    const h = payHistory([...docs, { id: "x", name: "Vecchio", createdAt: "2025-01-01T00:00:00Z", snapshot: null as never }], { ...opts, company: "Società inesistente" });
    expect(h).toHaveLength(2);
    expect(h[0]!.people).toBe(0);
  });

  it("computes changes", () => {
    expect(delta(5, 3)).toBe(-2);
    expect(delta(null, 3)).toBeNull();
  });
});
