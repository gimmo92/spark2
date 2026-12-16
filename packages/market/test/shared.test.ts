import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { JOB_FAMILIES as APP_FAMILIES } from "../../transparency/src/lib/leveling";
import { CRITERIA as APP_CRITERIA, bandOf, roleScore } from "../../transparency/src/lib/roleWeights";
import { roleKey as appRoleKey } from "../../transparency/src/lib/orgStructure";
import { MACRO_AREAS as APP_MACRO } from "../../transparency/src/lib/inps";
import { CRITERIA, JOB_FAMILIES, levelOf, points, roleKey, LEVELS } from "../supabase/functions/_shared/taxonomy.ts";
import { MACRO_AREAS, PROVINCES, provinceOf } from "../supabase/functions/_shared/geo.ts";
import { annualPay, hasPaySignal } from "../supabase/functions/_shared/salary.ts";
import { apifyInput, fromApify, fromSerp, fromTheirStack, relativeDate, sameSecret, theirStackRequest } from "../supabase/functions/_shared/sources.ts";
import { companyKey, postingKeys } from "../supabase/functions/_shared/text.ts";
import { ANSWER_SCHEMA, toPosting, type Answer } from "../supabase/functions/_shared/normalize.ts";

describe("same scales as the app", () => {
  it("families, criteria, macro-areas", () => {
    expect([...JOB_FAMILIES]).toEqual([...APP_FAMILIES]);
    expect(CRITERIA.map(({ id, weight, hint }) => ({ id, weight, hint }))).toEqual(APP_CRITERIA.map(({ id, weight, hint }) => ({ id, weight, hint })));
    expect(MACRO_AREAS).toEqual(APP_MACRO);
  });
  it("points and levels = job grading total and its 10-point band", () => {
    const s = { competenze: 7, responsabilita: 5, impegno: 6, condizioni: 3 };
    expect(points(s)).toBe(roleScore(s));
    for (let p = 10; p <= 100; p++) expect(levelOf(p)).toBe(`L${bandOf(p) + 1}`);
    expect(levelOf(10)).toBe("L1");
    expect(levelOf(55)).toBe("L6");
    expect(levelOf(100)).toBe("L10");
    expect(LEVELS).toHaveLength(10);
  });
  it("roleKey", () => {
    for (const t of ["Sviluppatrice Java Senior", "Senior Java Developer", "Responsabile Amministrativo", "Addetta  paghe"]) expect(roleKey(t)).toBe(appRoleKey(t));
  });
  it("provinces match the seed of market.provinces", () => {
    const seed = readFileSync(fileURLToPath(new URL("../supabase/migrations/20261215000001_market_schema.sql", import.meta.url)), "utf8");
    const rows = [...seed.matchAll(/\('([A-Z]{2})','((?:[^']|'')+)','((?:[^']|'')+)'\)/g)].map((m) => [m[1], m[2]!.replace(/''/g, "'"), m[3]!.replace(/''/g, "'")]);
    expect(rows).toEqual(PROVINCES);
    expect(provinceOf("milano")).toEqual({ sigla: "MI", name: "Milano", region: "Lombardia" });
    expect(provinceOf("Forli Cesena")?.sigla).toBe("FC");
    expect(provinceOf("mb")?.region).toBe("Lombardia");
    expect(provinceOf("Atlantide")).toBeUndefined();
  });
});

describe("pay signal", () => {
  it("finds amounts near pay words or currency", () => {
    expect(hasPaySignal("Offriamo RAL 35.000 - 40.000 € in base all'esperienza")).toBe(true);
    expect(hasPaySignal("Retribuzione: 1.800 euro netti mensili")).toBe(true);
    expect(hasPaySignal("stipendio 32k + benefit")).toBe(true);
    expect(hasPaySignal("Azienda fondata nel 1985, 2000 dipendenti, sede a Milano")).toBe(false);
    expect(hasPaySignal("Cerchiamo uno sviluppatore Java")).toBe(false);
    expect(hasPaySignal("", { min: 30000 })).toBe(true);
  });
});

