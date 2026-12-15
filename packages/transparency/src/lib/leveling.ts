/**
 * Standard job leveling (owner 2026-12-15): one scale shared by every company, apart from the internal
 * job-grading bands (which each company tunes with its own weights). A role gets a job family and a
 * level of Support S1–S3, Professional P1–P5, Manager M1–M4, Executive E1–E3, proposed from the title,
 * the CCNL context, the org chart and the pay, then confirmed by HR. The benchmark compares people at
 * the same family + level instead of the same job title. Pure, tested in leveling.test.ts.
 */
import type { Doc, User } from "@spark/core";
import { roleKey } from "./orgStructure";

export const STD_TRACKS = [
  { id: "S", label: "Support", levels: ["S1", "S2", "S3"] },
  { id: "P", label: "Professional", levels: ["P1", "P2", "P3", "P4", "P5"] },
  { id: "M", label: "Manager", levels: ["M1", "M2", "M3", "M4"] },
  { id: "E", label: "Executive", levels: ["E1", "E2", "E3"] },
] as const;

export const STD_LEVELS: string[] = STD_TRACKS.flatMap((t) => [...t.levels]);

/** What each level means (shown as a hint, given to the model). */
export const STD_LEVEL_HINTS: Record<string, string> = {
  S1: "Mansioni esecutive semplici, sotto supervisione costante",
  S2: "Mansioni esecutive qualificate, con procedure definite",
  S3: "Operativo esperto o capoturno, riferimento per i colleghi",
  P1: "Professional all'inizio: lavora con indicazioni puntuali",
  P2: "Professional autonomo sulle attività ricorrenti",
  P3: "Professional esperto, autonomo su attività complesse",
  P4: "Specialista senior, riferimento della funzione",
  P5: "Esperto di massimo livello, impatto sull'azienda",
  M1: "Coordina un piccolo team operativo",
  M2: "Responsabile di un ufficio o di un team di professional",
  M3: "Responsabile di una funzione o di più team",
  M4: "Responsabile di un'area ampia, a riporto della direzione",
  E1: "Direttore di funzione, nel comitato di direzione",
  E2: "Direttore di una divisione o di una società del gruppo",
  E3: "Amministratore delegato o direttore generale",
};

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

export type Confidence = "alta" | "media" | "bassa";
export const CONFIDENCES: Confidence[] = ["alta", "media", "bassa"];

/** Saved family + standard level of one role title (collection `roleLevels`, id = `roleId(role)`). */
export interface RoleLevelDoc extends Doc {
  role: string;
  family: string;
  level: string;
  confidence: Confidence;
  reason?: string;
  /** "ai" = proposed, "manuale" = set or changed by a person. */
  source: "ai" | "manuale";
  confirmed: boolean;
  updatedAt: string;
  updatedBy?: string;
}

/** Family + standard level of a role, e.g. "Engineering P3". */
export const levelLabel = (family?: string, level?: string) => [family, level].filter(Boolean).join(" ");

/** Valid family / level / confidence from untrusted input, else undefined. */
export function cleanLevel(v: { family?: unknown; level?: unknown; confidence?: unknown }) {
  const family = JOB_FAMILIES.find((f) => f.toLowerCase() === String(v.family ?? "").trim().toLowerCase());
  const level = String(v.level ?? "").trim().toUpperCase();
  if (!family || !STD_LEVELS.includes(level)) return undefined;
  const confidence = CONFIDENCES.find((c) => c === String(v.confidence ?? "").trim().toLowerCase()) ?? "media";
  return { family, level, confidence };
}

/** What the leveling proposal sees about a role: no names; pay only as the role's median, rounded. */
export interface LevelInput {
  role: string;
  n: number;
  level?: string;
  ccnl?: string;
  qualification?: string;
  description?: string;
  /** Average direct and indirect reports of the people with this title (org chart). */
  directReports?: number;
  indirectReports?: number;
  /** Most common job title of their managers, and their depth in the org chart (1 = top). */
  managerRole?: string;
  orgDepth?: number;
  /** Median full-time base pay of the role, rounded to 1000 €. */
  pay?: number;
  /** Company size band ("micro", "piccola", "media", "grande") or number of employees. */
  companySize?: string;
}

const median = (v: number[]) => {
  if (!v.length) return undefined;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length / 2;
  return s.length % 2 ? s[Math.floor(m)]! : (s[m - 1]! + s[m]!) / 2;
};

