import { describe, expect, it } from "vitest";
import { Employee } from "../models/Employee";
import { hasSuperminimi, superminimiShare, withoutSuperminimi } from "./superminimi";

const tea = (over: Partial<Record<string, unknown>> = {}) =>
  Employee.fromTeaRecord({
    index: 1,
    gender: "F",
    baseSalary: 39000,
    partTimePct: 50,
    ccnlMinimum: 2000,
    superminimo: 600,
    superminimoAssoluto: 400,
    ...over,
  } as never);

describe("superminimi", () => {
  it("weighs them on the RAL as on the monthly fixed pay", () => {
    expect(superminimiShare(tea())).toBeCloseTo(1000 / 3000);
  });

  it("takes them out of base and total, FTE included", () => {
    const e = tea();
    const out = withoutSuperminimi(e);
    expect(out.baseSalary).toBeCloseTo(26000);
    expect(out.baseSalaryFte).toBeCloseTo(e.baseSalaryFte * (2 / 3));
    expect(out.totalSalaryFte).toBeCloseTo(e.totalSalaryFte - e.baseSalaryFte / 3);
    expect(out.variableComponents).toBe(e.variableComponents);
    expect(out).toBeInstanceOf(Employee);
  });

  it("leaves people without superminimi as they are", () => {
    const e = tea({ superminimo: 0, superminimoAssoluto: 0 });
    expect(withoutSuperminimi(e)).toBe(e);
    expect(hasSuperminimi([e])).toBe(false);
  });
});
