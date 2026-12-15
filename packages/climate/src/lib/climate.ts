/**
 * Climate surveys (Analisi di clima): HR writes a questionnaire, everybody invited answers once, HR
 * reads the results by dimension, question and group.
 *
 * Anonymity (enforced here and by `handleClimate`, on the server):
 * - an answer keeps no name, no email and no time: only the survey, the team, the company and the role;
 * - results exist only once the survey is closed, and a closed survey never opens again (otherwise
 *   comparing two readings would tell the answer of who filled it in between);
 * - groups with fewer than MIN_GROUP answers are never shown, and neither is another group when a
 *   hidden one could be worked out by difference (`hiddenGroups`).
 */

export const MIN_GROUP = 5;

export type QuestionKind = "scala" | "enps" | "scelta" | "testo";
export const QUESTION_KINDS: QuestionKind[] = ["scala", "enps", "scelta", "testo"];
export const KIND_LABEL: Record<QuestionKind, string> = { scala: "Accordo da 1 a 5", enps: "Raccomandazione da 0 a 10", scelta: "Scelta", testo: "Testo libero" };
export const SCALE = ["Per niente d'accordo", "Poco d'accordo", "Così così", "Abbastanza d'accordo", "Del tutto d'accordo"];

export interface Question {
  id: string;
  kind: QuestionKind;
  text: string;
  /** Group of the results (scale questions). */
  dimension?: string;
  options?: string[];
  optional?: boolean;
}

export interface Audience {
  kind: "tutti" | "societa" | "team";
  values: string[];
}

export type SurveyStatus = "bozza" | "aperta" | "chiusa";

export interface Survey {
  id: string;
  title: string;
  intro?: string;
  status: SurveyStatus;
  audience: Audience;
  questions: Question[];
  /** Set when it opens. */
  startDate?: string;
  endDate: string;
  /** Last email sent to who hasn't answered. */
  notifiedAt?: string;
  createdAt: string;
}

export type Value = number | string;

export interface Answer {
  id: string;
  surveyId: string;
  team: string;
  company: string;
  /** Job title (`User.role`); missing on answers given before roles were kept. */
  role?: string;
  values: Record<string, Value>;
}

/** What the survey needs to know of a user. */
export interface Person {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  team: string;
  company: string;
  role?: string;
  status: string;
}

export const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
const pad = (n: number) => String(n).padStart(2, "0");
export const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const inDays = (n: number) => today(new Date(Date.now() + n * 86_400_000));

/** An open survey past its end date is closed. */
export const statusOf = (s: Pick<Survey, "status" | "endDate">, day = today()): SurveyStatus => (s.status === "aperta" && s.endDate < day ? "chiusa" : s.status);

export function audienceOf<P extends Person>(s: Pick<Survey, "audience">, users: P[]): P[] {
  const { kind, values } = s.audience;
  return users.filter((u) => u.status === "attivo" && (kind === "tutti" || values.includes(kind === "team" ? u.team : u.company)));
}

/** What's wrong with a survey before opening it (Italian, translated by the page). */
export function surveyErrors(s: Survey, invited: number, day = today()): string[] {
  const out: string[] = [];
  if (!s.title.trim()) out.push("Scrivi il titolo");
  if (!s.questions.length) out.push("Aggiungi almeno una domanda");
  if (s.questions.some((q) => !q.text.trim())) out.push("Scrivi il testo di ogni domanda");
  if (s.questions.some((q) => q.kind === "scelta" && (q.options ?? []).filter((o) => o.trim()).length < 2)) out.push("Ogni domanda a scelta ha bisogno di almeno 2 opzioni");
  if (!s.endDate || s.endDate < day) out.push("La data di chiusura deve essere futura");
  if (invited < MIN_GROUP) out.push("Servono almeno 5 persone invitate");
  return out;
}