/** Org chart context of a job title from the Spark users with the same title (spelling ignored). */
export function orgContext(title: string, users: Pick<User, "id" | "managerId" | "role" | "status">[]) {
  const active = users.filter((u) => u.status !== "disattivato");
  const key = roleKey(title);
  const holders = active.filter((u) => u.role && roleKey(u.role) === key);
  if (!holders.length) return {};
  const byId = new Map(active.map((u) => [u.id, u]));
  const children = new Map<string, string[]>();
  for (const u of active) if (u.managerId && byId.has(u.managerId)) children.set(u.managerId, [...(children.get(u.managerId) ?? []), u.id]);
  const subtree = (id: string) => {
    let n = 0;
    const seen = new Set([id]);
    const stack = [...(children.get(id) ?? [])];
    while (stack.length) {
      const c = stack.pop()!;
      if (seen.has(c)) continue;
      seen.add(c);
      n++;
      stack.push(...(children.get(c) ?? []));
    }
    return n;
  };
  const depth = (u: { managerId?: string }) => {
    let d = 1;
    const seen = new Set<string>();
    let m = u.managerId;
    while (m && byId.has(m) && !seen.has(m) && d < 30) {
      seen.add(m);
      d++;
      m = byId.get(m)!.managerId;
    }
    return d;
  };
  const direct = holders.map((u) => children.get(u.id)?.length ?? 0);
  const all = holders.map((u) => subtree(u.id));
  const managers = holders.map((u) => (u.managerId ? byId.get(u.managerId)?.role : undefined)).filter((r): r is string => !!r);
  const count = new Map<string, number>();
  for (const r of managers) count.set(r, (count.get(r) ?? 0) + 1);
  const round1 = (n: number) => Math.round(n * 10) / 10;
  const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  return {
    directReports: round1(avg(direct)),
    indirectReports: round1(avg(all.map((n, i) => n - direct[i]!))),
    ...(count.size && { managerRole: [...count.entries()].sort((a, b) => b[1] - a[1])[0]![0] }),
    orgDepth: Math.round(median(holders.map(depth))!),
  };
}

const has = (t: string, words: string[]) => words.some((w) => new RegExp(`\\b${w}`).test(t));

/** Family of a title from its words (rough: used until a proposal is saved). */
export function familyOf(title: string): string {
  const t = title.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (has(t, ["amministratore delegato", "ceo", "direttore generale", "general manager", "coo"])) return "Direzione generale";
  if (has(t, ["sviluppator", "developer", "software", "devops", "data", "sistemist", "it ", "ict", "informatic", "helpdesk", "help desk", "cio", "cto"]) || /\bit\b/.test(t)) return "IT";
  if (has(t, ["ricerca", "r&d", "r & d", "laborator", "chimic", "ricercator"])) return "Ricerca e sviluppo";
  if (has(t, ["ingegner", "engineer", "progettist", "disegnator", "tecnico commerciale", "ufficio tecnico", "cad"])) return "Engineering";
  if (has(t, ["qualit", "quality", "collaud", "controllo qualita", "hse", "rspp", "sicurezza"])) return "Qualità";
  if (has(t, ["magazzin", "logistic", "carrell", "spedizion", "autista", "trasport", "supply"])) return "Logistica";
  if (has(t, ["acquist", "buyer", "procurement", "approvvigion"])) return "Acquisti";
  if (has(t, ["vendit", "sales", "commerciale", "agente", "account", "export", "key account", "area manager"])) return "Sales";
  if (has(t, ["marketing", "comunicazion", "brand", "grafic", "social", "product manager"])) return "Marketing";
  if (has(t, ["customer", "assistenza", "clienti", "call center", "front office", "post vendita", "service"])) return "Customer service";
  if (has(t, ["hr", "risorse umane", "personale", "recruit", "payroll", "paghe", "formazione", "people"])) return "HR";
  if (has(t, ["legal", "legale", "avvocat", "compliance", "contratti"])) return "Legale";
  if (has(t, ["contabil", "amministrativ", "segreteri", "receptionist", "impiegat", "back office"])) return "Amministrazione";
  if (has(t, ["finance", "finanz", "controller", "controllo di gestione", "tesoreri", "cfo", "bilancio"])) return "Finance";
  if (has(t, ["operai", "operatore", "addett", "montator", "saldator", "tornitor", "manutent", "produzione", "linea", "turno", "macchin", "cnc", "attrezzist", "elettricist"])) return "Produzione";
  return "Operations";
}

/** Rough family + level from qualification, CCNL level, words of the title and reports (no AI). */
export function estimateLevel(input: Pick<LevelInput, "role" | "level" | "qualification" | "directReports" | "indirectReports">): { family: string; level: string; confidence: Confidence } {
  const t = input.role.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const q = (input.qualification ?? "").toLowerCase();
  const family = familyOf(input.role);
  const team = (input.directReports ?? 0) + (input.indirectReports ?? 0);
  const senior = has(t, ["senior", "sr", "esperto", "specialist"]);
  const junior = has(t, ["junior", "jr", "apprendist", "stagist", "tirocin", "assistente"]);
  let level: string;
  if (has(t, ["amministratore delegato", "ceo", "direttore generale", "general manager"])) level = "E3";
  else if (q.startsWith("dirig") || has(t, ["direttore", "director", "cfo", "cto", "cio", "coo", "chief"])) level = team > 50 ? "E2" : "E1";
  else if (has(t, ["head of", "responsabile di area", "plant manager"]) || team > 30) level = "M4";
  else if (has(t, ["responsabile", "manager", "capo ufficio", "capo reparto"]) || (input.directReports ?? 0) >= 3) level = team > 12 ? "M3" : (input.directReports ?? 0) >= 2 ? "M2" : q.startsWith("quadr") ? "P4" : "P3";
  else if (has(t, ["coordinat", "team leader", "supervisor", "capoturno", "capo turno", "capo squadra", "caposquadra"])) level = q.startsWith("oper") ? "S3" : "M1";
  else if (q.startsWith("quadr")) level = "P4";
  else if (q.startsWith("oper") || (q.startsWith("apprend") && has(t, ["operai", "operatore", "addett"]))) level = junior ? "S1" : senior ? "S3" : "S2";
  else level = junior ? "P1" : senior ? "P3" : "P2";
  return { family, level, confidence: "bassa" };
}

