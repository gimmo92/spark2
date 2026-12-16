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
