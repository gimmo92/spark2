import type { CompanyProfileData, DemoAnswer, DemoRequest, Doc, User } from "@spark/core";
import type { PayAnalysisDoc } from "../store";
import { BENCHMARKS, CCNL_TABLES, PAY_ANALYSES, ROLE_LEVELS, ROLE_PROFILES, ROLE_WEIGHTS, SR_CYCLES, SR_HISTORY, SR_SHEETS } from "../module";
import { CompensationAnalysis } from "./analysis/CompensationAnalysis";
import { Employee, type TeaSalaryInput } from "./models/Employee";
import { benchmarkKey, cleanScope, familyId, fnv, profileScope, type BenchmarkDoc, type BenchmarkSearch, type BenchmarkStats, type RoleFamilyDoc } from "./benchmark";
import { libraryFor, type CcnlTableDoc } from "./ccnl";
import { jobAdsKey, type JobAd, type JobAdsResult } from "./jobAds";
import type { CompetitorResult } from "./competitors";
import { estimateScores, roleId, rolesOf, type RoleProfileDoc, type RoleWeightDoc } from "./roleWeights";
import { estimateLevel, type RoleLevelDoc } from "./leveling";
import { GENERIC_BAND, deriveBand, guide, type Cycle, type Sheet } from "./salaryReview";
import { newCycle, perimeterFrom, syncSheets } from "./salaryReviewData";

/** A role of the demo company, with what the AI features would have found about it. */
export interface DemoRole {
  role: string;
  /** Market median (RAL, full time). */
  market: number;
  synonyms: string[];
  description: string;
  skills: string[];
}

/** Stable 0..1 from a string. */
const rnd = (s: string) => (fnv(s) % 10000) / 10000;

let roles = new Map<string, DemoRole>();

const rangeOf = (median: number): BenchmarkStats => {
  const at = (k: number) => Math.round((median * k) / 100) * 100;
  return { min: at(0.82), q1: at(0.92), median: at(1), q3: at(1.11), max: at(1.26) };
};
const marketOf = (role: string) => roles.get(role)?.market ?? 28_000 + Math.round(rnd(role) * 30) * 1000;

const search = (role: string, scope: BenchmarkSearch["scope"], sector: string, more: Partial<BenchmarkSearch> = {}): BenchmarkSearch => ({
  id: `demo-${fnv(role).toString(36)}`,
  role,
  scope,
  sector,
  stats: rangeOf(marketOf(role)),
  createdAt: new Date().toISOString(),
  ...more,
});

/**
 * Compensation data of an invented company (demo mode): payroll, job grading, role profiles, market
 * benchmarks, CCNL minimums, and an open salary review cycle with the managers' sheets.
 */
