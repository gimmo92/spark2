/**
 * Salary review (Compensation): a cycle gives a pool (a % of the payroll, or an amount) to the managers,
 * who propose raises for their direct reports guided by a merit matrix (performance × position in the
 * pay band). Pure logic, unit-tested in salaryReview.test.ts.
 */

export type CycleStatus = "draft" | "open" | "closed";
export type Cascade = "flat" | "hierarchical";
export type PoolMode = "percent" | "absolute";
export type ProposalStatus = "draft" | "submitted" | "approved" | "rejected";
export type BandPosition = 0 | 1 | 2 | 3; // below min, low half, high half, above max
export type PerfRow = 0 | 1 | 2 | 3 | 4; // high, solid, average, below, not rated

export const BAND_POSITIONS = ["Sotto il minimo", "Parte bassa", "Parte alta", "Sopra il massimo"];
export const PERF_ROWS = ["Alta (90–100)", "Solida (75–89)", "Nella media (60–74)", "Sotto le attese (0–59)", "Senza valutazione"];
/** Lower bounds (0-100) of the rows Alta, Solida, Nella media; below the last one: Sotto le attese. */
export const DEFAULT_PERF_BANDS = [90, 75, 60];
/** Bounds usable as performance rows: three, descending, between 1 and 100. */
export const validPerfBands = (b: number[] | undefined): b is number[] =>
  !!b && b.length === 3 && b.every((x) => Number.isFinite(x) && x > 0 && x <= 100) && b[0]! > b[1]! && b[1]! > b[2]!;

export const DEFAULT_MATRIX: number[][] = [
  [6, 4.5, 3, 1.5],
  [4.5, 3.5, 2.5, 1],
  [3, 2, 1.5, 0.5],
  [1.5, 1, 0, 0],
  [3, 2, 1, 0],
];

export interface Rules {
  /** Max raise per person (%). */
  cap: number;
  /** Allowed deviation from the suggested % (points). */
  threshold: number;
  /** People hired less than N months ago are flagged (suggested 0%, reason required to propose). */
  newHireMonths: number;
  /** Over the sheet budget: warn and keep the proposal, or block it. */
  overBudget: "alert" | "block";
  /** Lower bounds of the performance rows (default 90 / 75 / 60). */
  perfBands?: number[];
}
export const DEFAULT_RULES: Rules = { cap: 10, threshold: 1, newHireMonths: 6, overBudget: "alert" };

export interface Band {
  id: string;
  name: string;
  min: number;
  mid: number;
  max: number;
  /** Role / job titles linked to the band. */
  roles: string[];
  /** People of the cycle in the band (bands linked to Salary bands: CCNL level, job-grading band, role). */
  members?: string[];
  /** Second line (e.g. the contract of a CCNL level). */
  sub?: string;
  /** Edited by hand in Salary bands. */
  manual?: boolean;
}
export const GENERIC_BAND = "generic";

/** One person of the cycle's perimeter (snapshot of the payroll data matched to a Spark user). */
export interface Person {
  /** Spark user id. */
  id: string;
  name: string;
  email: string;
  ral: number;
  role: string;
  /** Performance 0-100 (null = not rated). */
  perf: number | null;
  hireDate?: string;
  /** Manager (Spark user id) in the perimeter's org chart. */
  managerId?: string;
}

export interface Allocation {
  /** Budget of the manager's whole perimeter (direct and indirect reports). */
  budget: number;
  /** Part kept for the direct reports (the manager's sheet). */
  direct: number;
  /** Computed by the cascade (false once someone edits it). */
  auto: boolean;
}

export interface Cycle {
  id: string;
  name: string;
  status: CycleStatus;
  cascade: Cascade;
  poolMode: PoolMode;
  poolPct: number;
  poolAmount: number;
  rules: Rules;
  matrix: number[][];
  bands: Band[];
  people: Person[];
  /** People of the payroll file not matched to a Spark user (left out). */
  analysisId: string;
  allocations: Record<string, Allocation>;
  createdAt: string;
  closedAt?: string;
}

export interface Proposal {
  pct: number | null;
  oneOff: number | null;
  reason: string;
  status: ProposalStatus;
  note?: string;
}

/** One manager's sheet in a cycle (id `${cycleId}:${managerId}`), owned by the manager. */
export interface Sheet {
  id: string;
  cycleId: string;
  cycleName: string;
  cycleStatus: CycleStatus;
  managerId: string;
  status: "draft" | "submitted" | "approved" | "rejected";
  budget: number;
  rules: Rules;
  rows: SheetRow[];
  proposals: Record<string, Proposal>;
  note?: string;
  submittedAt?: string;
}

