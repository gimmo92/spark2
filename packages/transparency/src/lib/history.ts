import { CompensationAnalysis } from "./analysis/CompensationAnalysis";
import type { RgaSelection } from "./analysis/RgaComponents";
import { hasSuperminimi, withoutSuperminimi } from "./analysis/superminimi";
import { SalaryMath } from "./analysis/SalaryMath";
import type { AnalysisSnapshot } from "./analysis/CompensationAnalysis";
import type { SalaryMetric } from "./models/constants";

/** One uploaded payroll file as a point of the history (Trasparenza salariale → Storico). */
export interface HistoryPoint {
  id: string;
  name: string;
  /** Upload date (ISO). */
  date: string;
  people: number;
  men: number;
  women: number;
  /** Women over the people analysed, 0-100. */
  womenPct: number | null;
  gapMean: number | null;
  gapMedian: number | null;
  gapHourlyMean: number | null;
  gapVarMean: number | null;
  /** Share of women in the top pay quartile, 0-100. */
  topQuartileWomenPct: number | null;
  avgMen: number | null;
  avgWomen: number | null;
  /** CCNL levels with a gap over the threshold (red). */
  redLevels: number;
}

export interface HistoryOptions {
  metric: SalaryMetric;
  rga: RgaSelection | null;
  /** Only the people of this company ("" = all). */
  company: string;
  /** Superminimi taken out of base and total pay. */
  noSuperminimi: boolean;
}

/** Figures of one saved analysis with the same filters as the results page (justified people left out). */
export function historyPoint(doc: { id: string; name: string; createdAt: string; snapshot: AnalysisSnapshot }, o: HistoryOptions): HistoryPoint | null {
  const analysis = CompensationAnalysis.fromSnapshot(doc.snapshot);
  if (!analysis) return null;
  const base = o.noSuperminimi && hasSuperminimi(analysis.employees) ? analysis.employees.map(withoutSuperminimi) : analysis.employees;
  const excluded = CompensationAnalysis.exclusionMap(base, analysis.justifications);
  const people = base.filter((e) => !excluded[e.index] && (!o.company || e.company === o.company));
  const scoped = new CompensationAnalysis(people);
  const dash = scoped.dashboard(o.metric, true, o.rga);
  const payOf = scoped.salaryOf(o.metric, true, false, o.rga);
  const avg = (g: "M" | "F") => {
    const v = people.filter((e) => e.gender === g).map(payOf).filter((x): x is number => x != null && x > 0);
    return v.length ? Math.round(SalaryMath.mean(v)) : null;
  };
  const top = dash.quartiles.find((q) => q.quartile === 4) ?? dash.quartiles[dash.quartiles.length - 1];
  const n = dash.nTotaleAnalizzati;
  return {
    id: doc.id,
    name: doc.name,
    date: doc.createdAt,
    people: n,
    men: dash.nMaschi,
    women: dash.nFemmine,
    womenPct: n ? (dash.nFemmine / n) * 100 : null,
    gapMean: dash.gapMean,
    gapMedian: dash.gapMedian,
    gapHourlyMean: dash.gapHourlyMean,
    gapVarMean: dash.gapVarMean,
    topQuartileWomenPct: top && top.totale ? (top.femminile / top.totale) * 100 : null,
    avgMen: avg("M"),
    avgWomen: avg("F"),
    redLevels: scoped.ccnlGroups(o.metric, true, o.rga).reduce((s, g) => s + g.levels.filter((l) => l.status === "red").length, 0),
  };
}

/** Every saved analysis as a history point, oldest first. */
export function payHistory(docs: { id: string; name: string; createdAt: string; snapshot: AnalysisSnapshot }[], o: HistoryOptions): HistoryPoint[] {
  return [...docs]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((d) => historyPoint(d, o))
    .filter((p): p is HistoryPoint => !!p);
}

/** Change of a figure between two points (null when either is missing). */
export const delta = (from: number | null, to: number | null) => (from == null || to == null ? null : to - from);
