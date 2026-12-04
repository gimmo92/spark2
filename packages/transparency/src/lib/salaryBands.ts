/**
 * Salary bands: the maths of a pay structure (pure, tested). A band is min · midpoint · max of
 * full-time base pay; the structure is read through the usual design measures: range spread, midpoint
 * progression and overlap between adjacent bands, position of each person in the range (quartiles,
 * compa-ratio) and the cost of bringing whoever is below the minimum up to it.
 */

export interface BandRange {
  min: number;
  mid: number;
  max: number;
}

/** Midpoint ± spread % (half-width), rounded to `step` euro (0 = no rounding). */
export function aroundMid(mid: number, spreadPct: number, step = 0): BandRange {
  const s = spreadPct / 100;
  return { min: roundTo(mid * (1 - s), step), mid: roundTo(mid, step), max: roundTo(mid * (1 + s), step) };
}

export const roundTo = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);

/** Range spread: (max − min) / min, %. */
export const rangeSpread = (b: BandRange) => (b.min > 0 ? ((b.max - b.min) / b.min) * 100 : null);

/** Midpoint progression from a band to the next higher one, %. */
export const midpointProgression = (lower: BandRange, upper: BandRange) => (lower.mid > 0 ? (upper.mid / lower.mid - 1) * 100 : null);

/** Share of the lower band's range that is also inside the upper band, % (0 = no overlap). */
export function overlap(lower: BandRange, upper: BandRange) {
  const width = lower.max - lower.min;
  if (width <= 0) return null;
  const shared = Math.min(lower.max, upper.max) - Math.max(lower.min, upper.min);
  return Math.max(0, Math.min(100, (shared / width) * 100));
}

export type Position = "below" | 0 | 1 | 2 | 3 | "above";

/** Where a pay sits: below the minimum, in one of the four quarters of the range, above the maximum. */
export function positionOf(pay: number, b: BandRange): Position {
  if (pay < b.min) return "below";
  if (pay > b.max) return "above";
  if (b.max <= b.min) return 1;
  return Math.min(3, Math.floor(((pay - b.min) / (b.max - b.min)) * 4)) as 0 | 1 | 2 | 3;
}

/** Counts per position. */
export function distribution(pays: number[], b: BandRange): Record<Position, number> {
  const out: Record<Position, number> = { below: 0, 0: 0, 1: 0, 2: 0, 3: 0, above: 0 };
  for (const p of pays) out[positionOf(p, b)]++;
  return out;
}

/**
 * Yearly cost of raising everybody below the minimum to it: the FTE gap times each person's part-time
 * share (`partTimePct` 0-100, 0 = full time).
 */
export function costToMinimum(people: { pay: number; partTimePct?: number }[], min: number) {
  let cost = 0;
  for (const p of people) if (p.pay < min) cost += (min - p.pay) * ((p.partTimePct ?? 0) > 0 ? p.partTimePct! / 100 : 1);
  return cost;
}

/** Mean of numbers (null when empty). */
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** Gender gap of the means (M − F) / M, %, when each gender has at least `minEach` people. */
export function genderGap(people: { pay: number; gender: string }[], minEach: number) {
  const m = people.filter((p) => p.gender === "M").map((p) => p.pay);
  const f = people.filter((p) => p.gender === "F").map((p) => p.pay);
  if (m.length < minEach || f.length < minEach) return null;
  const mm = mean(m)!;
  return mm > 0 ? ((mm - mean(f)!) / mm) * 100 : null;
}

/** Structure diagnostics over bands sorted by ascending midpoint: mean progression and overlap. */
export function structureStats(bands: BandRange[]) {
  const sorted = [...bands].sort((a, b) => a.mid - b.mid);
  const prog: number[] = [];
  const over: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const p = midpointProgression(sorted[i - 1], sorted[i]);
    const o = overlap(sorted[i - 1], sorted[i]);
    if (p != null) prog.push(p);
    if (o != null) over.push(o);
  }
  const spreads = sorted.map(rangeSpread).filter((x): x is number => x != null);
  return { progression: mean(prog), overlap: mean(over), spread: mean(spreads) };
}