export function demoCompensation(o: { users: User[]; payroll: TeaSalaryInput[]; roles: DemoRole[]; sector: string; profile: CompanyProfileData }): Record<string, Doc[]> {
  roles = new Map(o.roles.map((r) => [r.role, r]));
  const now = new Date().toISOString();
  const employees = o.payroll.map((p) => Employee.fromTeaRecord(p));
  const analysis: PayAnalysisDoc = {
    id: "pa-demo",
    name: `Dati retributivi ${now.slice(0, 4)}`,
    fileName: "retribuzioni.xlsx",
    createdAt: now,
    employeeCount: employees.length,
    snapshot: new CompensationAnalysis(employees).toSnapshot(),
  };

  const found = rolesOf(employees);
  const weights: RoleWeightDoc[] = found.map((r) => ({
    id: roleId(r.role),
    role: r.role,
    scores: estimateScores(r.role, r.people),
    source: "ai",
    confirmed: rnd(`ok${r.role}`) < 0.7,
    updatedAt: now,
  }));
  const levels: RoleLevelDoc[] = found.map((r) => ({
    id: roleId(r.role),
    role: r.role,
    ...estimateLevel(r),
    confidence: rnd(`lc${r.role}`) < 0.6 ? "alta" : "media",
    source: "ai",
    confirmed: rnd(`lv${r.role}`) < 0.6,
    updatedAt: now,
  }));
  const profiles: RoleProfileDoc[] = o.roles.map((r) => ({ id: roleId(r.role), role: r.role, description: r.description, skills: r.skills, source: "ai", updatedAt: now }));

  const scope = profileScope(o.profile);
  const benchmarks: (BenchmarkDoc | RoleFamilyDoc)[] = found.flatMap((r): (BenchmarkDoc | RoleFamilyDoc)[] => [
    { id: benchmarkKey(r, scope, o.sector), kind: "role", role: r.role, ...(r.level && { level: r.level }), ...(r.ccnl && { ccnl: r.ccnl }), scope, sector: o.sector, stats: rangeOf(marketOf(r.role)), source: "demo", fetchedAt: now },
    { id: familyId(r.role), kind: "family", role: r.role, titles: roles.get(r.role)?.synonyms ?? [], source: "auto", updatedAt: now },
  ]);

  const contracts = [...new Set(employees.map((e) => e.ccnl).filter((c): c is string => !!c))];
  const ccnl: CcnlTableDoc[] = contracts.flatMap((name) => {
    const t = libraryFor(name)[0];
    return t
      ? [{ id: `ccnl-${fnv(name).toString(36)}`, ccnl: name, source: t.source, validFrom: t.validFrom, expires: t.expires, mensilita: t.mensilita, classes: t.classes, rows: t.rows, note: t.note, source_kind: "libreria", updatedAt: now }]
      : [];
  });

  // salary review: one open cycle, some sheets already sent or approved
  const people = perimeterFrom(employees, o.users);
  const history = people
    .filter((p) => rnd(`raise${p.id}`) < 0.35)
    .map((p) => ({ id: p.id, pct: 2 + Math.round(rnd(`pct${p.id}`) * 4), date: `${Number(now.slice(0, 4)) - 1}-12-01`, amount: 0, cycleId: "sr-previous" }))
    .map((h) => ({ ...h, amount: Math.round(((people.find((p) => p.id === h.id)?.ral ?? 0) * h.pct) / 100) }));
  const titles = [...new Set(people.map((p) => p.role))];
  const draft = newCycle("sr-demo", `Salary review ${Number(now.slice(0, 4)) + 1}`, analysis.id, people);
  const cycle: Cycle = {
    ...draft,
    status: "open",
    bands: [
      ...draft.bands.filter((b) => b.id === GENERIC_BAND),
      ...titles.map((t, i) => ({ id: `b${i}`, name: t, roles: [t], min: 0, mid: 0, max: 0, ...deriveBand(people.filter((p) => p.role === t).map((p) => p.ral)) })),
    ],
  };
  const sheets = syncSheets(cycle, [], Object.fromEntries(history.map((h) => [h.id, { pct: h.pct, date: h.date }]))).map((s, i): Sheet => {
    const status = (["submitted", "approved", "draft"] as const)[i % 3]!;
    if (status === "draft") return s;
    const proposals = Object.fromEntries(
      s.rows.map((r) => {
        const g = guide(r.suggested, s.rules.threshold);
        return [r.id, { pct: r.newHire ? 0 : Math.round((g.lo + (g.hi - g.lo) * rnd(`prop${r.id}`)) * 2) / 2, oneOff: null, reason: "", status }];
      }),
    );
    return { ...s, status, proposals, submittedAt: now };
  });

  return {
    [PAY_ANALYSES]: [analysis],
    [ROLE_WEIGHTS]: weights,
    [ROLE_LEVELS]: levels,
    [ROLE_PROFILES]: profiles,
    [BENCHMARKS]: benchmarks,
    [CCNL_TABLES]: ccnl,
    [SR_CYCLES]: [cycle],
    [SR_SHEETS]: sheets,
    [SR_HISTORY]: history,
  };
}

const AD_COMPANIES = ["Officine Brianza", "Lombarda Componenti", "Tecnomeccanica Nord", "Gruppo Alvisi", "Fonderie Serio", "Meccanica Adda", "Idroval", "Automazioni Ticino"];
const AD_PLACES = ["Monza", "Milano", "Bergamo", "Lecco", "Brescia", "Como"];

const adsFor = (role: string): JobAd[] =>
  [0, 1, 2, 3, 4, 5].map((i) => {
    const mid = marketOf(role) * (0.9 + rnd(`${role}${i}`) * 0.2);
    const url = `https://example.com/annunci/${fnv(`${role}${i}`).toString(36)}`;
    return {
      title: i % 3 === 1 ? (roles.get(role)?.synonyms[0] ?? role) : role,
      company: AD_COMPANIES[fnv(`${role}${i}`) % AD_COMPANIES.length],
      location: AD_PLACES[i],
      source: "Annuncio di esempio",
      url,
      date: new Date(Date.now() - (3 + i * 4) * 86_400_000).toISOString().slice(0, 10),
      min: Math.round((mid * 0.94) / 500) * 500,
      max: Math.round((mid * 1.06) / 500) * 500,
      sector: "Metalmeccanico",
      contract: "Tempo indeterminato",
      schedule: "Full time",
    };
  });

const leftOut = new Map<string, string[]>();
let searches: BenchmarkSearch[] | null = null;

