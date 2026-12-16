/**
 * Normalisation of one job ad by Claude: prompt, JSON schema of the answer (structured output) and
 * the code that turns the answer into a `market.postings` row. The model reads; the rules (RAL,
 * level from points, exclusions, CCNL minimum) are applied here, in code.
 */
import { CRITERIA, JOB_FAMILIES, LEVELS, LEVEL_HINTS, SENIORITIES, CONTRACTS, PAY_SCOPES, WORK_MODES, cleanScores, levelOf, points } from "./taxonomy.ts";
import { annualPay, NOT_COMPARABLE, type Basis, type Period } from "./salary.ts";
import { provinceOf } from "./geo.ts";
import { ccnlMinimum } from "./ccnl.ts";

export const PROMPT_VERSION = "2026-12-15.1";
/** Below this the ad is kept but excluded ("confidenza_bassa"). */
export const MIN_CONFIDENCE = 0.6;
/** Below this level confidence the ad gets a range of levels instead of one. */
export const LEVEL_RANGE_BELOW = 0.5;

/** ATECO 2025 sections (same as market.ateco_sections). */
export const ATECO_SECTIONS: [string, string][] = [
  ["A", "Agricoltura"], ["B", "Estrattive"], ["C", "Manifattura"], ["D", "Energia"], ["E", "Acqua e rifiuti"], ["F", "Costruzioni"],
  ["G", "Commercio"], ["H", "Trasporti e logistica"], ["I", "Alloggio e ristorazione"], ["J", "Editoria e media"],
  ["K", "Telecomunicazioni e informatica"], ["L", "Finanza e assicurazioni"], ["M", "Immobiliare"], ["N", "Servizi professionali e consulenza"],
  ["O", "Servizi di supporto (incluse agenzie per il lavoro)"], ["P", "Pubblica amministrazione"], ["Q", "Istruzione"], ["R", "Sanità"],
  ["S", "Arte, sport e intrattenimento"], ["T", "Altri servizi"],
];

export const BENEFITS = ["buoni_pasto", "welfare", "auto_aziendale", "quattordicesima", "smart_working", "assicurazione_sanitaria", "bonus", "formazione", "altro"] as const;

const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });
const str = { type: "string" };
const int = { type: "integer" };
const numb = { type: "number" };
const bool = { type: "boolean" };
const enumOf = (values: readonly string[]) => ({ type: "string", enum: [...values] });
const obj = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

/** JSON schema of the answer (Italian keys, like the other Spark prompts). */
export const ANSWER_SCHEMA = obj({
  titolo_originale: str,
  ruolo_id: nullable(str),
  ruolo_proposto: nullable(str),
  famiglia: enumOf(JOB_FAMILIES),
  seniority: enumOf([...SENIORITIES, "non_indicata"]),
  criteri: obj(Object.fromEntries(CRITERIA.map((c) => [c.id, int]))),
  punti_min: int,
  punti_max: int,
  confidenza_livello: numb,
  motivazione_livello: str,
  retribuzione: obj({
    presente: bool,
    importo_min: nullable(numb),
    importo_max: nullable(numb),
    periodo: enumOf(["annuo", "mensile", "orario", "giornaliero", "non_indicato"]),
    base: enumOf(["lordo", "netto", "non_indicato"]),
    mensilita: nullable(int),
    ore_settimanali: nullable(numb),
    part_time: bool,
    percentuale_part_time: nullable(numb),
    testo: nullable(str),
  }),
  cosa_include: enumOf(PAY_SCOPES),
  benefit: { type: "array", items: enumOf(BENEFITS) },
  ccnl: nullable(str),
  livello_ccnl: nullable(str),
  contratto: enumOf([...CONTRACTS, "non_indicato"]),
  azienda: nullable(str),
  partita_iva: nullable(str),
  agenzia_somministrazione: bool,
  head_hunter: bool,
  provincia: nullable(str),
  comune: nullable(str),
  modalita: enumOf(WORK_MODES),
  settore_ateco: nullable(enumOf(ATECO_SECTIONS.map((a) => a[0]))),
  segnali: obj({
    anni_esperienza: nullable(numb),
    persone_gestite: nullable(int),
    budget_gestito: nullable(str),
    riporta_a: nullable(str),
    titolo_studio: nullable(str),
    lingue: { type: "array", items: str },
    autonomia: nullable(str),
  }),
  competenze: { type: "array", items: str },
  confidenza: numb,
  problemi: { type: "array", items: str },
});

