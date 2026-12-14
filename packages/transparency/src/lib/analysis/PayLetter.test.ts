import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Employee } from "../models/Employee";
import { assessPayLetter, buildPayLetter, placementText, signedPct } from "./PayLetter";

let n = 0;
const person = (gender: "M" | "F", ral: number, name = `Persona ${n}`) =>
  Employee.fromTeaRecord({ index: n++, gender, name, baseSalary: ral, company: "Esempio S.r.l.", level: "4", ccnl: "Commercio", weeklyFullTimeHours: 40 } as never);

// the case of the request: requester +30% on the women's mean (30.102,74), men's mean with him 32.441,73
const requester = person("M", 39133.56, "Rossi Mario");
const men = [30000, 30500, 31000, 31516.82, 32500].map((v) => person("M", v));
const women = [29000, 29800, 30102.74, 30500, 31113.22, 30100.48].map((v) => person("F", v));

const ok = (r: ReturnType<typeof assessPayLetter>) => {
  if (!r.ok) throw new Error("not ok");
  return r;
};

describe("pay letter placement", () => {
  it("compares a man with the women first, then with the other men", () => {
    const r = ok(assessPayLetter(requester, [...men, ...women], { now: new Date(2026, 11, 14) }));
    expect(r.avgMen).toBeCloseTo(32441.73, 2); // section 2 keeps the requester
    const [other, same] = r.placement;
    expect(other.label).toBe("Altro genere (confronto principale)");
    expect(other.meanFte).toBeCloseTo(30102.74, 2);
    expect(signedPct(other.deviationPct)).toBe("+30,00%");
    expect(other.text).toBe("Sopra la media delle donne della categoria del 30,00%");
    expect(same.label).toBe("Stesso genere (riferimento)");
    expect(same.n).toBe(5);
    expect(same.meanFte!).toBeLessThan(32441.73);
    expect(same.deviationPct!).toBeGreaterThan(20.63);
    expect(same.text).toMatch(/^Sopra la media degli uomini della categoria del /);
    if (process.env.PAY_LETTER_OUT) writeFileSync(`${process.env.PAY_LETTER_OUT}/uomo.pdf`, Buffer.from(buildPayLetter(r).output("arraybuffer")));
  });

  it("swaps labels and order for a woman", () => {
    const her = women[0]!;
    const r = ok(assessPayLetter(her, [requester, ...men, ...women]));
    const [other, same] = r.placement;
    expect(other.text).toMatch(/media degli uomini/);
    expect(same.text).toMatch(/media delle donne/);
    expect(same.n).toBe(5);
    if (process.env.PAY_LETTER_OUT) writeFileSync(`${process.env.PAY_LETTER_OUT}/donna.pdf`, Buffer.from(buildPayLetter(r).output("arraybuffer")));
  });

  it("writes the placement out", () => {
    expect(placementText(-5.123, "M")).toBe("Sotto la media degli uomini della categoria del 5,12%");
    expect(placementText(0.4, "F")).toBe("In linea con la media delle donne della categoria");
    expect(signedPct(-5.123)).toBe("-5,12%");
  });
});