const COMPETITOR_JOBS: [string, string][] = [
  ["Operatore macchine CNC", "Produzione"],
  ["Manutentore meccanico", "Produzione"],
  ["Progettista meccanico", "Ricerca e sviluppo"],
  ["Tecnico controllo qualità", "Qualità"],
  ["Area sales manager", "Commerciale"],
  ["Addetto logistica", "Logistica"],
  ["Responsabile di produzione", "Produzione"],
  ["Impiegato contabilità", "Amministrazione"],
];

function competitors(sector: string): CompetitorResult {
  return {
    id: "competitors:demo",
    query: { sector, companies: AD_COMPANIES.slice(0, 3) },
    searchedAt: new Date().toISOString(),
    ads: AD_COMPANIES.slice(0, 6).flatMap((company, c) =>
      COMPETITOR_JOBS.filter((_, j) => rnd(`${company}${j}`) < 0.5).map(([title, area], j) => {
        const pay = 27_000 + Math.round(rnd(`${company}${title}`) * 24) * 1000;
        return {
          title,
          company,
          area,
          location: AD_PLACES[(c + j) % AD_PLACES.length],
          source: "Annuncio di esempio",
          url: `https://example.com/annunci/${fnv(`${company}${title}`).toString(36)}`,
          date: new Date(Date.now() - (2 + j * 5) * 86_400_000).toISOString().slice(0, 10),
          ...(rnd(`paid${company}${title}`) < 0.5 && { min: pay, max: pay + 4000 }),
        };
      }),
    ),
  };
}

/** /api/transparency/* in the demo: invented market figures and ads; the AI and upload routes aren't available. */
export function demoCompensationApi(r: DemoRequest, company: { sector: string; profile: CompanyProfileData }): DemoAnswer | undefined {
  const body = r.body;
  const scope = cleanScope(body.scope);
  const role = String(body.role ?? "").trim();
  switch (r.path.replace("/api/transparency/", "")) {
    case "benchmark": {
      const asked = (body.roles ?? []) as { role: string }[];
      return { body: { sector: company.sector, section: "C", source: "demo", roles: asked.map((x) => ({ role: x.role, stats: rangeOf(marketOf(x.role)) })) } };
    }
    case "leveling": {
      // rules in the browser (no AI in the demo)
      const asked = (body.roles ?? []) as { role: string; level?: string; qualification?: string; directReports?: number; indirectReports?: number }[];
      return { body: { roles: asked.map((x) => ({ role: x.role, ...estimateLevel(x), confidence: "media", reason: "" })) } };
    }
    case "market":
      // no customer companies in the demo: never invented counts
      return { body: { companies: 0, pays: 0, stats: null, reliability: null } };
    case "equivalents":
      return { body: { titles: roles.get(role)?.synonyms ?? [] } };
    case "job-ads": {
      const sector = typeof body.sector === "string" ? body.sector : undefined;
      const id = jobAdsKey(role, body.aliases as string[] | undefined, scope, sector);
      if (Array.isArray(body.excluded)) leftOut.set(id, body.excluded as string[]);
      const result: JobAdsResult = { id, role, ads: adsFor(role), excluded: leftOut.get(id) ?? [], searchedAt: new Date().toISOString() };
      return { body: { result } };
    }
    case "competitors":
      return { body: { result: competitors(String(body.sector ?? "") || company.sector) } };
    case "benchmark-search": {
      const base = profileScope(company.profile);
      searches ??= ["Operatore macchine CNC", "Area sales manager", "Buyer", "IT manager", "HR business partner"].map((x) => search(x, base, company.sector, { saved: true }));
      if (r.method === "GET") return { body: { searches: searches.filter((s) => s.saved), credits: null } };
      if (r.method === "PATCH") {
        searches = searches.map((s) => (s.id === body.id ? { ...s, saved: !!body.saved } : s));
        const s = searches.find((x) => x.id === body.id);
        return s ? { body: { search: s } } : { status: 404, body: { error: "missing" } };
      }
      if (body.examples) return { body: { examples: "ready" } };
      if (body.interest) return { body: { ok: true } };
      if (!role) return { status: 400, body: { error: "role" } };
      const text = (k: string) => (typeof body[k] === "string" && body[k] ? { [k]: body[k] as string } : {});
      const s = search(role, scope, String(body.sector ?? "") || company.sector, { ...text("level"), ...text("ccnl"), ...text("qualification"), saved: true });
      searches = [s, ...searches.filter((x) => x.id !== s.id)];
      return { body: { search: s } };
    }
  }
  return undefined;
}