export type Answer = {
  titolo_originale: string;
  ruolo_id: string | null;
  ruolo_proposto: string | null;
  famiglia: string;
  seniority: string;
  criteri: Record<string, number>;
  punti_min: number;
  punti_max: number;
  confidenza_livello: number;
  motivazione_livello: string;
  retribuzione: {
    presente: boolean;
    importo_min: number | null;
    importo_max: number | null;
    periodo: Period;
    base: Basis;
    mensilita: number | null;
    ore_settimanali: number | null;
    part_time: boolean;
    percentuale_part_time: number | null;
    testo: string | null;
  };
  cosa_include: string;
  benefit: string[];
  ccnl: string | null;
  livello_ccnl: string | null;
  contratto: string;
  azienda: string | null;
  partita_iva: string | null;
  agenzia_somministrazione: boolean;
  head_hunter: boolean;
  provincia: string | null;
  comune: string | null;
  modalita: string;
  settore_ateco: string | null;
  segnali: {
    anni_esperienza: number | null;
    persone_gestite: number | null;
    budget_gestito: string | null;
    riporta_a: string | null;
    titolo_studio: string | null;
    lingue: string[];
    autonomia: string | null;
  };
  competenze: string[];
  confidenza: number;
  problemi: string[];
};

/** Stable part of the system prompt (cached). */
export const SYSTEM = `Sei un analista retributivo italiano. Leggi un annuncio di lavoro e ne estrai dati strutturati per un benchmark delle retribuzioni in Italia.
Non inventare: se un dato non c'è, usa null (o "non_indicato"). Riporta i dubbi in "problemi" (frasi brevi in italiano).

RETRIBUZIONE
- Riporta gli importi COME SONO SCRITTI nell'annuncio, senza convertirli: "35k" = 35000, "1.800 €" = 1800, "30-35 mila" = 30000 e 35000. Una sola cifra: importo_min = importo_max.
- periodo: annuo, mensile, orario, giornaliero (tariffa a giornata), non_indicato. base: lordo (RAL, lordi), netto (netti, "in busta"), non_indicato.
- mensilita: 13 o 14 solo se scritto; ore_settimanali solo se scritte; part_time e percentuale_part_time solo se esplicite (es. "part-time 30 ore su 40" = 75).
- Le cifre di bonus, premi, ticket, welfare non sono la retribuzione: vanno in "cosa_include" e "benefit". cosa_include: fisso (solo RAL), fisso_variabile (fisso + variabile/bonus), total_compensation, non_indicato.
- Stime dei siti ("stipendio stimato", "salary estimate"), retribuzioni medie del settore e cifre di altri annunci non sono la retribuzione dell'annuncio: presente = false.

RUOLO E LIVELLO
- ruolo_id: l'id del ruolo della tassonomia che corrisponde al lavoro descritto (guarda le mansioni, non solo il titolo; titoli inglesi o gonfiati vanno ricondotti al ruolo reale). Se nessuno corrisponde: null e un nome breve in italiano in ruolo_proposto.
- Pesa il ruolo con i criteri del job grading di Spark, ognuno da 1 a 10: ${CRITERIA.map((c) => `${c.id} (${c.hint})`).join("; ")}.
- Punti = (competenze×${CRITERIA[0]!.weight} + responsabilita×${CRITERIA[1]!.weight} + impegno×${CRITERIA[2]!.weight} + condizioni×${CRITERIA[3]!.weight}) / 10, da 10 a 100. Il livello è la fascia da 10 punti:
${LEVELS.map((l, i) => `- ${l} (${i * 10 + 1}-${(i + 1) * 10} punti): ${LEVEL_HINTS[l]}`).join("\n")}
- punti_min e punti_max: l'intervallo in cui cade il ruolo. Se le informazioni bastano sono vicini (stessa fascia); se mancano, allarga l'intervallo (es. 31-50) e abbassa confidenza_livello.
- Usa tutto: responsabilità, persone gestite, budget, a chi riporta, anni di esperienza, titolo di studio, lingue, autonomia; e l'azienda: lo stesso titolo pesa meno in una PMI di 30 persone che in un gruppo di 2.000 (un "Direttore amministrativo" di una piccola azienda è spesso L6-L7, in un grande gruppo L8-L9). Il livello CCNL indicato è un segnale in più, non l'unico criterio.
- motivazione_livello: al massimo 2 righe.
- seniority: junior (0-2 anni), mid (3-5), senior (6+ o "senior"), lead (guida tecnica senza riporti gerarchici ampi), manager (gestisce persone), executive (direzione).

CONTRATTO E AZIENDA
- ccnl e livello_ccnl solo se scritti (livello come nella tabella del contratto: "C3", "5", "Quadro"). contratto: indeterminato, determinato, apprendistato, somministrazione, partita_iva, stage, altro, non_indicato.
- azienda: chi assume; se l'annuncio è di un'agenzia per un cliente non nominato, scrivi l'agenzia e metti agenzia_somministrazione o head_hunter = true. partita_iva solo se scritta.
- provincia: sigla (MI, RM, TO…) del luogo di lavoro; comune se scritto. modalita: presenza, ibrido, remoto, non_indicato.
- settore_ateco: la sezione ATECO 2025 dell'azienda che assume (non dell'agenzia), se si capisce: ${ATECO_SECTIONS.map(([c, l]) => `${c} ${l}`).join("; ")}.
- competenze: le competenze richieste, brevi (massimo 15).

confidenza (0-1): quanto sei sicuro dell'estrazione nel suo insieme, retribuzione soprattutto.`;

