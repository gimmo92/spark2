/**
 * OKR: objectives of the company, a team or a person in a cycle (a quarter or a year), each measured by
 * key results that go from a start value to a target. Progress is updated with check-ins and compared
 * with the time elapsed in the cycle; an objective may support another one (alignment).
 */

export type OkrLevel = "azienda" | "team" | "persona";
export const LEVELS: OkrLevel[] = ["azienda", "team", "persona"];
export const LEVEL_LABEL: Record<OkrLevel, string> = { azienda: "Azienda", team: "Team", persona: "Persona" };

export type KrKind = "numero" | "percentuale" | "importo" | "si_no";
export const KR_KINDS: KrKind[] = ["numero", "percentuale", "importo", "si_no"];
export const KR_LABEL: Record<KrKind, string> = { numero: "Numero", percentuale: "Percentuale", importo: "Importo (€)", si_no: "Sì / No" };

export interface KeyResult {
  id: string;
  title: string;
  kind: KrKind;
  start: number;
  target: number;
  current: number;
  /** Relative weight in the objective's progress. */
  weight: number;
}

export type Confidence = "alta" | "media" | "bassa";
export const CONFIDENCES: Confidence[] = ["alta", "media", "bassa"];

export interface CheckIn {
  id: string;
  /** yyyy-mm-dd */
  at: string;
  by?: string;
  confidence: Confidence;
  note?: string;
  /** Progress of the objective after this check-in (0-100). */
  progress: number;
}

export interface Okr {
  id: string;
  title: string;
  description?: string;
  cycle: string;
  level: OkrLevel;
  team?: string;
  ownerId: string;
  /** Kept on the record: who reads it may not see the owner's user record. */
  ownerName: string;
  parentId?: string;
  closed?: boolean;
  keyResults: KeyResult[];
  checkIns: CheckIn[];
  createdAt: string;
  updatedAt: string;
}

export type Health = "completato" | "in_linea" | "a_rischio" | "in_ritardo";
export const HEALTH_LABEL: Record<Health, string> = { completato: "Raggiunto", in_linea: "In linea", a_rischio: "A rischio", in_ritardo: "In ritardo" };

/** Days without a check-in after which an objective needs an update. */
export const STALE_DAYS = 14;

export const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
const pad = (n: number) => String(n).padStart(2, "0");
export const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n));

/** A number as people type it: "3,5", "3.5", "1.200", "1.200,50"; null when it isn't one. */
export function parseNum(text: string): number | null {
  const s = text.trim().replace(/\s/g, "");
  const n = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s;
  return n && /^-?\d*\.?\d+$/.test(n) ? Number(n) : null;
}

/** Cycle ids: "2026-Q4" or "2026". */
export const currentCycle = (day = today()) => `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`;

export function cycleRange(cycle: string): { start: string; end: string } {
  const y = cycle.slice(0, 4);
  const q = Number(cycle.split("-Q")[1]);
  if (!q) return { start: `${y}-01-01`, end: `${y}-12-31` };
  const last = q * 3;
  return { start: `${y}-${pad(last - 2)}-01`, end: `${y}-${pad(last)}-${last === 6 || last === 9 ? 30 : 31}` };
}

/** Cycles offered when writing an objective: last year to next year. */
export function cycleOptions(day = today()): string[] {
  const y = Number(day.slice(0, 4));
  return [y + 1, y, y - 1].flatMap((n) => [`${n}`, ...[4, 3, 2, 1].map((q) => `${n}-Q${q}`)]);
}

/** 0-100, whichever way the key result goes (from 80 to 100, or from 12 down to 5). */
export function krProgress(k: Pick<KeyResult, "start" | "target" | "current">): number {
  if (k.target === k.start) return k.current === k.target ? 100 : 0;
  return clamp(((k.current - k.start) / (k.target - k.start)) * 100);
}

/** Weighted mean of the key results. */
export function okrProgress(o: Pick<Okr, "keyResults">): number {
  const total = o.keyResults.reduce((s, k) => s + Math.max(0, k.weight), 0);
  if (!o.keyResults.length) return 0;
  if (!total) return o.keyResults.reduce((s, k) => s + krProgress(k), 0) / o.keyResults.length;
  return o.keyResults.reduce((s, k) => s + krProgress(k) * Math.max(0, k.weight), 0) / total;
}

/** Share of the cycle already gone (0-100). */
export function expectedProgress(cycle: string, day = today()): number {
  const { start, end } = cycleRange(cycle);
  return clamp(((days(start, day) + 1) / (days(start, end) + 1)) * 100);
}

