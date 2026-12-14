import { describe, expect, it } from "vitest";
import { addMonths, monthsBetween, nextRoles, overdueActions, planProgress, samplePaths, suggestActions, type CareerAction, type CareerPath } from "./careers";
import type { Gap } from "./succession";
import type { Skill } from "./skills";

const skill = (id: string, name = id): Skill => ({ id, name, category: "", behaviours: [], transversal: false, assignments: [], updatedAt: "2026-01-01" });
const action = (p: Partial<CareerAction>): CareerAction => ({ id: Math.random().toString(36), kind: "altro", title: "x", status: "da_fare", ...p });

describe("career paths", () => {
  const paths: CareerPath[] = [
    { id: "p1", name: "Tecnico", steps: [{ role: "Tecnico" }, { role: "Tecnico senior" }, { role: "Capo reparto" }], updatedAt: "" },
    { id: "p2", name: "Qualità", steps: [{ role: "Tecnico" }, { role: "Specialista qualità" }], updatedAt: "" },
  ];
  it("lists the next role of every path holding the role", () => {
    expect(nextRoles(paths, "Tecnico").map((r) => r.role)).toEqual(["Tecnico senior", "Specialista qualità"]);
    expect(nextRoles(paths, "Capo reparto")).toEqual([]);
  });
  it("builds sample paths from managers and their reports", () => {
    const people = [
      { id: "d", role: "Direttore" },
      { id: "m", role: "Capo reparto", managerId: "d" },
      { id: "a", role: "Tecnico", managerId: "m" },
      { id: "b", role: "Tecnico", managerId: "m" },
      { id: "c", role: "Magazziniere", managerId: "m" },
    ];
    const out = samplePaths(people);
    expect(out.find((p) => p.name === "Percorso Direttore")?.steps.map((s) => s.role)).toEqual(["Capo reparto", "Direttore"]);
    expect(out.find((p) => p.name === "Percorso Capo reparto")?.steps.map((s) => s.role)).toEqual(["Tecnico", "Capo reparto", "Direttore"]);
  });
});

describe("plans", () => {
  it("measures progress and overdue actions", () => {
    const plan = { actions: [action({ status: "fatto" }), action({ due: "2026-01-10" }), action({ due: "2027-01-10" })] };
    expect(planProgress(plan)).toBe(33);
    expect(planProgress({ actions: [] })).toBeUndefined();
    expect(overdueActions(plan, "2026-06-01")).toHaveLength(1);
  });
  it("suggests a course when the catalog has one, else shadowing, biggest gap first", () => {
    const gaps: Gap[] = [
      { skill: skill("lead", "Leadership"), expected: 4, gap: 1 },
      { skill: skill("en", "Inglese"), expected: 3, gap: 2 },
      { skill: skill("ok"), expected: 3, gap: 0 },
    ];
    const out = suggestActions(gaps, [{ id: "c1", title: "Corso di leadership", skillIds: ["lead"] }]);
    expect(out.map((a) => [a.kind, a.skillId])).toEqual([
      ["affiancamento", "en"],
      ["corso", "lead"],
    ]);
    expect(suggestActions(gaps, [], [action({ skillId: "en" })]).map((a) => a.skillId)).toEqual(["lead"]);
  });
  it("counts months", () => {
    expect(monthsBetween("2026-01-15", "2026-07-14")).toBe(5);
    expect(addMonths("2026-01-15", 12)).toBe("2027-01-15");
  });
});
