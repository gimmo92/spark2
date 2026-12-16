/**
 * The three sources of job ads, as pure request builders and payload mappers (the functions do the
 * fetch). Every ad becomes a `Collected` record; the raw payload is kept as it came.
 */

export type SourceId = "theirstack" | "serp" | "apify";
export const SOURCES: SourceId[] = ["theirstack", "serp", "apify"];

export interface Collected {
  source: SourceId;
  sourceId: string;
  url?: string;
  title: string;
  company?: string;
  location?: string;
  text: string;
  publishedAt?: string;
  /** Pay fields the source gives in structure (TheirStack, some Apify actors, Google Jobs chips). */
  pay?: { min?: number; max?: number; currency?: string; period?: string; text?: string };
  /** What the source knows of the company (TheirStack). */
  companyInfo?: { employees?: number; revenueUsd?: number; industry?: string; agency?: boolean; domain?: string };
  /** The board the ad was published on, when the source is an aggregator. */
  via?: string;
  payload: unknown;
}

const str = (v: unknown, max = 20_000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const num = (v: unknown) => (v !== null && v !== "" && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined);
const isoDate = (v: unknown) => {
  const s = str(v, 40);
  if (!s) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};
/** "3 giorni fa", "2 days ago", "1 settimana fa", "oggi" → ISO date relative to `now`. */
export function relativeDate(v: unknown, now = new Date()): string | undefined {
  const s = String(v ?? "").toLowerCase();
  if (!s) return undefined;
  if (/oggi|today|ore fa|hours? ago|minut/.test(s)) return new Date(now).toISOString();
  if (/ieri|yesterday/.test(s)) return new Date(now.getTime() - 86_400_000).toISOString();
  const m = /(\d+)\+?\s*(giorn|day|settiman|week|mes|month)/.exec(s);
  if (!m) return isoDate(v);
  const n = Number(m[1]);
  const days = /settiman|week/.test(m[2]!) ? n * 7 : /mes|month/.test(m[2]!) ? n * 30 : n;
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

/** A title filter value usable by the sources (TheirStack refuses commas). */
const cleanTitle = (t: string) => t.replace(/,/g, " ").replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------- TheirStack (Job Search API)

export interface TheirStackQuery {
  titles: string[];
  exclude: string[];
  /** yyyy-mm-dd: only ads posted from this day (incremental collection). */
  since: string;
  limit: number;
  page: number;
  /** Only ads with a salary (filter on min_salary_usd ≥ 1). */
  onlyWithSalary: boolean;
}

export function theirStackRequest(q: TheirStackQuery, token: string) {
  return {
    url: "https://api.theirstack.com/v1/jobs/search",
    init: {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        job_country_code_or: ["IT"],
        job_title_or: q.titles.map(cleanTitle).filter(Boolean),
        ...(q.exclude.length && { job_title_not: q.exclude.map(cleanTitle).filter(Boolean) }),
        posted_at_gte: q.since,
        ...(q.onlyWithSalary && { min_salary_usd: 1 }),
        limit: Math.min(500, Math.max(1, q.limit)),
        page: q.page,
      }),
    },
  };
}

export function fromTheirStack(job: Record<string, unknown>): Collected | null {
  const id = job.id != null ? String(job.id) : undefined;
  const title = str(job.job_title, 300);
  if (!id || !title) return null;
  const co = (job.company_object ?? {}) as Record<string, unknown>;
  const loc = Array.isArray(job.locations) ? (job.locations[0] as Record<string, unknown> | undefined) : undefined;
  return {
    source: "theirstack",
    sourceId: id,
    url: str(job.final_url, 2000) ?? str(job.url, 2000) ?? str(job.source_url, 2000),
    title,
    company: str(co.name, 300) ?? str(job.company, 300),
    location: str(loc?.display_name, 200) ?? str(loc?.name, 200) ?? str(job.short_location, 200) ?? str(job.location, 200),
    text: str(job.description) ?? "",
    publishedAt: isoDate(job.date_posted) ?? isoDate(job.discovered_at),
    pay: {
      min: num(job.min_annual_salary) ?? num(job.min_salary),
      max: num(job.max_annual_salary) ?? num(job.max_salary),
      currency: str(job.salary_currency, 10),
      period: num(job.min_annual_salary) || num(job.max_annual_salary) ? "annuo" : str(job.salary_period, 20),
      text: str(job.salary_string, 200),
    },
    companyInfo: {
      employees: num(co.employee_count),
      revenueUsd: num(co.annual_revenue_usd),
      industry: str(co.industry, 120),
      agency: co.is_recruiting_agency === true ? true : undefined,
      domain: str(co.domain, 200),
    },
    payload: job,
  };
}

// ---------------------------------------------------------------- SerpApi (Google Jobs)

export function serpRequest(q: { query: string; location: string; nextPageToken?: string }, key: string) {
  const params = new URLSearchParams({
    engine: "google_jobs",
    q: q.query,
    location: q.location || "Italy",
    gl: "it",
    hl: "it",
    api_key: key,
    ...(q.nextPageToken && { next_page_token: q.nextPageToken }),
  });
  return `https://serpapi.com/search.json?${params}`;
}

