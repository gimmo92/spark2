"use client";

import { useMemo } from "react";
import { tr, useOrg } from "@spark/core";
import { LevelTaxonomy } from "../lib/analysis/LevelTaxonomy";
import { personPay } from "../lib/analysis/RgaComponents";
import { SalaryMath } from "../lib/analysis/SalaryMath";
import { benchmarkKey, effectiveSector, uncovered } from "../lib/benchmark";
import type { Employee } from "../lib/models/Employee";
import { SALARY_METRICS } from "../lib/models/constants";
import { DEFAULT_BANDS, bandName, rolesOf } from "../lib/roleWeights";
import { aroundMid, type BandRange } from "../lib/salaryBands";
import { useBenchmarks } from "../store";
import { useBenchmarkRunner } from "./benchmarkRunner";
import { useEqualValueBands } from "./RoleWeights";

/**
 * The company's pay structure (Compensation → Salary bands), shared by the Salary bands page and the
 * salary review: bands proposed with the saved approach (settings doc "salaryBands") plus the bands
 * edited by hand, each with the employees of the payroll file it covers.
 */
export type Approach = "ccnl" | "jobgrading" | "mercato";

export const APPROACHES: { id: Approach; label: string }[] = [
  { id: "ccnl", label: "Per livello CCNL" },
  { id: "jobgrading", label: "Per fascia di job grading" },
  { id: "mercato", label: "Dal mercato (benchmark per ruolo)" },
];
export const ROUNDING = [0, 100, 500, 1000];

/** Company choices for the salary bands (settings doc "salaryBands"). */
export interface BandSettings {
  approach: Approach;
  /** Half-width of internal bands around the midpoint, % (min = mid − spread, max = mid + spread). */
  spread: number;
  /** Bands rounded to this many euro (0 = none). */
  round?: number;
  /** Bands edited by hand, by band key (kept over the computed proposal). */
  overrides?: Record<string, BandRange>;
  /** The structure was adopted as the company's official one on this date (yyyy-mm-dd). */
  adoptedAt?: string;
}
export const DEFAULTS: BandSettings = { approach: "ccnl", spread: 15, round: 0 };

export interface StructureBand extends BandRange {
  key: string;
  label: string;
  sub?: string;
  people: Employee[];
  manual: boolean;
}

/** The saved settings with values out of range replaced by the defaults. */
export function cleanBandSettings(stored: Partial<BandSettings>): BandSettings {
  return {
    approach: APPROACHES.some((a) => a.id === stored.approach) ? stored.approach! : DEFAULTS.approach,
    spread: Math.min(50, Math.max(1, Number(stored.spread) || DEFAULTS.spread)),
    round: ROUNDING.includes(Number(stored.round)) ? Number(stored.round) : 0,
  };
}

export const base = (e: Employee) => {
  const v = personPay(e, SALARY_METRICS.base);
  return v != null && v > 0 ? v : null;
};
export const median = (people: Employee[]) => {
  const v = people.map(base).filter((x): x is number => x != null);
  return v.length ? SalaryMath.median(v) : null;
};

/** Bands of the structure for one payroll file (`doc`, its `people`) with the given settings and manual edits. */
export function useSalaryStructure(doc: { id: string } | undefined, people: Employee[], settings: BandSettings, overrides: Record<string, BandRange>) {
  // job-grading bands and market benchmarks (same figures as their own pages)
  const { bands: gradeBands, bandCount } = useEqualValueBands(people, base);
  const { get, sectorOf, familyOf } = useBenchmarks();
  const { scope } = useBenchmarkRunner();
  const org = useOrg();
  const sector = effectiveSector(scope, org.sector, doc ? sectorOf(doc.id) : undefined);
  const marketOf = useMemo(() => {
    const m = new Map<string, { q1: number; median: number; q3: number }>();
    if (!sector) return m;
    for (const r of rolesOf(people)) {
      const stats = uncovered(r.role) ? undefined : get(benchmarkKey({ ...r, aliases: familyOf(r.role)?.titles }, scope, sector))?.stats;
      if (stats) m.set(r.role, stats);
    }
    return m;
  }, [people, sector, get, familyOf, scope]);

  const step = settings.round ?? 0;
  const around = (mid: number) => aroundMid(mid, settings.spread, step);
  let proposed: (Omit<StructureBand, "manual"> & { proposal: BandRange })[] = [];
  if (settings.approach === "ccnl") {
    const groups = new Map<string, Employee[]>();
    for (const e of people) {
      const k = `${String(e.ccnl ?? "").trim()}|${LevelTaxonomy.normalize(e.level) ?? ""}`;
      groups.set(k, [...(groups.get(k) ?? []), e]);
    }
    proposed = [...groups.entries()].flatMap(([key, list]) => {
      const mid = median(list);
      const first = list[0]!;
      if (mid == null) return [];
      const r = around(mid);
      return [{ key: `ccnl:${key}`, label: LevelTaxonomy.displayLabel(first.level), sub: String(first.ccnl ?? "").trim() || undefined, people: list, ...r, proposal: r }];
    });
  } else if (settings.approach === "jobgrading") {
    proposed = gradeBands.flatMap(({ band, row }) => {
      const mid = median(row.people);
      if (mid == null) return [];
      const r = around(mid);
      return [{ key: bandCount === DEFAULT_BANDS ? `jg:${band}` : `jg${bandCount}:${band}`, label: bandName(band), sub: tr("{0} punti", [row.groupLabel]), people: row.people, ...r, proposal: r }];
    });
  } else {
    proposed = rolesOf(people).flatMap((r) => {
      const s = marketOf.get(r.role);
      if (!s) return [];
      const range = { min: s.q1, mid: s.median, max: s.q3 };
      return [{ key: `mk:${r.role}`, label: r.role, sub: r.level, people: r.people, ...range, proposal: range }];
    });
  }
  const bands: StructureBand[] = proposed
    .map(({ proposal, ...b }) => {
      const o = overrides[b.key];
      void proposal;
      return o ? { ...b, ...o, manual: true } : { ...b, manual: false };
    })
    .sort((a, b) => b.mid - a.mid);

  return { bands, marketOf };
}
