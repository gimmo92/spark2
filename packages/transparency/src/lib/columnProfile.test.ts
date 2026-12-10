import { describe, expect, it } from "vitest";
import { mergeAiMapping, profileColumns } from "./columnProfile";

const headers = ["Nominativo", "Genere", "Liv.", "Retrib. annua", "Assunto il"];
const rows = Array.from({ length: 20 }, (_, i) => [
  `Persona ${i}`,
  i % 2 ? "F" : "M",
  `${(i % 3) + 3}`.replace(/^/, "Liv "),
  `${30000 + i * 1234},50`,
  "12/03/2019",
]);

describe("profileColumns", () => {
  const p = profileColumns(headers, rows);

  it("never sends unique text values (names)", () => {
    expect(p[0].kind).toBe("testo");
    expect(p[0].examples).toBeUndefined();
    expect(JSON.stringify(p)).not.toContain("Persona");
  });

  it("sends repeated categories", () => {
    expect(p[1].examples?.sort()).toEqual(["F", "M"]);
    expect(p[2].examples).toHaveLength(3);
  });

  it("reads Italian numbers and rounds them", () => {
    expect(p[3].kind).toBe("numero");
    expect(p[3].min).toBe(30000);
    expect(p[3].max).toBe(53000);
  });

  it("recognises dates", () => {
    expect(p[4].kind).toBe("data");
  });
});

describe("mergeAiMapping", () => {
  it("keeps fields and columns already matched", () => {
    const { mapping, added } = mergeAiMapping({ gender: 1 }, { gender: 2, level: 1, baseSalary: 3 });
    expect(mapping).toEqual({ gender: 1, baseSalary: 3 });
    expect(added).toEqual(["baseSalary"]);
  });
});