export function fromSerp(job: Record<string, unknown>, now = new Date()): Collected | null {
  const title = str(job.title, 300);
  const id = str(job.job_id, 2000);
  if (!title || !id) return null;
  const ext = (job.detected_extensions ?? {}) as Record<string, unknown>;
  const apply = Array.isArray(job.apply_options) ? (job.apply_options as Record<string, unknown>[]) : [];
  // a company's career page beats the job boards
  const boards = /linkedin|indeed|infojobs|glassdoor|monster|jooble|talent\.com|bakeca|subito|helplavoro|trovit|kitjob|jobrapido/i;
  const direct = apply.find((o) => typeof o.link === "string" && !boards.test(o.link));
  const highlights = Array.isArray(job.job_highlights)
    ? (job.job_highlights as { title?: string; items?: string[] }[]).map((h) => [h.title, ...(h.items ?? [])].filter(Boolean).join("\n")).join("\n")
    : "";
  return {
    source: "serp",
    sourceId: id.slice(0, 500),
    url: str(direct?.link, 2000) ?? str(apply[0]?.link, 2000) ?? str(job.share_link, 2000),
    title,
    company: str(job.company_name, 300),
    location: str(job.location, 200),
    text: [str(job.description) ?? "", highlights].filter(Boolean).join("\n\n"),
    publishedAt: relativeDate(ext.posted_at, now),
    pay: { text: str(ext.salary, 200) },
    via: str(job.via, 120)?.replace(/^(tramite|via)\s+/i, ""),
    payload: job,
  };
}

// ---------------------------------------------------------------- Apify (actors configured by hand)

/** The first non-empty field among `keys` (dot paths allowed). */
function pick(item: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    const v = k.split(".").reduce<unknown>((o, p) => (o && typeof o === "object" ? (o as Record<string, unknown>)[p] : undefined), item);
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

/** Any actor's item (Indeed, LinkedIn, InfoJobs… scrapers name fields differently). */
export function fromApify(item: Record<string, unknown>, actor: string): Collected | null {
  const title = str(pick(item, ["title", "positionName", "jobTitle", "position", "name"]), 300);
  const url = str(pick(item, ["url", "jobUrl", "link", "applyUrl", "externalApplyLink", "jobLink"]), 2000);
  const id = str(String(pick(item, ["id", "jobId", "positionId", "jobKey", "key"]) ?? ""), 500) ?? url;
  if (!title || !id) return null;
  const salary = pick(item, ["salary", "salaryText", "salaryInfo", "salaryRange", "baseSalary", "compensation"]);
  const salaryText = Array.isArray(salary) ? salary.join(" – ") : typeof salary === "object" && salary ? JSON.stringify(salary) : str(salary, 200);
  const company = pick(item, ["company", "companyName", "company.name", "employer", "hiringOrganization.name"]);
  return {
    source: "apify",
    sourceId: `${actor}:${id}`.slice(0, 500),
    url,
    title,
    company: typeof company === "string" ? company.trim().slice(0, 300) : undefined,
    location: str(pick(item, ["location", "jobLocation", "place", "city", "formattedLocation"]), 200),
    text: str(pick(item, ["description", "descriptionText", "jobDescription", "descriptionHTML", "text"])) ?? "",
    publishedAt:
      isoDate(pick(item, ["postingDateParsed", "postedAt", "publishedAt", "datePosted", "postedDate", "date"])) ??
      relativeDate(pick(item, ["postedAgo", "posted", "age"])),
    pay: { text: salaryText, min: num(pick(item, ["salaryMin", "minSalary"])), max: num(pick(item, ["salaryMax", "maxSalary"])) },
    payload: item,
  };
}

/** Actor input of a search role: placeholders {query} {location} {maxItems} {since} replaced in strings. */
export function apifyInput(template: unknown, vars: Record<string, string | number>): unknown {
  if (typeof template === "string") {
    const whole = /^\{(\w+)\}$/.exec(template);
    if (whole && whole[1]! in vars) return vars[whole[1]!];
    return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  }
  if (Array.isArray(template)) return template.map((t) => apifyInput(t, vars));
  if (template && typeof template === "object") return Object.fromEntries(Object.entries(template).map(([k, v]) => [k, apifyInput(v, vars)]));
  return template;
}

export function apifyRunRequest(actor: string, input: unknown, token: string, webhookUrl: string) {
  const webhooks = [{ eventTypes: ["ACTOR.RUN.SUCCEEDED", "ACTOR.RUN.FAILED", "ACTOR.RUN.ABORTED", "ACTOR.RUN.TIMED_OUT"], requestUrl: webhookUrl }];
  const b64 = btoa(JSON.stringify(webhooks));
  return {
    url: `https://api.apify.com/v2/actors/${encodeURIComponent(actor.replace("/", "~"))}/runs?webhooks=${encodeURIComponent(b64)}`,
    init: { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(input ?? {}) },
  };
}

/** Constant-time comparison of two secrets. */
export function sameSecret(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** The ad again from its stored payload (the normaliser reads the text from here, nothing else is kept). */
export function fromRaw(source: string, sourceId: string, payload: unknown): Collected | null {
  const p = (payload ?? {}) as Record<string, unknown>;
  if (source === "theirstack") return fromTheirStack(p);
  if (source === "serp") return fromSerp(p);
  if (source === "apify") return fromApify(p, sourceId.split(":")[0] ?? "apify");
  return null;
}

/** Titles to leave out (stage, academy…): any excluded word in the title. */
export function excluded(title: string, words: string[]): boolean {
  const t = ` ${title.toLowerCase().replace(/[^a-zà-ù0-9]+/g, " ")} `;
  return words.some((w) => w.trim() && t.includes(` ${w.toLowerCase().trim()} `));
}
