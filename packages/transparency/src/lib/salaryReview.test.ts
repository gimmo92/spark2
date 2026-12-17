import { describe, expect, it } from "vitest";
import { bandsFromStructure } from "./salaryReviewData";
import {
  bandFor,
  budgetFlows,
  raiseByTier,
  DEFAULT_MATRIX,
  DEFAULT_RULES,
  amount,
  bandPosition,
  budgetCheck,
  cascade,
  compaRatio,
  deriveBand,
  guide,
  isNewHire,
  perfRow,
  perfRanges,
  pool,
  proposalIssues,
  suggested,
  type Person,
} from "./salaryReview";

const p = (id: string, ral: number, managerId?: string): Person => ({ id, name: id, email: `${id}@x.it`, ral, role: "R", perf: null, managerId });

describe("pool", () => {
  it("percent of the payroll, rounded to the euro", () => {
    const people = [p("a", 130_005), p("b", 130_006)];
    expect(pool({ poolMode: "percent", poolPct: 3, poolAmount: 0, people })).toBe(7800); // 260.011 × 3%
  });
  it("absolute amount", () => {
    expect(pool({ poolMode: "absolute", poolPct: 0, poolAmount: 12_345, people: [p("a", 1)] })).toBe(12_345);
  });
});

describe("cascade", () => {
  // CEO → two directors → one manager under director 1: three levels of management
  const people = [
    p("dir1", 80_000, "ceo"),
    p("dir2", 70_000, "ceo"),
    p("mgr1", 50_000, "dir1"),
    p("e1", 30_000, "mgr1"),
    p("e2", 30_000, "mgr1"),
    p("e3", 40_000, "dir1"),
    p("e4", 35_000, "dir2"),
    p("e5", 35_000, "dir2"),
  ];
  const base = { poolMode: "percent" as const, poolPct: 3, poolAmount: 0, people };

  it("hierarchical: every level gets 3% of its subtree, direct quota on its direct reports", () => {
    const a = cascade({ ...base, cascade: "hierarchical" });
    expect(a.ceo).toEqual({ budget: 11_100, direct: 4_500, auto: true }); // 370k × 3%, directs 150k
    expect(a.dir1).toEqual({ budget: 4_500, direct: 2_700, auto: true }); // 150k; directs mgr1 + e3 = 90k
    expect(a.mgr1).toEqual({ budget: 1_800, direct: 1_800, auto: true }); // 60k
    expect(a.dir2).toEqual({ budget: 2_100, direct: 2_100, auto: true }); // 70k
    // what reaches the sheets is the whole pool
    expect(Object.values(a).reduce((s, x) => s + x.direct, 0)).toBe(11_100); // 4500 + 2700 + 1800 + 2100
  });

  it("hierarchical: a budget set by hand flows down in proportion", () => {
    const a = cascade({ ...base, cascade: "hierarchical" }, { dir1: { budget: 6_000, direct: 3_000, auto: false } });
    expect(a.dir1).toEqual({ budget: 6_000, direct: 3_000, auto: false });
    expect(a.mgr1.budget).toBe(3_000); // the rest of dir1's budget
  });

  it("flat: each manager gets 3% of their direct reports", () => {
    const a = cascade({ ...base, cascade: "flat" });
    expect(a.mgr1).toEqual({ budget: 1_800, direct: 1_800, auto: true });
    expect(a.dir1).toEqual({ budget: 2_700, direct: 2_700, auto: true });
    expect(a.ceo.direct).toBe(4_500);
  });
});

describe("band position and compa-ratio", () => {
  const band = { min: 30_000, mid: 40_000, max: 50_000 };
  it("positions", () => {
    expect(bandPosition(29_999, band)).toBe(0);
    expect(bandPosition(35_000, band)).toBe(1);
    expect(bandPosition(40_000, band)).toBe(1);
    expect(bandPosition(45_000, band)).toBe(2);
    expect(bandPosition(50_001, band)).toBe(3);
    expect(bandPosition(40_000, { min: 0, mid: 0, max: 0 })).toBeNull();
  });
  it("compa-ratio", () => {
    expect(compaRatio(44_000, band)).toBe(110);
    expect(compaRatio(44_000, { mid: 0 })).toBeNull();
  });
});

describe("merit matrix and guide", () => {
  it("suggested from performance and band position", () => {
    expect(perfRow(95)).toBe(0);
    expect(perfRow(4)).toBe(1); // 1-5 scale → 80
    expect(perfRow(null)).toBe(4);
    expect(suggested(DEFAULT_MATRIX, 92, 0, false)).toBe(6);
    expect(suggested(DEFAULT_MATRIX, 70, 2, false)).toBe(1.5);
    expect(suggested(DEFAULT_MATRIX, null, 3, false)).toBe(0);
    expect(suggested(DEFAULT_MATRIX, 92, 0, true)).toBe(0); // new hire
  });
  it("guide is suggested ± threshold, never below 0", () => {
    expect(guide(1.5, 1)).toEqual({ lo: 0.5, hi: 2.5 });
    expect(guide(0.5, 1)).toEqual({ lo: 0, hi: 1.5 });
  });
  it("out of guide needs a reason, over the cap is flagged", () => {
    const row = { suggested: 1.5, newHire: false };
    expect(proposalIssues(row, { pct: 2, reason: "" }, DEFAULT_RULES)).toEqual({ outOfGuide: false, needsReason: false, overCap: false });
    expect(proposalIssues(row, { pct: 4, reason: "" }, DEFAULT_RULES)).toEqual({ outOfGuide: true, needsReason: true, overCap: false });
    expect(proposalIssues(row, { pct: 4, reason: "promozione" }, DEFAULT_RULES).needsReason).toBe(false);
    expect(proposalIssues(row, { pct: 12, reason: "x" }, DEFAULT_RULES).overCap).toBe(true);
    expect(proposalIssues({ suggested: 0, newHire: true }, { pct: 0.5, reason: "" }, DEFAULT_RULES).needsReason).toBe(true);
  });
  it("new hires", () => {
    const at = new Date("2026-12-01");
    expect(isNewHire("2026-08-01", 6, at)).toBe(true);
    expect(isNewHire("2026-04-01", 6, at)).toBe(false);
  });
});

