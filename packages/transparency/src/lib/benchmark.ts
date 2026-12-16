import { REGIONS, type CompanyProfileData, type Doc } from "@spark/core";

/** Estimated market range of a role, annual gross EUR, full time. */
export interface BenchmarkStats {
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
}

export const AREAS = [
  { id: "italia", label: "Tutta Italia" },
  { id: "nord-ovest", label: "Nord-Ovest" },
  { id: "nord-est", label: "Nord-Est" },
  { id: "centro", label: "Centro" },
  { id: "sud-isole", label: "Sud e Isole" },
  { id: "regione", label: "Una regione" },
] as const;
export type Area = (typeof AREAS)[number]["id"];

export { REGIONS };

export const SIZES = [
  { id: "", label: "Qualsiasi dimensione" },
  { id: "micro", label: "Micro (meno di 10 dipendenti)" },
  { id: "piccola", label: "Piccola (10–49)" },
  { id: "media", label: "Media (50–249)" },
  { id: "grande", label: "Grande (250 e oltre)" },
] as const;
export type Size = (typeof SIZES)[number]["id"];

export const SENIORITIES = [
  { id: "auto", label: "Dal livello CCNL" },
  { id: "junior", label: "Junior (0–3 anni)" },
  { id: "intermedio", label: "Intermedio (3–8 anni)" },
  { id: "senior", label: "Senior (oltre 8 anni)" },
] as const;
export type Seniority = (typeof SENIORITIES)[number]["id"];

/** How fine-grained the estimate is: where, which kind of company, which seniority. */
export interface BenchmarkScope {
  area: Area;
  region?: string;
  city?: string;
  size: Size;
  /** Compare with every sector instead of the company's own (default false). */
  allSectors?: boolean;
  seniority: Seniority;
}

export const DEFAULT_SCOPE: BenchmarkScope = { area: "italia", size: "", seniority: "auto" };

/** Default scope of a company from its profile (welcome wizard / Modifica azienda): its region, city and size. */
export function profileScope(p: CompanyProfileData | undefined): BenchmarkScope {
  return cleanScope({
    area: p?.region ? "regione" : "italia",
    region: p?.region,
    city: p?.city,
    size: p?.size ?? "",
    seniority: "auto",
  });
}

const label = <T extends { id: string; label: string }>(list: readonly T[], id: string) => list.find((x) => x.id === id)?.label ?? id;

/** Valid scope from untrusted input (request body, old records). */
export function cleanScope(v: unknown): BenchmarkScope {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  const area = AREAS.some((a) => a.id === o.area) ? (o.area as Area) : "italia";
  const region = area === "regione" && REGIONS.includes(str(o.region, 40)) ? str(o.region, 40) : undefined;
  return {
    area: area === "regione" && !region ? "italia" : area,
    ...(region && { region }),
    ...(region && str(o.city, 40) && { city: str(o.city, 40) }),
    size: SIZES.some((s) => s.id === o.size) ? (o.size as Size) : "",
    ...(o.allSectors === true && { allSectors: true }),
    seniority: SENIORITIES.some((s) => s.id === o.seniority) ? (o.seniority as Seniority) : "auto",
  };
}

/** Where: "Tutta Italia", "Nord-Est", "Lombardia · Milano". */
export const geoLabel = (s: BenchmarkScope) => (s.area === "regione" ? [s.region, s.city].filter(Boolean).join(" · ") : label(AREAS, s.area));

/** Effective sector value meaning "every sector". */
export const ALL_SECTORS = "*";

/**
 * Sector of a comparison: every sector when the scope asks for it, else the company's (La mia azienda →
 * Modifica azienda), else the one recognised from the analysis' roles (undefined = not known yet).
 */
export const effectiveSector = (scope: BenchmarkScope, company?: string, recognised?: string) =>
  scope.allSectors ? ALL_SECTORS : company?.trim() || recognised || undefined;

/** Short description of a scope with its effective sector (Italian; translated where rendered piece by piece). */
export function scopeParts(s: BenchmarkScope, sector?: string): string[] {
  return [geoLabel(s), s.size ? label(SIZES, s.size) : "", sector === ALL_SECTORS ? "Tutti i settori" : (sector ?? ""), s.seniority !== "auto" ? label(SENIORITIES, s.seniority) : ""].filter(Boolean);
}

export const sameScope = (a: BenchmarkScope, b: BenchmarkScope) => JSON.stringify(cleanScope(a)) === JSON.stringify(cleanScope(b));

/**
 * Saved market benchmark (collection `benchmarks`): one record per role + level + contract + scope +
 * sector, shared by every analysis of the company, so the same role always shows the same figures.
 */
export interface BenchmarkDoc extends Doc {
  kind?: "role";
  role: string;
  level?: string;
  ccnl?: string;
  scope: BenchmarkScope;
  /** Sector used: the scope's, or the one recognised from the analysis' roles. */
  sector?: string;
  /** Compared by family + standard level instead of the job title. */
  std?: StdLevel;
  stats: BenchmarkStats | null;
  /** Eurostat occupation group (ISCO, "OC2"…) and ATECO section the estimate used (Eurostat reference). */
  isco?: string;
  section?: string;
  /** INPS qualifica the estimate assumed (used for the INPS reference when the role has none). */
  inpsQualifica?: string;
  /** Internal: what computed the figures (not shown). */
  source: string;
  fetchedAt: string;
  fetchedBy?: string;
}

