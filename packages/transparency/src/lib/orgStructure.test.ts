import { describe, expect, it } from "vitest";
import type { User } from "@spark/core";
import { orgStructure, roleGroups, roleKey } from "./orgStructure";

const u = (id: string, role: string, managerId?: string, team = ""): User => ({
  id,
  firstName: id,
  lastName: id,
  email: `${id}@example.com`,
  level: "UTENTE",
  managerId,
  team,
  company: "X",
  role,
  status: "attivo",
  createdAt: "2026-01-01",
});

describe("assetto organizzativo", () => {
  it("groups job titles written differently", () => {
    expect(roleKey("Addetto Vendite")).toBe(roleKey("addetta vendite"));
    expect(roleKey("Senior Buyer")).toBe(roleKey("Buyer"));
    expect(roleGroups([u("a", "Buyer"), u("b", "Senior Buyer"), u("c", "Buyer"), u("d", "Analista")]).find((g) => g.titles.length > 1)?.titles).toEqual(["Buyer", "Senior Buyer"]);
  });

  it("computes levels, span, functions and coverage", () => {
    const reports = Array.from({ length: 11 }, (_, i) => u(`s${i}`, "Venditore", "m1"));
    const people = [u("ceo", "Amministratore Delegato"), u("m1", "Direttore commerciale", "ceo", "Commerciale"), u("m2", "CFO", "ceo", "Finanza"), u("f1", "Contabile", "m2"), ...reports];
    const s = orgStructure(people, {
      weighted: (r) => r === "Venditore",
      described: (r) => r === "Venditore" || r === "CFO",
      bandOf: (r) => (r === "Venditore" ? 2 : 6),
      bandCount: 10,
    });
    expect(s.employees).toBe(15);
    expect(s.levels).toBe(3);
    expect(s.top?.id).toBe("ceo");
    expect(s.functions.map((f) => [f.name, f.people, f.span])).toEqual([
      ["Commerciale", 12, 11],
      ["Finanza", 2, 1],
    ]);
    expect(s.wide.map((w) => w.user.id)).toEqual(["m1"]);
    expect(s.rolesNotWeighted).toHaveLength(4);
    expect(Math.round(s.jdCoverage)).toBe(80);
    expect(s.bands[2]).toBe(11);
    expect(s.bands[6]).toBe(4);
  });
});