/** The answers as they may be stored; null when one is missing or not valid. */
export function cleanValues(s: Pick<Survey, "questions">, raw: unknown): Record<string, Value> | null {
  const given = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Record<string, Value> = {};
  for (const q of s.questions) {
    const v = given[q.id];
    if (v === undefined || v === null || (typeof v === "string" && !v.trim())) {
      if (q.optional || q.kind === "testo") continue;
      return null;
    }
    if (q.kind === "testo") {
      if (typeof v !== "string") return null;
      out[q.id] = v.trim().slice(0, 2000);
    } else if (q.kind === "scelta") {
      if (typeof v !== "string" || !q.options?.includes(v)) return null;
      out[q.id] = v;
    } else {
      const [lo, hi] = q.kind === "scala" ? [1, 5] : [0, 10];
      if (typeof v !== "number" || !Number.isInteger(v) || v < lo || v > hi) return null;
      out[q.id] = v;
    }
  }
  return out;
}

// ----- results -----

export interface Score {
  /** Mean 1-5. */
  mean: number;
  /** Share of 4 and 5 (0-100). */
  favorable: number;
}

export interface QuestionResult {
  id: string;
  kind: QuestionKind;
  text: string;
  dimension?: string;
  n: number;
  score?: Score;
  /** Answers per value (scale 1…5) or per option. */
  counts?: { label: string; n: number }[];
  enps?: number;
  texts?: string[];
}

export interface GroupResult {
  name: string;
  n: number;
  overall: Score | null;
  byDimension: Record<string, Score>;
}

export interface Results {
  survey: { id: string; title: string; startDate?: string; endDate: string };
  invited: number;
  answers: number;
  /** Too few answers: nothing is shown. */
  hidden: boolean;
  overall: Score | null;
  enps: number | null;
  dimensions: { name: string; score: Score; before?: Score }[];
  questions: QuestionResult[];
  teams: GroupResult[];
  companies: GroupResult[];
  /** By job title; name "" = not known (answers given before roles were kept). */
  roles: GroupResult[];
  /** Groups not shown because too small. */
  hiddenTeams: number;
  hiddenCompanies: number;
  hiddenRoles: number;
  /** The survey `before` refers to. */
  previous?: string;
}

const nums = (answers: Answer[], ids: string[]) => answers.flatMap((a) => ids.map((id) => a.values[id]).filter((v): v is number => typeof v === "number"));

export function scoreOf(xs: number[]): Score | null {
  if (!xs.length) return null;
  return { mean: xs.reduce((s, x) => s + x, 0) / xs.length, favorable: (xs.filter((x) => x >= 4).length / xs.length) * 100 };
}

/** Promoters (9-10) minus detractors (0-6), in points. */
export function enpsOf(xs: number[]): number | null {
  if (!xs.length) return null;
  return Math.round(((xs.filter((x) => x >= 9).length - xs.filter((x) => x <= 6).length) / xs.length) * 100);
}

/**
 * Groups that can't be shown: the small ones, plus the smallest visible ones until the people hidden
 * are at least MIN_GROUP (with the total known, a single small hidden group would be the difference).
 */
export function hiddenGroups(sizes: Map<string, number>): Set<string> {
  const hidden = new Set([...sizes].filter(([, n]) => n < MIN_GROUP).map(([k]) => k));
  const count = () => [...hidden].reduce((s, k) => s + sizes.get(k)!, 0);
  while (hidden.size && count() < MIN_GROUP) {
    const next = [...sizes].filter(([k]) => !hidden.has(k)).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0];
    if (!next) break;
    hidden.add(next[0]);
  }
  return hidden;
}

type GroupKey = "team" | "company" | "role";
const keyOf = (a: Answer, key: GroupKey) => (key === "role" ? (a.role ?? "").trim() : a[key]);
const sizesOf = (answers: Answer[], key: GroupKey) => {
  const m = new Map<string, number>();
  for (const a of answers) m.set(keyOf(a, key), (m.get(keyOf(a, key)) ?? 0) + 1);
  return m;
};

/**
 * Teams (or roles) to hide: looked at within the whole survey and within each company, since the results
 * of the company are shown too; repeated until hiding one no longer exposes another.
 */
export function hiddenTeams(answers: Answer[], key: "team" | "role" = "team"): Set<string> {
  const total = sizesOf(answers, key);
  const hidden = hiddenGroups(total);
  const companies = [...new Set(answers.map((a) => a.company))];
  for (let grew = true; grew; ) {
    grew = false;
    for (const scope of [answers, ...companies.map((c) => answers.filter((a) => a.company === c))]) {
      const here = sizesOf(scope, key);
      const out = [...here].filter(([k]) => hidden.has(k));
      const count = out.reduce((s, [, n]) => s + n, 0);
      if (!out.length || count >= MIN_GROUP) continue;
      const next = [...here].filter(([k]) => !hidden.has(k)).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0];
      if (next) {
        hidden.add(next[0]);
        grew = true;
      }
    }
  }
  return hidden;
}