/**
 * Titles counted as the same job as a role (collection `benchmarks`, id `family:<title>`): proposed
 * automatically once and stored, so the same role always gets the same set; a person can change it
 * and save it ("manuale").
 */
export interface RoleFamilyDoc extends Doc {
  kind: "family";
  role: string;
  /** Equivalent titles, without the role itself, sorted. */
  titles: string[];
  source: "auto" | "manuale";
  updatedAt: string;
  updatedBy?: string;
}

export const familyId = (role: string) => `family:${norm(role)}`;

/** Sector recognised from an analysis' roles (same collection, id `sector:<analysisId>`). */
export interface AnalysisSectorDoc extends Doc {
  kind: "sector";
  analysisId: string;
  sector: string;
}

const norm = (s?: string) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** FNV-1a 32-bit: stable short hash of a string. */
export function fnv(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Family + standard level a comparison is made at ("Confronta per livello"). */
export interface StdLevel {
  family: string;
  level: string;
}

/** Cache key of a role's benchmark in a scope with an effective sector (and standard level, when compared by level). */
export function benchmarkKey(r: { role: string; level?: string; ccnl?: string; aliases?: string[]; std?: StdLevel }, scope: BenchmarkScope, sector?: string) {
  const s = cleanScope(scope);
  const aliases = [...new Set((r.aliases ?? []).map(norm).filter(Boolean))].sort().join(",");
  const parts = [r.role, r.level, r.ccnl, sector, s.area, s.region, s.city, s.size, s.seniority, ...(aliases ? [`aka:${aliases}`] : []), ...(r.std ? [`std:${r.std.family}|${r.std.level}`] : [])].map(norm);
  return `bm-${fnv(parts.join("|")).toString(36)}-${norm(r.role).replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`;
}

/**
 * Roles without market coverage: about 8% of role titles, always the same ones (stable hash of the
 * title), shown as "not enough data" and never computed.
 */
export const uncovered = (role: string) => fnv(`cov|${norm(role)}`) % 100 < 8;

/** Where a pay sits in the market range. */
export type MarketBand = "sotto" | "q1" | "q3" | "sopra";
export const marketBand = (pay: number, s: BenchmarkStats): MarketBand => (pay < s.q1 ? "sotto" : pay < s.median ? "q1" : pay <= s.q3 ? "q3" : "sopra");

/**
 * A role searched by hand on the Benchmarks page (any title, not only the uploaded roles). Stored by
 * the server only (collection `benchmarkSearches`, not served by /api/data).
 */
export interface BenchmarkSearch {
  id: string;
  role: string;
  level?: string;
  ccnl?: string;
  qualification?: string;
  scope: BenchmarkScope;
  sector?: string;
  /** The sector typed in the search (not the one recognised): also narrows the job ads. */
  sectorAsked?: string;
  /** Compared by family + standard level ("Confronta per livello"). */
  std?: StdLevel;
  stats: BenchmarkStats;
  /** Eurostat occupation group (ISCO, "OC2"…) and ATECO section the estimate used (Eurostat reference). */
  isco?: string;
  section?: string;
  /** INPS qualifica the estimate assumed (used for the INPS reference when none was given). */
  inpsQualifica?: string;
  createdAt: string;
  createdBy?: string;
  /** Last time Spark staff estimated it again (Ricalcola). */
  recomputedAt?: string;
  /** Example given by Spark for the company's sector (free plan). */
  example?: boolean;
  /** Kept in the company's list ("Salva"); unsaved results are only shown once. */
  saved?: boolean;
  /** The company's own pay for the role, given with "Guadagna crediti" (compared on the role page). */
  own?: { pay: number; people?: number; variable?: number };
}

/** Benchmark search credits of a company (free plan): null = unlimited. */
export interface BenchmarkCredits {
  total: number;
  used: number;
  left: number;
  /** Spark staff: searches don't spend credits. */
  unlimited?: boolean;
}

/** Qualifications offered in the search form. */
export const QUALIFICATIONS = ["Dirigente", "Quadro", "Impiegato", "Operaio", "Apprendista"];

/** What the model sees about a role: no names, no company pay. */
export interface BenchmarkInput {
  role: string;
  /** Other titles of the same job (Ruoli inclusi nel confronto). */
  aliases?: string[];
  level?: string;
  ccnl?: string;
  qualification?: string;
  /** Compare at this family + standard level (the title is only a hint). */
  std?: StdLevel;
}

/** Five figures in increasing order, rounded to 100 €, within a plausible range; null if unusable. */
export function cleanStats(v: Partial<Record<keyof BenchmarkStats, unknown>>): BenchmarkStats | null {
  const nums = [v.min, v.q1, v.median, v.q3, v.max].map((x) => Number(x));
  if (nums.some((n) => !Number.isFinite(n) || n < 8_000 || n > 1_000_000)) return null;
  const [min, q1, median, q3, max] = nums.sort((a, b) => a - b).map((n) => Math.round(n / 100) * 100) as [number, number, number, number, number];
  return { min, q1, median, q3, max };
}
