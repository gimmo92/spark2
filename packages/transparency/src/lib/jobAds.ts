import { cleanScope, fnv, type BenchmarkScope } from "./benchmark";

/** A job ad found online that states a gross pay for the role. */
export interface JobAd {
  title: string;
  company?: string;
  location?: string;
  /** Job board or company site the ad was found on. */
  source?: string;
  url: string;
  /** Publication date as the ad states it (free text, e.g. "2026-11-20" or "3 giorni fa"). */
  date?: string;
  /** Annual gross pay (RAL) stated by the ad: a range or a single value (min = max). */
  min: number;
  max: number;
  /** The ad stated a monthly gross pay, converted to annual (× 13). */
  monthly?: boolean;
}

/** One search of job ads for a role in a scope (server-only collection `_jobAds`, per company). */
export interface JobAdsResult {
  id: string;
  role: string;
  ads: JobAd[];
  /** Two or three sentences on what the ads offer (written with the search). */
  summary?: string;
  searchedAt: string;
}

/** Figures of the ads: midpoint of each ad's range; lowest / highest stated pay. */
export interface JobAdsStats {
  n: number;
  low: number;
  high: number;
  median: number;
}

const norm = (s?: string) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Cache key of a role's job ads in a scope: role, its titles, geography and seniority (sector and size don't filter ads). */
export function jobAdsKey(role: string, aliases: string[] | undefined, scope: BenchmarkScope) {
  const s = cleanScope(scope);
  const titles = [...new Set((aliases ?? []).map(norm).filter(Boolean))].sort().join(",");
  return `ads-${fnv([role, titles, s.area, s.region, s.city, s.seniority].map(norm).join("|")).toString(36)}`;
}

export function jobAdsStats(ads: JobAd[]): JobAdsStats | null {
  if (!ads.length) return null;
  const mids = ads.map((a) => (a.min + a.max) / 2).sort((a, b) => a - b);
  const m = mids.length / 2;
  const median = mids.length % 2 ? mids[Math.floor(m)]! : (mids[m - 1]! + mids[m]!) / 2;
  return { n: ads.length, low: Math.min(...ads.map((a) => a.min)), high: Math.max(...ads.map((a) => a.max)), median: Math.round(median) };
}