/** A direct report as the manager sees it (everything the sheet needs, no other people's data). */
export interface SheetRow {
  id: string;
  name: string;
  email: string;
  ral: number;
  role: string;
  perf: number | null;
  band: string;
  position: BandPosition | null;
  /** Min / mid / max of the person's band (absent on sheets synced before it existed, or without a band). */
  bandRange?: { min: number; mid: number; max: number };
  compa: number | null;
  lastRaise?: { pct: number; date: string };
  newHire: boolean;
  suggested: number;
}

const round = (n: number) => Math.round(n);

/** Performance 0-100 (1-5 scales are mapped ×20) → matrix row, with the cycle's bounds. */
export function perfRow(score: number | null | undefined, bands?: number[]): PerfRow {
  if (score == null || Number.isNaN(score)) return 4;
  const [a, b, c] = validPerfBands(bands) ? bands : DEFAULT_PERF_BANDS;
  const s = score <= 5 ? score * 20 : score;
  return s >= a! ? 0 : s >= b! ? 1 : s >= c! ? 2 : 3;
}

/** The ranges of the rows with the cycle's bounds: [from, to] for Alta…Sotto le attese, null for Senza valutazione. */
export function perfRanges(bands?: number[]): ([number, number] | null)[] {
  const [a, b, c] = validPerfBands(bands) ? bands : DEFAULT_PERF_BANDS;
  return [[a!, 100], [b!, a! - 1], [c!, b! - 1], [0, c! - 1], null];
}

/** RAL against the band: below min, min–mid, mid–max, above max. Null without a usable band. */
export function bandPosition(ral: number, b?: Pick<Band, "min" | "mid" | "max">): BandPosition | null {
  if (!b || !(b.min > 0) || !(b.mid > 0) || !(b.max > 0)) return null;
  if (ral < b.min) return 0;
  if (ral <= b.mid) return 1;
  if (ral <= b.max) return 2;
  return 3;
}

/** Compa-ratio: RAL / band midpoint, in % (null without a midpoint). */
export const compaRatio = (ral: number, b?: Pick<Band, "mid">) => (b && b.mid > 0 ? Math.round((ral / b.mid) * 1000) / 10 : null);

/** Suggested raise from the merit matrix (new hires: 0). Without a band position the "parte bassa" column is used. */
export function suggested(matrix: number[][], perf: number | null, position: BandPosition | null, newHire: boolean, bands?: number[]) {
  if (newHire) return 0;
  return matrix[perfRow(perf, bands)]?.[position ?? 1] ?? 0;
}

/** Guide around the suggested %: suggested ± threshold (never below 0). */
export const guide = (sugg: number, threshold: number) => ({ lo: Math.max(0, Math.round((sugg - threshold) * 100) / 100), hi: Math.round((sugg + threshold) * 100) / 100 });

/** Hired less than `months` months before `at`. */
export function isNewHire(hireDate: string | undefined, months: number, at = new Date()) {
  if (!hireDate || months <= 0) return false;
  const d = new Date(hireDate);
  if (Number.isNaN(d.getTime())) return false;
  const limit = new Date(at);
  limit.setMonth(limit.getMonth() - months);
  return d > limit;
}

/** The band of a person: the one listing them, else the one listing their role, else the generic band. */
export const bandFor = (bands: Band[], role: string, personId?: string) =>
  (personId ? bands.find((b) => b.members?.includes(personId)) : undefined) ??
  bands.find((b) => b.id !== GENERIC_BAND && !b.members && b.roles.includes(role)) ??
  bands.find((b) => b.id === GENERIC_BAND);

/** Payroll total of the perimeter. */
export const payroll = (people: Person[]) => people.reduce((s, p) => s + p.ral, 0);

/** Pool in euro: % of the payroll (rounded) or the absolute amount. */
export const pool = (c: Pick<Cycle, "poolMode" | "poolPct" | "poolAmount" | "people">) => (c.poolMode === "percent" ? round((payroll(c.people) * c.poolPct) / 100) : round(c.poolAmount));

/** Effective % of the pool on the payroll (absolute mode: amount / payroll). */
export const poolRate = (c: Pick<Cycle, "poolMode" | "poolPct" | "poolAmount" | "people">) => {
  if (c.poolMode === "percent") return c.poolPct / 100;
  const total = payroll(c.people);
  return total ? c.poolAmount / total : 0;
};

/** Managers of the perimeter: whoever has someone of it reporting to them, with their own manager chain. */
export function managersOf(people: Person[]) {
  const ids = new Set(people.map((p) => p.managerId).filter((x): x is string => !!x));
  return [...ids];
}

/** Direct reports and whole subtree (in the perimeter) of a manager. */
export function directs(people: Person[], managerId: string) {
  return people.filter((p) => p.managerId === managerId);
}
export function subtree(people: Person[], managerId: string, seen = new Set<string>()): Person[] {
  if (seen.has(managerId)) return [];
  seen.add(managerId);
  const d = directs(people, managerId);
  return [...d, ...d.flatMap((p) => subtree(people, p.id, seen))];
}

