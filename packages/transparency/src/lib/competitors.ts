import { fnv } from "./benchmark";

/** A job ad of a company of the sector (pay optional: who is hiring matters even without it). */
export interface CompetitorAd {
  title: string;
  company: string;
  location?: string;
  /** Job board or company site the ad was found on. */
  source?: string;
  url: string;
  date?: string;
  /** Annual gross pay stated by the ad, when it states one. */
  min?: number;
  max?: number;
  /** Business function of the job (Produzione, Qualità, Commerciale…). */
  area?: string;
  seniority?: string;
  contract?: string;
  experience?: string;
}

/** What the company asked: the sector, optionally competitors by name, a role, a region. */
export interface CompetitorQuery {
  sector: string;
  companies: string[];
  role?: string;
  region?: string;
}

/** One competitor search (server-only collection `_jobAds`, id `competitors:<hash>`). */
export interface CompetitorResult {
  id: string;
  query: CompetitorQuery;
  ads: CompetitorAd[];
  searchedAt: string;
}

export function cleanCompetitorQuery(o: unknown): CompetitorQuery | null {
  const r = (o ?? {}) as Record<string, unknown>;
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const sector = s(r.sector, 80);
  if (!sector) return null;
  const companies = (Array.isArray(r.companies) ? r.companies : [])
    .map((c) => s(c, 80))
    .filter(Boolean)
    .filter((c, i, all) => all.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i)
    .slice(0, 10);
  return { sector, companies, ...(s(r.role, 120) && { role: s(r.role, 120) }), ...(s(r.region, 40) && { region: s(r.region, 40) }) };
}

export const competitorKey = (q: CompetitorQuery) =>
  `competitors:${fnv([q.sector, ...q.companies.map((c) => c.toLowerCase()).sort(), q.role ?? "", q.region ?? ""].join("|").toLowerCase())}`;
