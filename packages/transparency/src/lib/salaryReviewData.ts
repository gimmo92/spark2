import type { User } from "@spark/core";
import type { Employee } from "./models/Employee";
import {
  DEFAULT_MATRIX,
  DEFAULT_RULES,
  GENERIC_BAND,
  bandFor,
  bandPosition,
  cascade,
  compaRatio,
  isNewHire,
  suggested,
  type Cycle,
  type Person,
  type Sheet,
  type SheetRow,
} from "./salaryReview";

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function isoDate(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === "number" && value > 20000 && value < 120000) return new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000).toISOString().slice(0, 10);
  if (typeof value === "string" && value.trim()) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return undefined;
}

/**
 * The cycle's perimeter: the people of an uploaded payroll file matched to Spark users by name
 * (first + last, either order, accents ignored), so each has an email and a manager. RAL = annual base
 * pay of the file; performance and hire date from the file. Unmatched names are returned apart.
 */
export function perimeterFrom(employees: Employee[], users: User[]): { people: Person[]; unmatched: string[] } {
  const byName = new Map<string, User>();
  for (const u of users.filter((x) => x.status === "attivo")) {
    byName.set(norm(`${u.firstName} ${u.lastName}`), u);
    byName.set(norm(`${u.lastName} ${u.firstName}`), u);
  }
  const people: Person[] = [];
  const unmatched: string[] = [];
  const seen = new Set<string>();
  for (const e of employees) {
    const name = [e.firstName, e.lastName].filter(Boolean).join(" ") || e.name || "";
    const u = byName.get(norm(name));
    if (!u || seen.has(u.id)) {
      if (name) unmatched.push(name);
      continue;
    }
    seen.add(u.id);
    people.push({
      id: u.id,
      name: `${u.firstName} ${u.lastName}`.trim(),
      email: u.email,
      ral: Math.round(e.baseSalary || e.totalSalary || 0),
      role: e.role || u.role || "",
      perf: e.performanceScore ?? null,
      hireDate: isoDate(e.hireDate),
      managerId: u.managerId,
    });
  }
  return { people, unmatched };
}

export function newCycle(id: string, name: string, analysisId: string, perimeter: { people: Person[]; unmatched: string[] }): Cycle {
  const c: Cycle = {
    id,
    name,
    status: "draft",
    cascade: "hierarchical",
    poolMode: "percent",
    poolPct: 3,
    poolAmount: 0,
    rules: { ...DEFAULT_RULES },
    matrix: DEFAULT_MATRIX.map((r) => [...r]),
    bands: [{ id: GENERIC_BAND, name: "Banda generica", min: 0, mid: 0, max: 0, roles: [] }],
    people: perimeter.people,
    unmatched: perimeter.unmatched,
    analysisId,
    allocations: {},
    createdAt: new Date().toISOString().slice(0, 10),
  };
  return { ...c, allocations: cascade(c) };
}

/** The rows of a manager's sheet (their direct reports), with band, compa-ratio and suggested raise. */
export function sheetRows(c: Cycle, managerId: string, history: Record<string, { pct: number; date: string }>, at = new Date()): SheetRow[] {
  return c.people
    .filter((p) => p.managerId === managerId)
    .sort((a, b) => a.name.localeCompare(b.name, "it"))
    .map((p) => {
      const band = bandFor(c.bands, p.role);
      const position = bandPosition(p.ral, band);
      const newHire = isNewHire(p.hireDate, c.rules.newHireMonths, at);
      return {
        id: p.id,
        name: p.name,
        email: p.email,
        ral: p.ral,
        role: p.role,
        perf: p.perf,
        band: band?.name ?? "Banda generica",
        position,
        compa: compaRatio(p.ral, band),
        ...(history[p.id] && { lastRaise: history[p.id] }),
        newHire,
        suggested: suggested(c.matrix, p.perf, position, newHire),
      };
    });
}

/**
 * The managers' sheets of a cycle, rebuilt from it (budget = direct quota, rows, rules) keeping the
 * proposals and the status already there.
 */
export function syncSheets(c: Cycle, existing: Sheet[], history: Record<string, { pct: number; date: string }>): Sheet[] {
  const managers = Object.keys(c.allocations).filter((m) => c.people.some((p) => p.managerId === m));
  return managers.map((m) => {
    const id = `${c.id}:${m}`;
    const old = existing.find((s) => s.id === id);
    const rows = sheetRows(c, m, history);
    return {
      id,
      cycleId: c.id,
      cycleName: c.name,
      cycleStatus: c.status,
      managerId: m,
      status: old?.status ?? "draft",
      budget: c.allocations[m]?.direct ?? 0,
      rules: c.rules,
      rows,
      proposals: Object.fromEntries(rows.map((r) => [r.id, old?.proposals[r.id] ?? { pct: null, oneOff: null, reason: "", status: "draft" as const }])),
      ...(old?.note && { note: old.note }),
      ...(old?.submittedAt && { submittedAt: old.submittedAt }),
    };
  });
}