describe("annual pay", () => {
  const base = { min: null, max: null, period: "annuo" as const, basis: "lordo" as const, months: null, weeklyHours: null, partTime: false, partTimePct: null };
  it("annual gross range", () => {
    expect(annualPay({ ...base, min: 35_000, max: 40_000 })).toMatchObject({ ok: true, min: 35_000, max: 40_000, mid: 37_500, monthsAssumed: false });
  });
  it("monthly × 13 assumed, or × 14 when stated", () => {
    expect(annualPay({ ...base, period: "mensile", min: 2_000, max: 2_000 })).toMatchObject({ ok: true, min: 26_000, monthsAssumed: true });
    expect(annualPay({ ...base, period: "mensile", min: 2_000, max: 2_000, months: 14 })).toMatchObject({ ok: true, min: 28_000, monthsAssumed: false });
  });
  it("hourly × contractual hours", () => {
    expect(annualPay({ ...base, period: "orario", min: 12, max: 12, weeklyHours: 40 })).toMatchObject({ ok: true, min: Math.round((12 * 40 * 52 * 13) / 12 / 10) * 10 });
  });
  it("part-time to full time only with the share", () => {
    expect(annualPay({ ...base, min: 15_000, max: 15_000, partTime: true, partTimePct: 50 })).toMatchObject({ ok: true, min: 30_000 });
    expect(annualPay({ ...base, min: 15_000, max: 15_000, partTime: true })).toMatchObject({ ok: false, reason: "part_time_senza_percentuale" });
  });
  it("refuses net, daily rates, absurd amounts", () => {
    expect(annualPay({ ...base, min: 1_500, max: 1_500, period: "mensile", basis: "netto" }).reason).toBe("netto");
    expect(annualPay({ ...base, min: 300, max: 400, period: "giornaliero" }).reason).toBe("tariffa_giornaliera");
    expect(annualPay({ ...base, min: 350_000, max: 400_000 }).reason).toBe("sopra_300k");
    expect(annualPay({ ...base, min: 600, max: 700, period: "mensile" }).reason).toBe("importo_assurdo");
    expect(annualPay({ ...base, min: 2_500, max: 2_500 }).reason).toBe("importo_incoerente");
    expect(annualPay(base).reason).toBe("senza_ral");
  });
  it("guesses the period from the amount when not stated", () => {
    const r = annualPay({ ...base, period: "non_indicato", min: 1_700, max: 1_900 });
    expect(r).toMatchObject({ ok: true, min: 22_100, max: 24_700 });
    expect(r.issues.join(" ")).toMatch(/periodo dedotto/);
  });
});

describe("sources", () => {
  it("TheirStack request and job", () => {
    const r = theirStackRequest({ titles: ["Sviluppatore Java, senior"], exclude: ["stage"], since: "2026-12-14", limit: 1000, page: 0, onlyWithSalary: true }, "tok");
    const body = JSON.parse(r.init.body);
    expect(body).toEqual({ job_country_code_or: ["IT"], job_title_or: ["Sviluppatore Java senior"], job_title_not: ["stage"], posted_at_gte: "2026-12-14", min_salary_usd: 1, limit: 500, page: 0 });
    const c = fromTheirStack({
      id: 42,
      job_title: "Java Developer",
      final_url: "https://acme.it/jobs/1",
      date_posted: "2026-12-14",
      description: "RAL 40k",
      min_annual_salary: 38000,
      max_annual_salary: 42000,
      salary_currency: "EUR",
      locations: [{ display_name: "Milano, Lombardia, Italia" }],
      company_object: { name: "Acme S.r.l.", employee_count: 320, annual_revenue_usd: 5e7, is_recruiting_agency: false },
    });
    expect(c).toMatchObject({ sourceId: "42", title: "Java Developer", company: "Acme S.r.l.", location: "Milano, Lombardia, Italia", pay: { min: 38000, max: 42000 }, companyInfo: { employees: 320 } });
  });
  it("Google Jobs job prefers the career page", () => {
    const c = fromSerp(
      {
        job_id: "abc",
        title: "Data Analyst",
        company_name: "Beta SpA",
        location: "Torino",
        via: "tramite LinkedIn",
        description: "…",
        detected_extensions: { posted_at: "3 giorni fa", salary: "30.000–35.000 € all'anno" },
        apply_options: [{ link: "https://www.linkedin.com/jobs/1" }, { link: "https://careers.beta.it/1" }],
      },
      new Date("2026-12-15T12:00:00Z"),
    );
    expect(c).toMatchObject({ url: "https://careers.beta.it/1", via: "LinkedIn", publishedAt: "2026-12-12T12:00:00.000Z", pay: { text: "30.000–35.000 € all'anno" } });
  });
  it("any Apify actor's item", () => {
    expect(fromApify({ positionName: "Sistemista", company: "Gamma", url: "https://it.indeed.com/x", salary: "€ 1.800 al mese", postingDateParsed: "2026-12-10T00:00:00Z", description: "x" }, "misceres~indeed-scraper")).toMatchObject({
      sourceId: "misceres~indeed-scraper:https://it.indeed.com/x",
      title: "Sistemista",
      pay: { text: "€ 1.800 al mese" },
    });
    expect(apifyInput({ position: "{query}", maxItems: "{maxItems}", location: "{location}, Italia" }, { query: "DevOps", maxItems: 50, location: "Milano" })).toEqual({
      position: "DevOps",
      maxItems: 50,
      location: "Milano, Italia",
    });
  });
  it("relative dates and secrets", () => {
    const now = new Date("2026-12-15T00:00:00Z");
    expect(relativeDate("2 settimane fa", now)).toBe("2026-12-01T00:00:00.000Z");
    expect(relativeDate("1 day ago", now)).toBe("2026-12-14T00:00:00.000Z");
    expect(sameSecret("abc", "abc")).toBe(true);
    expect(sameSecret("abc", "abd")).toBe(false);
    expect(sameSecret("", "")).toBe(false);
  });
});

