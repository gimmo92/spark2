import { describe, expect, it } from "vitest";
import { JOB_FAMILIES } from "./leveling";
import { CATALOG_ROLES, ROLE_CATALOG } from "./roleCatalog";

describe("role catalog", () => {
  it("has 1118 roles, every family, no duplicates", () => {
    expect(CATALOG_ROLES).toHaveLength(1118);
    expect(Object.keys(ROLE_CATALOG).sort()).toEqual([...JOB_FAMILIES].sort());
    for (const f of JOB_FAMILIES) expect(ROLE_CATALOG[f].length).toBeGreaterThan(30);
    expect(new Set(CATALOG_ROLES.map((r) => r.role.toLowerCase())).size).toBe(1118);
    expect(CATALOG_ROLES.every((r) => r.role === r.role.trim() && r.role.length > 2)).toBe(true);
  });
});

describe("catalog levels", () => {
  it("estimates the standard level from the title", async () => {
    const { catalogLevel } = await import("./roleCatalog");
    expect(catalogLevel("Saldatore TIG")[0]).toBe("S");
    expect(catalogLevel("Magazziniere")[0]).toBe("S");
    expect(catalogLevel("Direttore generale")[0]).toBe("E");
    expect(catalogLevel("Responsabile acquisti")[0]).toBe("M");
    expect(catalogLevel("Sviluppatore Java")[0]).toBe("P");
  });
});

describe("catalog managers", () => {
  it("tells people managers from individual 'manager' titles", async () => {
    const { catalogLevel } = await import("./roleCatalog");
    expect(catalogLevel("Product manager")[0]).toBe("P");
    expect(catalogLevel("Key account manager")[0]).toBe("P");
    expect(catalogLevel("HR manager")[0]).toBe("M");
    expect(catalogLevel("Capo reparto")[0]).toBe("M");
  });
});

describe("demo companies (staff only)", () => {
  it("is stable and within the band of the level", async () => {
    const { demoCompanies } = await import("./roleCatalog");
    expect(demoCompanies("Saldatore TIG", "S2")).toBe(demoCompanies("Saldatore TIG", "S2"));
    expect(demoCompanies("Amministratore delegato", "E3")).toBeLessThanOrEqual(15);
    expect(demoCompanies("Operatore CNC", "S2")).toBeGreaterThanOrEqual(12);
    for (const l of ["S2", "P3", "M2", "E1"]) for (const r of ["a", "Saldatore", "Direttore generale", "Buyer"]) expect(demoCompanies(r, l)).toBeLessThanOrEqual(50);
  });
});
