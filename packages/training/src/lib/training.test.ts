import { describe, expect, it } from "vitest";
import { addMonths, certStatus, certificatesFor, compliance, complianceRate, planSuggestions, planTotals, type Certificate, type Course, type Session, type TrainingPlan } from "./training";

const course = (p: Partial<Course>): Course => ({ id: "c1", title: "Primo soccorso", category: "Sicurezza", mode: "aula", hours: 12, mandatory: true, requiredFor: [{ kind: "tutti" }], updatedAt: "2026-01-01", ...p });
const cert = (p: Partial<Certificate>): Certificate => ({ id: "x", userId: "u1", courseId: "c1", title: "t", issuedAt: "2024-01-10", source: "esterno", updatedAt: "2024-01-10", ...p });

describe("training", () => {
  it("adds months clamping the day", () => {
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2023-05-15", 36)).toBe("2026-05-15");
  });

  it("classifies certificates by expiry", () => {
    expect(certStatus({ expiresAt: undefined }, "2026-12-04")).toBe("valido");
    expect(certStatus({ expiresAt: "2026-12-01" }, "2026-12-04")).toBe("scaduto");
    expect(certStatus({ expiresAt: "2027-01-15" }, "2026-12-04")).toBe("in scadenza");
    expect(certStatus({ expiresAt: "2027-06-01" }, "2026-12-04")).toBe("valido");
  });

  it("checks mandatory courses per person", () => {
    const courses = [course({}), course({ id: "c2", requiredFor: [{ kind: "team", target: "Produzione" }] })];
    const people = [{ id: "u1", team: "Produzione" }, { id: "u2", team: "Vendite" }];
    const cells = compliance(courses, [cert({ expiresAt: "2025-01-01" }), cert({ id: "y", expiresAt: "2028-01-01" })], people, "2026-12-04");
    expect(cells).toHaveLength(3);
    expect(cells.find((c) => c.userId === "u1" && c.courseId === "c1")?.status).toBe("valido");
    expect(cells.find((c) => c.userId === "u1" && c.courseId === "c2")?.status).toBe("mancante");
    expect(complianceRate(cells)).toBe(33);
  });

  it("issues certificates to who attended and passed", () => {
    const s: Session = { id: "s1", courseId: "c1", start: "2026-03-01", end: "2026-03-03", status: "completata", updatedAt: "", participants: [{ userId: "u1", present: true }, { userId: "u2", present: false }, { userId: "u3", present: true, passed: false }] };
    const out = certificatesFor(s, course({ validityMonths: 36 }), []);
    expect(out.map((c) => c.userId)).toEqual(["u1"]);
    expect(out[0].expiresAt).toBe("2029-03-03");
    expect(certificatesFor(s, course({}), out)).toHaveLength(0);
  });

  it("totals a plan and suggests obligations to cover", () => {
    const c = course({ costPerPerson: 100, validityMonths: 36 });
    const plan: TrainingPlan = { id: "p", year: 2026, title: "", budget: 1000, status: "bozza", updatedAt: "", items: [{ id: "i", courseId: "c1", userIds: ["u1", "u2"], quarter: 1, reason: "obbligo", cost: 200, status: "pianificato" }] };
    const s: Session = { id: "s", courseId: "c1", start: "2026-02-01", status: "completata", updatedAt: "", participants: [{ userId: "u1", present: true }, { userId: "u2", present: true }] };
    expect(planTotals(plan, [c], [s])).toMatchObject({ planned: 200, spent: 200, plannedHours: 24, deliveredHours: 24, people: 2 });
    const people = [{ id: "u1" }, { id: "u2" }, { id: "u3" }, { id: "u4" }];
    const sug = planSuggestions(2026, [c], [cert({ userId: "u4", expiresAt: "2099-01-01" })], people, plan);
    expect(sug[0]).toMatchObject({ courseId: "c1", userIds: ["u3"], missing: 1 });
  });
});