describe("dedup keys", () => {
  it("same ad with different casing, legal form, links = same keys", async () => {
    const a = await postingKeys({ title: "Sviluppatore Java", company: "Rossi S.p.A.", city: "Milano", text: "<p>Cerchiamo uno sviluppatore. Info: hr@rossi.it https://rossi.it</p>" });
    const b = await postingKeys({ title: "SVILUPPATORE JAVA", company: "Rossi spa", city: "milano", text: "Cerchiamo uno sviluppatore. Info:" });
    expect(a).toEqual(b);
    expect(companyKey("Gruppo Bianchi Italia S.r.l.")).toBe("bianchi");
  });
});

const answer = (over: Partial<Answer> = {}): Answer => ({
  titolo_originale: "Java Developer",
  ruolo_id: "java-developer",
  ruolo_proposto: null,
  famiglia: "IT",
  seniority: "mid",
  criteri: { competenze: 7, responsabilita: 4, impegno: 6, condizioni: 2 },
  punti_min: 48,
  punti_max: 54,
  confidenza_livello: 0.8,
  motivazione_livello: "Professional autonomo, 3-5 anni.",
  retribuzione: { presente: true, importo_min: 32_000, importo_max: 38_000, periodo: "annuo", base: "lordo", mensilita: null, ore_settimanali: null, part_time: false, percentuale_part_time: null, testo: "RAL 32-38k" },
  cosa_include: "fisso",
  benefit: ["buoni_pasto", "smart_working"],
  ccnl: "Metalmeccanico",
  livello_ccnl: "C3",
  contratto: "indeterminato",
  azienda: "Acme",
  partita_iva: "IT 01234567890",
  agenzia_somministrazione: false,
  head_hunter: false,
  provincia: "MI",
  comune: "Milano",
  modalita: "ibrido",
  settore_ateco: "K",
  segnali: { anni_esperienza: 3, persone_gestite: null, budget_gestito: null, riporta_a: null, titolo_studio: null, lingue: ["inglese"], autonomia: null },
  competenze: ["Java", "Spring"],
  confidenza: 0.9,
  problemi: [],
  ...over,
});
const ROLES = new Set(["java-developer"]);

describe("normalisation answer → posting", () => {
  it("valid ad", () => {
    const p = toPosting(answer(), ROLES);
    expect(p).toMatchObject({
      status: "ok",
      role_id: "java-developer",
      points: 51,
      points_min: 48,
      points_max: 54,
      level: "L6",
      level_min: "L6",
      level_max: "L6",
      ral_mid: 35_000,
      ccnl_min_annual: Math.round(1931.64 * 13),
      vat: "01234567890",
      province: "MI",
      region: "Lombardia",
      ateco_section: "K",
    });
  });
  it("range of levels when unsure", () => {
    const p = toPosting(answer({ punti_min: 31, punti_max: 55, confidenza_livello: 0.3 }), ROLES);
    expect([p.level, p.level_min, p.level_max]).toEqual([null, "L4", "L6"]);
  });
  it("exclusions with their reason", () => {
    expect(toPosting(answer({ confidenza: 0.4 }), ROLES).excluded_reason).toBe("confidenza_bassa");
    expect(toPosting(answer({ contratto: "stage" }), ROLES).excluded_reason).toBe("contratto_non_comparabile");
    expect(toPosting(answer({ retribuzione: { ...answer().retribuzione, presente: false } }), ROLES).excluded_reason).toBe("senza_ral");
    expect(toPosting(answer({ retribuzione: { ...answer().retribuzione, importo_min: 20_000, importo_max: 22_000 } }), ROLES).excluded_reason).toBe("sotto_minimo_ccnl");
  });
  it("unknown role ids become a proposal", () => {
    expect(toPosting(answer({ ruolo_id: "inventato", ruolo_proposto: "Tecnico SCADA" }), ROLES)).toMatchObject({ role_id: null, role_proposed: "Tecnico SCADA" });
  });
  it("the schema lists every key as required, no extra keys", () => {
    const check = (s: Record<string, unknown>) => {
      if (s.type === "object") {
        expect(s.additionalProperties).toBe(false);
        expect(s.required).toEqual(Object.keys(s.properties as object));
        Object.values(s.properties as Record<string, Record<string, unknown>>).forEach(check);
      }
      for (const v of (s.anyOf as Record<string, unknown>[]) ?? []) check(v);
    };
    check(ANSWER_SCHEMA as Record<string, unknown>);
    expect(Object.keys(answer()).sort()).toEqual(Object.keys(ANSWER_SCHEMA.properties).sort());
  });
});