/**
 * Allocation of the pool to the managers.
 * - flat: every manager gets budget = direct quota = rate × RAL of their direct reports.
 * - hierarchical: first-level managers (no manager above them among the managers) get rate × payroll of
 *   their subtree; each keeps a direct quota (rate × direct reports' RAL, or proportional if their budget
 *   was set by hand) and the rest goes down to the managers below them in proportion to their subtree.
 * Rows set by hand (`auto: false`) keep their values; the others are recomputed.
 */
export function cascade(c: Pick<Cycle, "cascade" | "poolMode" | "poolPct" | "poolAmount" | "people">, current: Record<string, Allocation> = {}): Record<string, Allocation> {
  const rate = poolRate(c);
  const people = c.people;
  const managers = managersOf(people);
  const ral = (list: Person[]) => list.reduce((s, p) => s + p.ral, 0);
  const out: Record<string, Allocation> = {};
  if (c.cascade === "flat") {
    for (const m of managers) {
      const own = current[m];
      if (own && !own.auto) out[m] = own;
      else {
        const v = round(rate * ral(directs(people, m)));
        out[m] = { budget: v, direct: v, auto: true };
      }
    }
    return out;
  }
  const isManager = new Set(managers);
  // a manager's manager inside the hierarchy: the person record of the manager, if in the perimeter
  const parentOf = (m: string) => {
    const p = people.find((x) => x.id === m)?.managerId;
    return p && isManager.has(p) ? p : undefined;
  };
  const visit = (m: string, given: number | undefined) => {
    const own = current[m];
    const tree = ral(subtree(people, m));
    const directRal = ral(directs(people, m));
    let budget: number;
    let direct: number;
    let auto = true;
    if (own && !own.auto) {
      budget = own.budget;
      direct = own.direct;
      auto = false;
    } else {
      budget = given ?? round(rate * tree);
      direct = tree ? round((budget * directRal) / tree) : 0;
    }
    out[m] = { budget, direct, auto };
    const children = managers.filter((x) => parentOf(x) === m);
    const childTree = children.map((x) => ral(subtree(people, x)));
    const sum = childTree.reduce((s, x) => s + x, 0);
    const rest = Math.max(0, budget - direct);
    children.forEach((x, i) => visit(x, sum ? round((rest * childTree[i]) / sum) : 0));
  };
  for (const m of managers.filter((x) => !parentOf(x))) visit(m, undefined);
  return out;
}

/** Amount of a proposal: RAL × % (rounded to the euro). */
export const amount = (ral: number, pct: number | null | undefined) => round((ral * (pct ?? 0)) / 100);

/** What a sheet spends: raises + one-off payments. */
export const spent = (rows: Pick<SheetRow, "id" | "ral">[], proposals: Record<string, Pick<Proposal, "pct" | "oneOff">>) =>
  rows.reduce((s, r) => s + amount(r.ral, proposals[r.id]?.pct) + (proposals[r.id]?.oneOff ?? 0), 0);

export interface ProposalIssues {
  /** Out of the guide: a reason is required. */
  outOfGuide: boolean;
  needsReason: boolean;
  overCap: boolean;
}

/** Checks on one proposal (new hires need a reason for any raise). */
export function proposalIssues(row: Pick<SheetRow, "suggested" | "newHire">, p: Pick<Proposal, "pct" | "reason"> | undefined, rules: Rules): ProposalIssues {
  const pct = p?.pct ?? null;
  const g = guide(row.suggested, rules.threshold);
  const outOfGuide = pct != null && (pct < g.lo || pct > g.hi);
  const newHireRaise = row.newHire && (pct ?? 0) > 0;
  return { outOfGuide, needsReason: (outOfGuide || newHireRaise) && !p?.reason?.trim(), overCap: pct != null && pct > rules.cap };
}

/** Budget check of a sheet: over budget, and whether that blocks (rule "block"). */
export function budgetCheck(budget: number, spentAmount: number, rules: Pick<Rules, "overBudget">) {
  const over = spentAmount > budget;
  return { over, residual: budget - spentAmount, blocking: over && rules.overBudget === "block" };
}

/** Percentile (linear interpolation) of sorted values. */
export function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

/** Band from the RALs of its people: P10 / median / P90 (with fewer than 3 people: median ± 15%). */
export function deriveBand(rals: number[]): Pick<Band, "min" | "mid" | "max"> | null {
  const xs = rals.filter((x) => x > 0).sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = percentile(xs, 0.5);
  if (xs.length < 3) return { min: round(mid * 0.85), mid: round(mid), max: round(mid * 1.15) };
  return { min: round(percentile(xs, 0.1)), mid: round(mid), max: round(percentile(xs, 0.9)) };
}