export interface RoleRef {
  id: string;
  name: string;
  family: string;
  aliases: string[];
}
export interface Example {
  title: string;
  note: string;
}
export interface Calibration {
  role: string;
  points: number;
  level: string;
  companies: number;
}

/** Second, slower-changing system block (cached too): taxonomy, HR corrections, calibration. */
export function contextBlock(roles: RoleRef[], corrections: Example[], calibration: Calibration[]): string {
  const parts = [
    `TASSONOMIA DEI RUOLI (id: nome · famiglia · altri titoli)\n${roles.map((r) => `${r.id}: ${r.name} · ${r.family}${r.aliases.length ? ` · ${r.aliases.slice(0, 8).join(", ")}` : ""}`).join("\n")}`,
  ];
  if (calibration.length)
    parts.push(
      `RUOLI GIÀ PESATI DALLE AZIENDE CLIENTI (riferimento per i punti; mediana dei punti confermati)\n${calibration
        .map((c) => `- ${c.role}: ${c.points} punti (${c.level}), ${c.companies} aziende`)
        .join("\n")}`,
    );
  if (corrections.length)
    parts.push(`CORREZIONI FATTE A MANO SU ANNUNCI SIMILI (seguile)\n${corrections.map((c) => `- "${c.title}": ${c.note}`).join("\n")}`);
  return parts.join("\n\n");
}

export interface AdInput {
  title: string;
  company?: string | null;
  location?: string | null;
  text: string;
  pay?: { min?: number; max?: number; currency?: string; period?: string; text?: string } | null;
  companyInfo?: { employees?: number | null; revenueEur?: number | null; ateco?: string | null; group?: boolean | null; industry?: string | null } | null;
}

