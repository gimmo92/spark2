/**
 * The scales of the market engine, the same as Spark's (kept identical to `@spark/transparency` by
 * test/taxonomy.test.ts, because this folder must run in Deno without the app's packages):
 * - job family: `JOB_FAMILIES` of lib/leveling.ts;
 * - job grading: 4 criteria scored 1–10, weighted total 10–100 points (lib/roleWeights.ts, default
 *   weights 30/40/20/10, the company-neutral scale);
 * - level L1–L10: the band of 10 points of that total (`bandOf` with the default 10 bands, i.e. the
 *   "Fascia 1…10" of Job grading). L1 = 10 points or less, L10 = 91–100.
 */

export const JOB_FAMILIES = [
  "Direzione generale",
  "Engineering",
  "IT",
  "Ricerca e sviluppo",
  "Produzione",
  "Qualità",
  "Logistica",
  "Acquisti",
  "Operations",
  "Sales",
  "Marketing",
  "Customer service",
  "HR",
  "Finance",
  "Amministrazione",
  "Legale",
] as const;

export type Criterion = "competenze" | "responsabilita" | "impegno" | "condizioni";
export type Scores = Record<Criterion, number>;

export const CRITERIA: { id: Criterion; label: string; hint: string; weight: number }[] = [
  { id: "competenze", label: "Competenze", hint: "Formazione, conoscenze ed esperienza richieste", weight: 30 },
  { id: "responsabilita", label: "Responsabilità", hint: "Su persone, risultati, budget, sicurezza", weight: 40 },
  { id: "impegno", label: "Impegno", hint: "Sforzo mentale, fisico ed emotivo", weight: 20 },
  { id: "condizioni", label: "Condizioni di lavoro", hint: "Ambiente, turni, rischi, disagio", weight: 10 },
];

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export const cleanScores = (s: Partial<Record<Criterion, unknown>> | undefined): Scores =>
  Object.fromEntries(CRITERIA.map((c) => [c.id, clamp(Math.round(Number(s?.[c.id]) || 1), 1, 10)])) as Scores;

/** Weighted total, 10–100 points (same formula as `roleScore`). */
export const points = (s: Scores) => Math.round(CRITERIA.reduce((sum, c) => sum + (s[c.id] * c.weight) / 10, 0));

export const LEVELS = ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8", "L9", "L10"] as const;
export type Level = (typeof LEVELS)[number];

/** Level of a job grading total: L1 ≤ 10 points … L10 = 91–100 (`bandOf(score) + 1`). */
export const levelOf = (score: number): Level => LEVELS[clamp(Math.ceil((clamp(score, 0, 100) * 10) / 100) - 1, 0, 9)]!;
export const levelNumber = (l: string | null | undefined) => {
  const n = Number(String(l ?? "").replace(/^L/i, ""));
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : undefined;
};
/** "L3" or "L3–L4". */
export const levelLabel = (min: string, max: string) => (min === max ? min : `${min}–${max}`);

/** What each level means, given to the model (derived from the criteria, not a new scale). */
export const LEVEL_HINTS: Record<Level, string> = {
  L1: "Mansioni semplici e ripetitive, nessuna esperienza richiesta",
  L2: "Mansioni esecutive con procedure definite, poca esperienza",
  L3: "Operativo qualificato o professional junior, lavora con indicazioni",
  L4: "Professional autonomo sulle attività ricorrenti (2-5 anni)",
  L5: "Professional esperto, autonomo su attività complesse",
  L6: "Specialista senior o coordinatore di un piccolo team",
  L7: "Responsabile di un ufficio o di un team di professional, o esperto di riferimento",
  L8: "Responsabile di funzione, budget e più team",
  L9: "Direttore di funzione o di area, nel comitato di direzione",
  L10: "Direzione generale o di una divisione ampia",
};

export const SENIORITIES = ["junior", "mid", "senior", "lead", "manager", "executive"] as const;
export type Seniority = (typeof SENIORITIES)[number];

export const CONTRACTS = ["indeterminato", "determinato", "apprendistato", "somministrazione", "partita_iva", "stage", "altro"] as const;
export const PAY_SCOPES = ["fisso", "fisso_variabile", "total_compensation", "non_indicato"] as const;
export const WORK_MODES = ["presenza", "ibrido", "remoto", "non_indicato"] as const;

/** Company size bands of Spark (`sizeOf` in core). */
export type SizeBand = "micro" | "piccola" | "media" | "grande";
export const sizeOf = (n: number): SizeBand => (n < 10 ? "micro" : n < 50 ? "piccola" : n < 250 ? "media" : "grande");

/**
 * Normalised job title (same as `roleKey` in lib/orgStructure.ts): accents, junior / senior, gender
 * endings and word order ignored, so "Sviluppatrice Java Senior" = "java sviluppatore".
 */
export function roleKey(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(junior|senior|jr|sr|lead|head of)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((w) => (w.length > 5 ? w.replace(/[aeio]$/, "") : w))
    .sort()
    .join(" ");
}
