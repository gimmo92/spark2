import { Employee, type EmployeeJson } from "../models/Employee";

/**
 * Share of the RAL made of superminimi (absorbable and not), for the Spark/TEA template: the file gives
 * the monthly fixed items (minimo tabellare, superminimi, scatti, forfait straordinari, altre voci fisse),
 * so the superminimi weigh on the RAL as on the monthly fixed pay, whatever the number of mensilità.
 * 0 when the file has no superminimi or no monthly breakdown (old files already left them out of the base).
 */
export function superminimiShare(e: Employee): number {
  if (e.paySchema !== "tea") return 0;
  const sm = (Number(e.superminimo) || 0) + (Number(e.superminimoAssoluto) || 0);
  if (sm <= 0) return 0;
  const monthly = sm + (Number(e.ccnlMinimum) || 0) + (Number(e.senioritySteps) || 0) + (Number(e.forfaitOvertime) || 0) + (Number(e.otherFixedItems) || 0);
  return monthly > 0 ? Math.min(1, sm / monthly) : 0;
}

/** Whether some people of the data have superminimi to leave out. */
export const hasSuperminimi = (people: Employee[]) => people.some((e) => superminimiShare(e) > 0);

/** The person with the superminimi taken out of the base pay (and so of the total); variable pay unchanged. */
export function withoutSuperminimi(e: Employee): Employee {
  const k = superminimiShare(e);
  if (k <= 0) return e;
  const keep = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v * (1 - k) : v);
  const cut = Number(e.baseSalary) * k || 0;
  const cutFte = Number(e.baseSalaryFte) * k || 0;
  return new Employee({
    ...(e as unknown as EmployeeJson),
    baseSalaryRaw: keep(e.baseSalaryRaw),
    baseSalary: keep(e.baseSalary),
    baseSalaryFte: keep(e.baseSalaryFte),
    baseSalaryHourly: keep(e.baseSalaryHourly),
    livelloRetributivo: keep(e.livelloRetributivo),
    livelloRetributivoFte: keep(e.livelloRetributivoFte),
    livelloRetributivoHourly: keep(e.livelloRetributivoHourly),
    reportedHourly: keep(e.reportedHourly),
    totalSalary: (Number(e.totalSalary) || 0) - cut,
    totalSalaryFte: (Number(e.totalSalaryFte) || 0) - cutFte,
    totalSalaryHourly: (Number(e.totalSalaryHourly) || 0) - (Number(e.baseSalaryHourly) * k || 0),
  } as EmployeeJson);
}
