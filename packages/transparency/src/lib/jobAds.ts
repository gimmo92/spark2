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
  /** Details read from the ad (Claude infers sector, seniority, contract and experience from its text). */
  sector?: string;
  seniority?: string;
  contract?: string;
  /** Working hours as stated (full time, part time…). */
  schedule?: string;
  /** Experience required, as the ad states it ("3-5 anni"). */
  experience?: string;
}

/** Ad details as the model returns them (Italian keys), written onto a `JobAd`. */
export function adDetails(d: { settore?: string; seniority?: string; contratto?: string; esperienza?: string }): Partial<JobAd> {
  const v = (s: string | undefined, max = 60) => s?.trim().slice(0, max) || undefined;
  const out: Partial<JobAd> = { sector: v(d.settore), seniority: v(d.seniority, 30), contract: v(d.contratto), experience: v(d.esperienza) };
  return Object.fromEntries(Object.entries(out).filter(([, x]) => x)) as Partial<JobAd>;
}

/** One search of job ads for a role in a scope (server-only collection `_jobAds`, per company). */
export interface JobAdsResult {
  id: string;
  role: string;
  ads: JobAd[];
  /** URLs of the ads HR left out of the analysis (figures and charts). */
  excluded?: string[];
  /** Where the ads come from: Google Jobs (SerpApi) or Claude's web search. */
  engine?: "google-jobs" | "web";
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

/** Cache key of a role's job ads in a scope: role, its titles, geography, seniority and the sector asked (size doesn't filter ads). */
export function jobAdsKey(role: string, aliases: string[] | undefined, scope: BenchmarkScope, sector?: string) {
  const s = cleanScope(scope);
  const titles = [...new Set((aliases ?? []).map(norm).filter(Boolean))].sort().join(",");
  return `ads-${fnv([role, titles, s.area, s.region, s.city, s.seniority, ...(sector ? [`sector:${sector}`] : [])].map(norm).join("|")).toString(36)}`;
}

export function jobAdsStats(ads: JobAd[]): JobAdsStats | null {
  if (!ads.length) return null;
  const mids = ads.map((a) => (a.min + a.max) / 2).sort((a, b) => a - b);
  const m = mids.length / 2;
  const median = mids.length % 2 ? mids[Math.floor(m)]! : (mids[m - 1]! + mids[m]!) / 2;
  return { n: ads.length, low: Math.min(...ads.map((a) => a.min)), high: Math.max(...ads.map((a) => a.max)), median: Math.round(median) };
}

/** "Dati Spark" estimate while customers' pays are too few: a median ± 10% (owner, 2026-12-11 / 2026-12-16), rounded to 100 €. */
export const sparkRange = (median: number) => ({ low: Math.round((median * 0.9) / 100) * 100, high: Math.round((median * 1.1) / 100) * 100 });

/** "35.000" / "35,5" / "35k" / "2.500,50" → number (Italian or English separators). */
function amount(raw: string, suffix?: string) {
  let s = raw.trim();
  const k = /^(k|mila)$/i.test(suffix ?? "");
  if (/^\d{1,3}([.,]\d{3})+([.,]\d{1,2})?$/.test(s)) {
    // thousands separators, optional decimals
    const dec = s.match(/[.,](\d{1,2})$/);
    s = (dec ? s.slice(0, -dec[0].length) : s).replace(/[.,]/g, "") + (dec ? `.${dec[1]}` : "");
  } else s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? (k ? n * 1000 : n) : NaN;
}

/**
 * Annual gross pay stated in a job ad's salary text ("35.000–40.000 € all'anno", "2.000 € al mese",
 * "RAL 30-35k", "54,770.35–67,093.68 a year"). Monthly = × 13. Net, hourly, daily and weekly pay and
 * texts without a clear period (unless clearly annual figures) give null.
 */
export function parseSalary(text: string): { min: number; max: number; monthly?: boolean } | null {
  const t = text.toLowerCase();
  if (/nett[oi]|net\b/.test(t)) return null;
  if (/\b(all'ora|l'ora|orari|ora|hour|hourly|giorn|day|settiman|week)\b/.test(t)) return null;
  const matches = [...t.matchAll(/(\d[\d.,]*)\s*(k|mila)?/g)];
  // "30-35k": the thousands suffix applies to the whole range
  const thousands = matches.some((m) => m[2]);
  const nums = matches.map((m) => amount(m[1]!, m[2])).map((n) => (thousands && n < 1000 ? n * 1000 : n)).filter((n) => n >= 500);
  if (!nums.length) return null;
  const lo = Math.min(...nums.slice(0, 2));
  const hi = Math.max(...nums.slice(0, 2));
  const monthly = /mes|mensil|month/.test(t);
  const annual = /anno|annu|year|ral\b/.test(t);
  if (monthly && !annual) return lo >= 800 && hi <= 15000 ? { min: Math.round(lo * 13), max: Math.round(hi * 13), monthly: true } : null;
  if (annual || lo >= 15000) return lo >= 10000 && hi <= 400000 ? { min: Math.round(lo), max: Math.round(hi) } : null;
  return null;
}