describe("budget rules", () => {
  it("alert keeps the proposal, block blocks", () => {
    expect(budgetCheck(1_000, 1_200, { overBudget: "alert" })).toEqual({ over: true, residual: -200, blocking: false });
    expect(budgetCheck(1_000, 1_200, { overBudget: "block" })).toEqual({ over: true, residual: -200, blocking: true });
    expect(budgetCheck(1_000, 900, { overBudget: "block" })).toEqual({ over: false, residual: 100, blocking: false });
  });
  it("amount is RAL × %", () => {
    expect(amount(42_000, 2.5)).toBe(1050);
  });
});

describe("bands from the distribution", () => {
  it("P10 / median / P90", () => {
    expect(deriveBand([30, 40, 50, 60, 70, 80, 90, 100, 110, 120].map((x) => x * 1000))).toEqual({ min: 39_000, mid: 75_000, max: 111_000 });
  });
  it("fewer than 3 people: median ± 15%", () => {
    expect(deriveBand([40_000, 60_000])).toEqual({ min: 42_500, mid: 50_000, max: 57_500 });
  });
});

describe("budget flows and pay for performance", () => {
  const rows = [
    { id: "a", name: "A", email: "", ral: 40000, role: "x", perf: 95, band: "b", position: 1 as const, compa: 90, newHire: false, suggested: 6 },
    { id: "b", name: "B", email: "", ral: 30000, role: "x", perf: null, band: "b", position: 1 as const, compa: 90, newHire: false, suggested: 2 },
  ];
  const sheet = { managerId: "m1", budget: 3000, rows, proposals: { a: { pct: 5, oneOff: 500, reason: "", status: "draft" as const }, b: { pct: null, oneOff: null, reason: "", status: "draft" as const } } };
  const cyc = { poolMode: "absolute" as const, poolPct: 0, poolAmount: 4000, people: [] };

  it("splits the pool into managers, performance rows, one-off and residual", () => {
    const { nodes, links } = budgetFlows(cyc, [sheet], () => "Mario");
    const v = (s: string, t: string) => links.find((l) => l.source === s && l.target === t)?.value;
    expect(v("pool", "m:m1")).toBe(3000);
    expect(v("pool", "unallocated")).toBe(1000);
    expect(v("m:m1", "t:0")).toBe(2000);
    expect(v("m:m1", "oneoff")).toBe(500);
    expect(v("m:m1", "residual")).toBe(500);
    expect(nodes.some((n) => n.id === "t:4")).toBe(false);
    const guide = budgetFlows(cyc, [sheet], () => "Mario", "guide");
    expect(guide.links.find((l) => l.target === "t:4")?.value).toBe(600);
  });

  it("groups the smaller managers", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ ...sheet, managerId: `m${i}`, budget: 1000 + i }));
    const { nodes } = budgetFlows({ ...cyc, poolAmount: 0 }, many, (id) => id, "proposals", 4);
    const managers = nodes.filter((n) => n.kind === "manager");
    expect(managers).toHaveLength(4);
    expect(managers.at(-1)?.count).toBe(7);
  });

  it("averages proposals and suggestions per performance row", () => {
    const t = raiseByTier([sheet]);
    expect(t[0]).toMatchObject({ people: 1, proposed: 5, suggested: 6 });
    expect(t[4]).toMatchObject({ people: 1, withProposal: 0, proposed: null, suggested: 2 });
  });
});

describe("performance bands", () => {
  it("uses the cycle's bounds", () => {
    expect(perfRow(80)).toBe(1);
    expect(perfRow(80, [80, 70, 50])).toBe(0);
    expect(perfRow(55, [80, 70, 50])).toBe(2);
    expect(perfRow(80, [50, 70, 80])).toBe(1); // not descending: defaults
    expect(perfRanges([80, 70, 50])).toEqual([[80, 100], [70, 79], [50, 69], [0, 49], null]);
  });
});

describe("bands linked to Salary bands", () => {
  it("puts each person of the cycle in the band of the structure that covers them", () => {
    const people = [
      { id: "u1", name: "Anna Verdi", email: "", ral: 30000, role: "Impiegato", perf: 80 },
      { id: "u2", name: "Luca Neri", email: "", ral: 42000, role: "Impiegato", perf: 80 },
    ];
    const bands = bandsFromStructure(
      [
        { key: "ccnl:x|3", label: "Livello 3", sub: "Metalmeccanico", min: 25000, mid: 29000, max: 33000, people: [{ firstName: "Anna", lastName: "Verdi" }] },
        { key: "ccnl:x|5", label: "Livello 5", min: 36000, mid: 41000, max: 46000, people: [{ name: "Neri Luca" }] },
        { key: "ccnl:x|7", label: "Livello 7", min: 50000, mid: 55000, max: 60000, people: [{ name: "Qualcun Altro" }] },
      ],
      people,
    );
    expect(bands.map((b) => b.name)).toEqual(["Banda generica", "Livello 3", "Livello 5"]);
    expect(bandFor(bands, "Impiegato", "u1")?.name).toBe("Livello 3");
    expect(bandFor(bands, "Impiegato", "u2")?.mid).toBe(41000);
    expect(bandFor(bands, "Impiegato", "u3")?.name).toBe("Banda generica");
  });
});