/** Short labels of the performance rows (charts). */
export const PERF_SHORT = ["Alta", "Solida", "Nella media", "Sotto le attese", "Senza valutazione"];

export type FlowMode = "proposals" | "guide";
export interface FlowNode {
  id: string;
  label: string;
  col: 0 | 1 | 2;
  kind: "pool" | "manager" | "unallocated" | "tier" | "oneoff" | "residual";
  /** Managers grouped in "Altri manager". */
  count?: number;
}
export interface FlowLink {
  source: string;
  target: string;
  value: number;
}

/**
 * Where the pool goes (Sankey): pool → managers (their sheet budget; "non allocato" for the rest) →
 * raises by performance of the people, one-off payments, residual. `mode` "guide" uses the merit matrix's
 * suggestion instead of the proposals. Managers past `maxManagers` (by budget) are grouped.
 */
export function budgetFlows(
  c: Pick<Cycle, "poolMode" | "poolPct" | "poolAmount" | "people">,
  sheets: (Pick<Sheet, "managerId" | "budget" | "rows" | "proposals"> & { rules?: Pick<Rules, "perfBands"> })[],
  managerName: (id: string) => string,
  mode: FlowMode = "proposals",
  maxManagers = 8,
): { nodes: FlowNode[]; links: FlowLink[] } {
  const total = pool(c);
  const sorted = [...sheets].sort((a, b) => b.budget - a.budget);
  const shown = sorted.slice(0, sorted.length > maxManagers ? maxManagers - 1 : maxManagers);
  const grouped = sorted.slice(shown.length);
  const groups: { id: string; label: string; list: typeof sheets; count?: number }[] = [
    ...shown.map((s) => ({ id: `m:${s.managerId}`, label: managerName(s.managerId), list: [s] })),
    ...(grouped.length ? [{ id: "m:others", label: "Altri manager", list: grouped, count: grouped.length }] : []),
  ];
  const nodes: FlowNode[] = [{ id: "pool", label: "Pool", col: 0, kind: "pool" }];
  const links: FlowLink[] = [];
  const add = (source: string, target: string, value: number) => {
    const v = Math.round(value);
    if (v <= 0) return;
    const l = links.find((x) => x.source === source && x.target === target);
    if (l) l.value += v;
    else links.push({ source, target, value: v });
  };
  let allocated = 0;
  for (const g of groups) {
    nodes.push({ id: g.id, label: g.label, col: 1, kind: "manager", ...(g.count && { count: g.count }) });
    for (const s of g.list) {
      allocated += s.budget;
      add("pool", g.id, s.budget);
      let used = 0;
      for (const r of s.rows) {
        const p = s.proposals[r.id];
        const pct = mode === "guide" ? r.suggested : p?.pct;
        const raise = amount(r.ral, pct);
        const oneOff = mode === "guide" ? 0 : (p?.oneOff ?? 0);
        add(g.id, `t:${perfRow(r.perf, s.rules?.perfBands)}`, raise);
        add(g.id, "oneoff", oneOff);
        used += raise + oneOff;
      }
      add(g.id, "residual", s.budget - used);
    }
  }
  if (total > allocated) {
    nodes.push({ id: "unallocated", label: "Non allocato", col: 1, kind: "unallocated" });
    add("pool", "unallocated", total - allocated);
  }
  PERF_SHORT.forEach((label, i) => nodes.push({ id: `t:${i}`, label, col: 2, kind: "tier" }));
  nodes.push({ id: "oneoff", label: "Una tantum", col: 2, kind: "oneoff" }, { id: "residual", label: "Residuo", col: 2, kind: "residual" });
  const used = new Set(links.flatMap((l) => [l.source, l.target]));
  return { nodes: nodes.filter((n) => used.has(n.id)), links };
}

/** Pay for performance: per performance row, people, mean proposed % (of those with a proposal) and mean suggested %. */
export function raiseByTier(sheets: (Pick<Sheet, "rows" | "proposals"> & { rules?: Pick<Rules, "perfBands"> })[]) {
  const acc = PERF_SHORT.map(() => ({ people: 0, proposed: [] as number[], suggested: [] as number[] }));
  for (const s of sheets)
    for (const r of s.rows) {
      const t = acc[perfRow(r.perf, s.rules?.perfBands)];
      t.people++;
      t.suggested.push(r.suggested);
      const pct = s.proposals[r.id]?.pct;
      if (pct != null) t.proposed.push(pct);
    }
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);
  return acc.map((t, i) => ({ tier: i as PerfRow, label: PERF_SHORT[i], people: t.people, withProposal: t.proposed.length, proposed: mean(t.proposed), suggested: mean(t.suggested) }));
}