// ——— market data from customers (Dati Spark) ———

/** One pay of the aggregated market data: a person of a customer company, with its role's leveling. */
export interface MarketRow {
  /** Company (tenant id). */
  company: string;
  title: string;
  family?: string;
  level?: string;
  size?: string;
  sector?: string;
  region?: string;
  /** Full-time annual base pay. */
  pay: number;
}

export interface MarketFilter {
  /** "livello": same family + standard level; "titolo": same job title (or one of its equivalents). */
  mode: "livello" | "titolo";
  family?: string;
  level?: string;
  titles?: string[];
  size?: string;
  /** Undefined = every sector. */
  sector?: string;
  /** Regions of the geography (undefined = Italy). */
  regions?: string[];
}

/** Below this many companies the range is not shown (anonymity and reliability). */
export const MIN_COMPANIES = 3;
export type Reliability = "alta" | "media" | "bassa";
/** alta: ≥ 5 companies and ≥ 20 pays; media: ≥ 3 companies and ≥ 10 pays; else bassa. */
export const reliabilityOf = (companies: number, pays: number): Reliability => (companies >= 5 && pays >= 20 ? "alta" : companies >= MIN_COMPANIES && pays >= 10 ? "media" : "bassa");

export interface MarketResult {
  companies: number;
  pays: number;
  /** P10 · P25 · P50 · P75 · P90 as min · q1 · median · q3 · max; null under MIN_COMPANIES. */
  stats: { min: number; q1: number; median: number; q3: number; max: number } | null;
  reliability: Reliability | null;
  /** Size band used, when no data for the one asked (`sizeAsked`) and a near one had enough. */
  size?: string;
  sizeAsked?: string;
}

const pctl = (sorted: number[], p: number) => {
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo);
};
const r100 = (n: number) => Math.round(n / 100) * 100;
const normSector = (s?: string) => String(s ?? "").trim().toLowerCase();

/** Pays matching a filter, aggregated; the range only with at least MIN_COMPANIES companies. */
export function aggregateMarket(rows: MarketRow[], f: MarketFilter): MarketResult {
  const keys = f.mode === "titolo" ? new Set((f.titles ?? []).map(roleKey).filter(Boolean)) : undefined;
  const match = rows.filter(
    (r) =>
      (f.mode === "livello" ? !!f.family && r.family === f.family && r.level === f.level : !!keys?.has(roleKey(r.title))) &&
      (!f.size || r.size === f.size) &&
      (!f.sector || normSector(r.sector) === normSector(f.sector)) &&
      (!f.regions || (!!r.region && f.regions.includes(r.region))) &&
      r.pay > 0,
  );
  const companies = new Set(match.map((r) => r.company)).size;
  const pays = match.length;
  if (companies < MIN_COMPANIES) return { companies, pays, stats: null, reliability: null };
  const s = match.map((r) => r.pay).sort((a, b) => a - b);
  return {
    companies,
    pays,
    stats: { min: r100(pctl(s, 0.1)), q1: r100(pctl(s, 0.25)), median: r100(pctl(s, 0.5)), q3: r100(pctl(s, 0.75)), max: r100(pctl(s, 0.9)) },
    reliability: reliabilityOf(companies, pays),
  };
}

const SIZE_ORDER = ["micro", "piccola", "media", "grande"];

/** Like `aggregateMarket`; with no range for the size asked, the nearest size band that has one. */
export function marketWithFallback(rows: MarketRow[], f: MarketFilter): MarketResult {
  const first = aggregateMarket(rows, f);
  const at = SIZE_ORDER.indexOf(f.size ?? "");
  if (first.stats || at < 0) return first;
  const near = SIZE_ORDER.map((s, i) => ({ s, d: Math.abs(i - at), i })).filter((x) => x.d > 0).sort((a, b) => a.d - b.d || b.i - a.i);
  for (const { s } of near) {
    const r = aggregateMarket(rows, { ...f, size: s });
    if (r.stats) return { ...r, size: s, sizeAsked: f.size };
  }
  return first;
}
