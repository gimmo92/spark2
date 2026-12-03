import { describe, expect, it } from "vitest";
import type { Skill } from "./skills";
import { appraisalLevels, coverage, matchCandidate, observedLevels, roleProfile } from "./succession";

const skill = (id: string, name: string, p: Partial<Skill> = {}): Skill => ({
  id,
  name,
  category: "Soft skill",
  behaviours: [],
  transversal: false,
  assignments: [],
  updatedAt: "2026-12-03",
  ...p,
});

const skills = [
  skill("a", "Leadership", { assignments: [{ kind: "ruolo", target: "Head of Sales", level: 4 }] }),
  skill("b", "Collaborazione", { transversal: true, transversalLevel: 3 }),
  skill("c", "Contabilità", { assignments: [{ kind: "ruolo", target: "Controller", level: 4 }] }),
];

describe("succession", () => {
  it("builds the role profile from role assignments and transversal skills", () => {
    expect(roleProfile(skills, "Head of Sales").map((p) => [p.skill.id, p.expected])).toEqual([
      ["a", 4],
      ["b", 3],
    ]);
  });

  it("matches a candidate: capped per skill, missing levels count 0", () => {
    const profile = roleProfile(skills, "Head of Sales");
    const full = matchCandidate(profile, { a: { level: 5, source: "hr" }, b: { level: 3, source: "hr" } });
    expect(full.match).toBe(100);
    expect(full.readiness).toBe("ora");
    const half = matchCandidate(profile, { a: { level: 2, source: "hr" } });
    expect(half.match).toBe(25);
    expect(half.measured).toBe(1);
    expect(half.readiness).toBe("3+");
    expect(matchCandidate(profile, {}).readiness).toBeUndefined();
  });

  it("reads levels from the latest appraisal, by skill id or name, rescaled", () => {
    const report = (title: string, startDate: string, mean: number) => ({
      appraisal: { title, startDate, scale: ["1", "2", "3", "4", "5", "6", "7"], behaviours: [{ id: "x", name: "leadership " }] },
      people: [{ id: "u1", result: { behaviours: { x: { mean } } } }],
    });
    const m = appraisalLevels([report("Old", "2025-01-01", 7), report("New", "2026-01-01", 4)], skills, 5);
    expect(m.get("u1")?.a).toEqual({ level: 3, source: "valutazione", from: "New" });
    expect(observedLevels({ id: "u1", levels: { a: 5 }, updatedAt: "" }, m.get("u1")).a.source).toBe("hr");
  });

  it("tells the coverage of a role", () => {
    expect(coverage(undefined)).toBe("scoperto");
    expect(coverage({ id: "", role: "", successors: [{ userId: "u", readiness: "1-2" }], updatedAt: "" })).toBe("parziale");
    expect(coverage({ id: "", role: "", successors: [{ userId: "u", readiness: "ora" }], updatedAt: "" })).toBe("coperto");
  });
});