/** Progress against the time gone: up to 10 points behind is in line, up to 30 at risk, then late. */
export function healthOf(o: Pick<Okr, "keyResults" | "cycle">, day = today()): Health {
  const p = okrProgress(o);
  if (p >= 100) return "completato";
  const gap = expectedProgress(o.cycle, day) - p;
  return gap <= 10 ? "in_linea" : gap <= 30 ? "a_rischio" : "in_ritardo";
}

/** Open, in a running cycle, and nobody updated it lately. */
export function isStale(o: Pick<Okr, "closed" | "cycle" | "checkIns" | "createdAt">, day = today()): boolean {
  const { start, end } = cycleRange(o.cycle);
  if (o.closed || day < start || day > end) return false;
  const last = [start, o.createdAt.slice(0, 10), ...o.checkIns.map((c) => c.at)].reduce((a, b) => (b > a ? b : a));
  return days(last, day) > STALE_DAYS;
}

/** The objective and everything under it: none of them can be its parent. */
export function descendants(list: Pick<Okr, "id" | "parentId">[], id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const o of list)
      if (o.parentId && out.has(o.parentId) && !out.has(o.id)) {
        out.add(o.id);
        grew = true;
      }
  }
  return out;
}

export interface OkrNode {
  okr: Okr;
  children: OkrNode[];
}

/** Alignment tree: an objective whose parent isn't in the list is a root. */
export function okrTree(list: Okr[]): OkrNode[] {
  const ids = new Set(list.map((o) => o.id));
  const rank = (o: Okr) => LEVELS.indexOf(o.level);
  const node = (o: Okr, seen: Set<string>): OkrNode => ({
    okr: o,
    children: list.filter((c) => c.parentId === o.id && !seen.has(c.id)).map((c) => node(c, new Set([...seen, c.id]))),
  });
  return list
    .filter((o) => !o.parentId || !ids.has(o.parentId))
    .sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, "it"))
    .map((o) => node(o, new Set([o.id])));
}

/** What's wrong with an objective before saving (Italian, translated by the page). */
export function okrErrors(o: Okr): string[] {
  const out: string[] = [];
  if (!o.title.trim()) out.push("Scrivi l'obiettivo");
  if (!o.ownerId) out.push("Scegli l'owner");
  if (o.level === "team" && !o.team) out.push("Scegli il team");
  if (!o.keyResults.length) out.push("Aggiungi almeno un key result");
  if (o.keyResults.some((k) => !k.title.trim())) out.push("Scrivi il testo di ogni key result");
  if (o.keyResults.some((k) => k.start === k.target)) out.push("In ogni key result partenza e target devono essere diversi");
  return out;
}

/** New values of the key results, with the check-in added to the history. */
export function checkIn(o: Okr, values: Record<string, number>, c: { by?: string; confidence: Confidence; note?: string; at?: string }): Okr {
  const keyResults = o.keyResults.map((k) => (k.id in values ? { ...k, current: values[k.id]! } : k));
  const at = c.at ?? today();
  const entry: CheckIn = { id: uid("ci"), at, by: c.by, confidence: c.confidence, ...(c.note?.trim() && { note: c.note.trim() }), progress: Math.round(okrProgress({ keyResults })) };
  return { ...o, keyResults, checkIns: [...o.checkIns, entry], updatedAt: at };
}

export const newKr = (): KeyResult => ({ id: uid("kr"), title: "", kind: "numero", start: 0, target: 100, current: 0, weight: 1 });
export const newOkr = (p: Partial<Okr> = {}): Okr => ({ id: uid("okr"), title: "", cycle: currentCycle(), level: "persona", ownerId: "", ownerName: "", keyResults: [newKr()], checkIns: [], createdAt: today(), updatedAt: today(), ...p });

/** Average progress, count per health and stale ones of a list. */
export function okrStats(list: Okr[], day = today()) {
  const open = list.filter((o) => !o.closed);
  const by = (h: Health) => list.filter((o) => healthOf(o, day) === h).length;
  return {
    n: list.length,
    progress: list.length ? list.reduce((s, o) => s + okrProgress(o), 0) / list.length : 0,
    completato: by("completato"),
    in_linea: by("in_linea"),
    a_rischio: by("a_rischio"),
    in_ritardo: by("in_ritardo"),
    stale: open.filter((o) => isStale(o, day)).length,
  };
}