export const MAX_AD_CHARS = 14_000;

export function userMessage(ad: AdInput): string {
  const co = ad.companyInfo ?? {};
  const companyLine = [
    co.employees && `${co.employees} dipendenti`,
    co.revenueEur && `fatturato ${Math.round(co.revenueEur / 1e6)} milioni €`,
    co.group === true && "parte di un gruppo",
    co.group === false && "PMI indipendente",
    co.ateco && `ATECO ${co.ateco}`,
    co.industry && `settore ${co.industry}`,
  ]
    .filter(Boolean)
    .join(", ");
  const pay = ad.pay && (ad.pay.text || ad.pay.min || ad.pay.max) ? JSON.stringify(ad.pay) : "";
  return [
    `Titolo: ${ad.title}`,
    ad.company && `Azienda: ${ad.company}`,
    companyLine && `Dati azienda (da registri, non dall'annuncio): ${companyLine}`,
    ad.location && `Luogo: ${ad.location}`,
    pay && `Retribuzione dichiarata dal portale: ${pay}`,
    `Testo dell'annuncio:\n${ad.text.slice(0, MAX_AD_CHARS)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Request params of one ad (Messages API, also as a Message Batches item). */
export function requestParams(system2: string, ad: AdInput) {
  return {
    model: "claude-opus-5-5",
    max_tokens: 8_000,
    output_config: { effort: "low", format: { type: "json_schema", schema: ANSWER_SCHEMA } },
    system: [
      { type: "text", text: SYSTEM },
      { type: "text", text: system2, cache_control: { type: "ephemeral", ttl: "1h" } },
    ],
    messages: [{ role: "user", content: userMessage(ad) }],
  };
}

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const clamp01 = (n: unknown) => Math.min(1, Math.max(0, Number(n) || 0));
const oneOf = <T extends string>(values: readonly T[], v: unknown, fallback: T): T => (values.includes(v as T) ? (v as T) : fallback);

export interface PostingRow {
  status: "ok" | "excluded";
  excluded_reason: string | null;
  title_orig: string;
  role_id: string | null;
  role_proposed: string | null;
  family: string;
  seniority: string | null;
  scores: Record<string, number>;
  points: number;
  points_min: number;
  points_max: number;
  level_min: string;
  level_max: string;
  level: string | null;
  level_confidence: number;
  level_reason: string;
  ral_min: number | null;
  ral_max: number | null;
  ral_mid: number | null;
  months_assumed: boolean;
  pay_scope: string;
  pay_stated: unknown;
  benefits: string[];
  ccnl: string | null;
  ccnl_level: string | null;
  ccnl_min_annual: number | null;
  contract: string;
  company_name: string | null;
  vat: string | null;
  is_agency: boolean;
  is_headhunter: boolean;
  province: string | null;
  region: string | null;
  city: string | null;
  work_mode: string;
  ateco_section: string | null;
  signals: unknown;
  skills: string[];
  confidence: number;
  issues: string[];
}

/** The answer as a postings row, with the pay rules and the exclusions applied. */
export function toPosting(a: Answer, roleIds: Set<string>): PostingRow {
  const issues = (a.problemi ?? []).map((p) => String(p).slice(0, 300)).slice(0, 12);
  const scores = cleanScores(a.criteri as Record<string, unknown>);
  const center = points(scores);
  let lo = Math.round(Number(a.punti_min) || center);
  let hi = Math.round(Number(a.punti_max) || center);
  if (lo > hi) [lo, hi] = [hi, lo];
  lo = Math.max(10, Math.min(lo, center));
  hi = Math.min(100, Math.max(hi, center));
  const levelConfidence = clamp01(a.confidenza_livello);
  // a precise level unless the model is unsure: then the range of its points (e.g. L3–L4)
  const unsure = levelConfidence < LEVEL_RANGE_BELOW;
  const levelMin = unsure ? levelOf(lo) : levelOf(center);
  const levelMax = unsure ? levelOf(hi) : levelOf(center);
  const r = a.retribuzione;
  const pay = annualPay({
    min: r?.presente ? r.importo_min : null,
    max: r?.presente ? r.importo_max : null,
    period: oneOf(["annuo", "mensile", "orario", "giornaliero", "non_indicato"], r?.periodo, "non_indicato"),
    basis: oneOf(["lordo", "netto", "non_indicato"], r?.base, "non_indicato"),
    months: r?.mensilita ?? null,
    weeklyHours: r?.ore_settimanali ?? null,
    partTime: !!r?.part_time,
    partTimePct: r?.percentuale_part_time ?? null,
  });
  const contract = oneOf([...CONTRACTS, "non_indicato"], a.contratto, "non_indicato");
  const confidence = clamp01(a.confidenza);
  const ccnl = text(a.ccnl, 120);
  const ccnlLevel = text(a.livello_ccnl, 40);
  const minimum = ccnlMinimum(ccnl, ccnlLevel);
  const prov = provinceOf(a.provincia) ?? provinceOf(a.comune);

  let reason: string | null = null;
  if (!pay.ok) reason = pay.reason ?? "senza_ral";
  else if (NOT_COMPARABLE.has(contract)) reason = "contratto_non_comparabile";
  else if (confidence < MIN_CONFIDENCE) reason = "confidenza_bassa";
  else if (minimum && pay.max! < minimum.annual * 0.98) reason = "sotto_minimo_ccnl";

  const roleId = a.ruolo_id && roleIds.has(a.ruolo_id) ? a.ruolo_id : null;
  return {
    status: reason ? "excluded" : "ok",
    excluded_reason: reason,
    title_orig: text(a.titolo_originale, 300) ?? "",
    role_id: roleId,
    role_proposed: roleId ? null : text(a.ruolo_proposto, 120),
    family: oneOf(JOB_FAMILIES, a.famiglia, "IT"),
    seniority: (SENIORITIES as readonly string[]).includes(a.seniority) ? a.seniority : null,
    scores,
    points: center,
    points_min: lo,
    points_max: hi,
    level_min: levelMin,
    level_max: levelMax,
    level: levelMin === levelMax ? levelMin : null,
    level_confidence: levelConfidence,
    level_reason: (text(a.motivazione_livello, 400) ?? "").split("\n").slice(0, 2).join("\n"),
    ral_min: pay.ok ? pay.min! : null,
    ral_max: pay.ok ? pay.max! : null,
    ral_mid: pay.ok ? pay.mid! : null,
    months_assumed: pay.monthsAssumed,
    pay_scope: oneOf(PAY_SCOPES, a.cosa_include, "non_indicato"),
    pay_stated: r ?? null,
    benefits: (a.benefit ?? []).filter((b) => (BENEFITS as readonly string[]).includes(b)),
    ccnl,
    ccnl_level: ccnlLevel,
    ccnl_min_annual: minimum?.annual ?? null,
    contract,
    company_name: text(a.azienda, 300),
    vat: text(a.partita_iva, 20)?.replace(/\D/g, "") || null,
    is_agency: !!a.agenzia_somministrazione,
    is_headhunter: !!a.head_hunter,
    province: prov?.sigla ?? null,
    region: prov?.region ?? null,
    city: text(a.comune, 120),
    work_mode: oneOf(WORK_MODES, a.modalita, "non_indicato"),
    ateco_section: ATECO_SECTIONS.some(([c]) => c === a.settore_ateco) ? a.settore_ateco : null,
    signals: a.segnali ?? null,
    skills: (a.competenze ?? []).map((s) => String(s).slice(0, 80)).slice(0, 15),
    confidence,
    issues: [...issues, ...pay.issues],
  };
}