export const dimensionsOf = (s: Pick<Survey, "questions">) => [...new Set(s.questions.filter((q) => q.kind === "scala").map((q) => q.dimension || "Altro"))];

function dimensionScores(s: Pick<Survey, "questions">, answers: Answer[]) {
  const out: Record<string, Score> = {};
  for (const d of dimensionsOf(s)) {
    const score = scoreOf(
      nums(
        answers,
        s.questions.filter((q) => q.kind === "scala" && (q.dimension || "Altro") === d).map((q) => q.id),
      ),
    );
    if (score) out[d] = score;
  }
  return out;
}

/** Stable order that says nothing about who wrote first. */
const shuffled = (texts: string[]) => [...texts].sort((a, b) => a.localeCompare(b, "it"));

export function computeResults(s: Survey, answers: Answer[], invited: number, previous?: { survey: Survey; answers: Answer[] }): Results {
  const hidden = answers.length < MIN_GROUP;
  const scale = s.questions.filter((q) => q.kind === "scala").map((q) => q.id);
  const base: Results = {
    survey: { id: s.id, title: s.title, startDate: s.startDate, endDate: s.endDate },
    invited,
    answers: answers.length,
    hidden,
    overall: null,
    enps: null,
    dimensions: [],
    questions: [],
    teams: [],
    companies: [],
    roles: [],
    hiddenTeams: 0,
    hiddenCompanies: 0,
    hiddenRoles: 0,
  };
  if (hidden) return base;

  const before = previous && previous.answers.length >= MIN_GROUP ? dimensionScores(previous.survey, previous.answers) : {};
  const now = dimensionScores(s, answers);
  const group = (key: GroupKey, out: Set<string>): GroupResult[] =>
    [...sizesOf(answers, key)]
      .filter(([name]) => !out.has(name))
      .map(([name, n]) => {
        const list = answers.filter((a) => keyOf(a, key) === name);
        return { name, n, overall: scoreOf(nums(list, scale)), byDimension: dimensionScores(s, list) };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "it"));
  const teamsOut = hiddenTeams(answers);
  const companiesOut = hiddenGroups(sizesOf(answers, "company"));
  const rolesOut = hiddenTeams(answers, "role");

  return {
    ...base,
    overall: scoreOf(nums(answers, scale)),
    enps: enpsOf(nums(answers, s.questions.filter((q) => q.kind === "enps").map((q) => q.id))),
    dimensions: Object.entries(now).map(([name, score]) => ({ name, score, ...(before[name] && { before: before[name] }) })),
    ...(previous && Object.keys(before).length && { previous: previous.survey.title }),
    questions: s.questions.map((q): QuestionResult => {
      const values = answers.map((a) => a.values[q.id]).filter((v): v is Value => v !== undefined);
      const r: QuestionResult = { id: q.id, kind: q.kind, text: q.text, dimension: q.dimension, n: values.length };
      // an optional question few people answered is like a small group
      if (values.length < MIN_GROUP) return r;
      if (q.kind === "testo") return { ...r, texts: shuffled(values.map(String)) };
      if (q.kind === "scelta") return { ...r, counts: (q.options ?? []).map((label) => ({ label, n: values.filter((v) => v === label).length })) };
      const xs = values.filter((v): v is number => typeof v === "number");
      if (q.kind === "enps") return { ...r, enps: enpsOf(xs) ?? undefined };
      return { ...r, score: scoreOf(xs) ?? undefined, counts: SCALE.map((label, i) => ({ label, n: xs.filter((x) => x === i + 1).length })) };
    }),
    teams: group("team", teamsOut),
    companies: group("company", companiesOut),
    roles: group("role", rolesOut),
    hiddenTeams: teamsOut.size,
    hiddenCompanies: companiesOut.size,
    hiddenRoles: rolesOut.size,
  };
}
