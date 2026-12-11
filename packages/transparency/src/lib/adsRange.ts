import type { BenchmarkStats } from "./benchmark";
import { libraryMinimum } from "./ccnl";
import { jobAdsStats, type JobAd } from "./jobAds";

/** Ads needed before they set the level of a searched role's range. */
export const MIN_ADS = 3;

/**
 * Range of a searched role brought to the market's level (owner, 2026-12-11: estimates far above the
 * job ads): the estimate's spread around the ads' median, never below the CCNL minimum.
 */
export function adsRange(s: BenchmarkStats, ads: JobAd[], ccnl?: string, level?: string): BenchmarkStats {
  const st = jobAdsStats(ads);
  if (!st || st.n < MIN_ADS || !s.median) return s;
  const floor = libraryMinimum(ccnl, level)?.annual ?? 0;
  const at = (n: number) => Math.max(Math.round((n * st.median) / s.median / 100) * 100, floor);
  return { min: at(s.min), q1: at(s.q1), median: at(s.median), q3: at(s.q3), max: at(s.max) };
}
