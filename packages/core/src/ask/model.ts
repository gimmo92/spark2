import type { Doc } from "../config";
import type { User } from "../people/data";

/**
 * Ask my data (dashboard): HR asks a question in natural language. Claude only receives the question
 * (people's names masked) and the shape of the tables (columns, values of the category columns) and
 * answers with an `AskQuery`; the browser runs it on the records the user may already read, so no
 * record leaves the app and every figure is computed, never generated.
 */

/** "categoria": its distinct values are sent to the model; "persona" / "testo": never sent. */
export type AskType = "categoria" | "persona" | "testo" | "numero" | "importo" | "percentuale" | "data" | "si_no";
export type AskValue = string | number | boolean | null | undefined;
export type AskRow = Record<string, AskValue>;

export interface AskColumn {
  key: string;
  label: string;
  type: AskType;
  hint?: string;
}

export interface AskTable {
  id: string;
  label: string;
  hint?: string;
  columns: AskColumn[];
  rows: AskRow[];
}

export interface AskContext {
  /** Collections as served to the user (already filtered by their permissions). */
  data: Record<string, Doc[]>;
  users: User[];
  /** yyyy-mm-dd */
  today: string;
}

/** Tables a module offers to Ask my data (`SparkModule.ask`). */
export interface AskSource {
  tables: (ctx: AskContext) => AskTable[] | Promise<AskTable[]>;
  /** Suggested questions, shown when `collection` has records. Italian, translated with tr(). */
  examples?: { text: string; collection: string }[];
}

export const ASK_OPS = ["uguale", "diverso", "contiene", "maggiore", "maggiore_uguale", "minore", "minore_uguale", "vuoto", "non_vuoto"] as const;
export const ASK_FUNCTIONS = ["conta", "conta_distinti", "somma", "media", "mediana", "minimo", "massimo", "quota", "divario_genere"] as const;
export const ASK_VIEWS = ["numero", "barre", "linea", "tabella"] as const;

export interface AskFilter {
  campo: string;
  op: (typeof ASK_OPS)[number];
  valori: string[];
}

export interface AskMeasure {
  etichetta: string;
  funzione: (typeof ASK_FUNCTIONS)[number];
  campo: string | null;
  /** "quota": rows counted as a share of the group's rows. */
  filtri: AskFilter[];
}

export interface AskQuery {
  titolo: string;
  tabella: string;
  filtri: AskFilter[];
  gruppo: string | null;
  /** Grouping by a date: one group per month or year. */
  periodo: "mese" | "anno" | null;
  /** None = list of records (`colonne`). */
  misure: AskMeasure[];
  colonne: string[];
  /** Column key, or "misura" for the first measure. */
  ordina: string | null;
  verso: "asc" | "desc";
  limite: number | null;
  vista: (typeof ASK_VIEWS)[number];
}

/** A view saved by a user (collection "askViews"): the query, run again on the current records. */
export interface AskView extends Doc {
  /** User id, or email for who has no user record. */
  owner: string;
  name: string;
  question: string;
  /** People's names in clear (it never goes back to the model). */
  query: AskQuery;
  createdAt: string;
  /** Added to a dashboard page (e.g. "assetto") instead of the saved views of Chiedi all'AI. */
  board?: string;
}

export interface AskResult {
  view: (typeof ASK_VIEWS)[number];
  columns: { label: string; type: AskType }[];
  rows: AskValue[][];
  /** Rows before `limite`. */
  total: number;
  /** Records the filters left. */
  matched: number;
}

const norm = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
const tokens = (v: unknown) => norm(v).split(/[^a-z0-9]+/).filter(Boolean);
const empty = (v: AskValue) => v === null || v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v));
const isNumeric = (t: AskType) => t === "numero" || t === "importo" || t === "percentuale";

function toNumber(s: string) {
  const t = s.replace(/[€%\s]/g, "");
  // 1.234,56 (Italian) or 1234.56
  const n = Number(/,\d+$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t);
  return t && Number.isFinite(n) ? n : undefined;
}

function matches(v: AskValue, want: string, type: AskType, contains: boolean): boolean {
  if (type === "persona") {
    // any order, first or last name alone
    const have = tokens(v);
    const need = tokens(want);
    return need.length > 0 && need.every((t) => have.includes(t));
  }
  if (type === "si_no") return (v === true) === ["si", "true", "1"].includes(norm(want));
  if (isNumeric(type)) return toNumber(want) === v;
  if (type === "data") return String(v).startsWith(want);
  return contains ? norm(v).includes(norm(want)) : norm(v) === norm(want);
}

export function testFilter(f: AskFilter, row: AskRow, col: AskColumn): boolean {
  const v = row[col.key];
  if (f.op === "vuoto") return empty(v);
  if (f.op === "non_vuoto") return !empty(v);
  if (f.op === "diverso") return !f.valori.some((x) => !empty(v) && matches(v, x, col.type, false));
  if (empty(v)) return false;
  if (f.op === "uguale" || f.op === "contiene") return f.valori.some((x) => matches(v, x, col.type, f.op === "contiene"));
  const raw = f.valori[0] ?? "";
  let a: string | number = String(v);
  let b: string | number = raw;
  if (isNumeric(col.type)) {
    const n = toNumber(raw);
    if (n === undefined || typeof v !== "number") return false;
    [a, b] = [v, n];
  } else if (col.type === "data") [a, b] = [String(v).slice(0, raw.length), raw];
  return f.op === "maggiore" ? a > b : f.op === "maggiore_uguale" ? a >= b : f.op === "minore" ? a < b : a <= b;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** Column that tells men and women apart ("Uomo" / "Donna"), needed by "divario_genere". */
export const GENDER_KEY = "genere";

function measure(m: AskMeasure, rows: AskRow[], cols: Map<string, AskColumn>): AskValue {
  if (m.funzione === "conta") return rows.length;
  if (m.funzione === "quota") {
    if (!rows.length) return null;
    const ok = rows.filter((r) => m.filtri.every((f) => testFilter(f, r, cols.get(f.campo)!)));
    return (ok.length / rows.length) * 100;
  }
  const key = m.campo!;
  const values = rows.map((r) => r[key]).filter((v) => !empty(v));
  if (m.funzione === "conta_distinti") return new Set(values.map(norm)).size;
  const nums = values.filter((v): v is number => typeof v === "number");
  if (m.funzione === "divario_genere") {
    const of = (g: string) => mean(rows.filter((r) => r[GENDER_KEY] === g).map((r) => r[key]).filter((v): v is number => typeof v === "number" && Number.isFinite(v)));
    const men = of("Uomo");
    const women = of("Donna");
    return men && women !== null ? ((men - women) / men) * 100 : null;
  }
  // earliest / latest date
  if (cols.get(key)!.type === "data") {
    const dates = values.map(String).sort();
    return (m.funzione === "minimo" ? dates[0] : dates.at(-1)) ?? null;
  }
  if (!nums.length) return null;
  if (m.funzione === "somma") return nums.reduce((s, x) => s + x, 0);
  if (m.funzione === "media") return mean(nums);
  const sorted = [...nums].sort((a, b) => a - b);
  if (m.funzione === "minimo") return sorted[0];
  if (m.funzione === "massimo") return sorted[sorted.length - 1];
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function measureType(m: AskMeasure, cols: Map<string, AskColumn>): AskType {
  if (m.funzione === "quota" || m.funzione === "divario_genere") return "percentuale";
  if (m.funzione === "conta" || m.funzione === "conta_distinti") return "numero";
  return cols.get(m.campo!)?.type ?? "numero";
}

/** The model's query, checked against the table; null when it refers to something that doesn't exist. */
export function checkQuery(q: AskQuery, tables: AskTable[]): AskTable | null {
  const t = tables.find((x) => x.id === q.tabella);
  if (!t) return null;
  const cols = new Map(t.columns.map((c) => [c.key, c]));
  const known = (k: string) => cols.has(k);
  const filters = [...q.filtri, ...q.misure.flatMap((m) => m.filtri)];
  if (!filters.every((f) => known(f.campo))) return null;
  if (q.gruppo && !known(q.gruppo)) return null;
  if (!q.colonne.every(known)) return null;
  for (const m of q.misure) {
    if (m.funzione === "conta" || m.funzione === "quota") continue;
    const col = m.campo ? cols.get(m.campo) : undefined;
    if (!col) return null;
    if (m.funzione === "conta_distinti") continue;
    if (col.type === "data" && (m.funzione === "minimo" || m.funzione === "massimo")) continue;
    if (!isNumeric(col.type)) return null;
    if (m.funzione === "divario_genere" && !known(GENDER_KEY)) return null;
  }
  return t;
}

const compare = (a: AskValue, b: AskValue) => {
  if (empty(a) || empty(b)) return empty(a) && empty(b) ? 0 : empty(a) ? 1 : -1;
  return typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "it", { numeric: true });
};
/** Empty values last in both directions. */
const ordered = (dir: "asc" | "desc") => (a: AskValue, b: AskValue) => (empty(a) || empty(b) ? compare(a, b) : dir === "asc" ? compare(a, b) : -compare(a, b));

export function runQuery(q: AskQuery, t: AskTable): AskResult {
  const cols = new Map(t.columns.map((c) => [c.key, c]));
  const rows = t.rows.filter((r) => q.filtri.every((f) => testFilter(f, r, cols.get(f.campo)!)));
  const sort = ordered(q.verso);
  const cut = <T,>(list: T[]) => (q.limite && q.limite > 0 ? list.slice(0, q.limite) : list);

  // grouped figures, or one figure
  if (q.misure.length || q.gruppo) {
    const measures: AskMeasure[] = q.misure.length ? q.misure : [{ etichetta: "Totale", funzione: "conta", campo: null, filtri: [] }];
    const types = measures.map((m) => measureType(m, cols));
    if (!q.gruppo)
      return {
        view: measures.length === 1 ? "numero" : "tabella",
        columns: measures.map((m, i) => ({ label: m.etichetta, type: types[i] })),
        rows: [measures.map((m) => measure(m, rows, cols))],
        total: 1,
        matched: rows.length,
      };
    const col = cols.get(q.gruppo)!;
    const groups = new Map<string, { key: AskValue; rows: AskRow[] }>();
    for (const r of rows) {
      const raw = r[col.key];
      const key: AskValue = empty(raw) ? null : col.type === "data" && q.periodo ? String(raw).slice(0, q.periodo === "anno" ? 4 : 7) : raw;
      const id = String(key);
      const g = groups.get(id);
      if (g) g.rows.push(r);
      else groups.set(id, { key, rows: [r] });
    }
    const out: AskValue[][] = [...groups.values()].map((g) => [g.key, ...measures.map((m) => measure(m, g.rows, cols))]);
    const byGroup = col.type === "data" || (!!q.ordina && q.ordina !== "misura");
    out.sort((a, b) => (byGroup ? (col.type === "data" ? compare(a[0], b[0]) : sort(a[0], b[0])) : sort(a[1], b[1])));
    const chart = measures.length === 1 && out.length > 1;
    return {
      view: !chart || q.vista === "tabella" ? "tabella" : col.type === "data" && q.vista === "linea" ? "linea" : "barre",
      columns: [{ label: col.label, type: col.type === "data" ? "categoria" : col.type }, ...measures.map((m, i) => ({ label: m.etichetta, type: types[i] }))],
      rows: cut(out),
      total: out.length,
      matched: rows.length,
    };
  }

  // list of records
  const order = q.ordina && cols.has(q.ordina) ? q.ordina : null;
  const list = order ? [...rows].sort((a, b) => sort(a[order], b[order])) : rows;
  const shown = (q.colonne.length ? q.colonne : t.columns.slice(0, 5).map((c) => c.key)).map((k) => cols.get(k)!);
  return {
    view: "tabella",
    columns: shown.map((c) => ({ label: c.label, type: c.type })),
    rows: cut(list).map((r) => shown.map((c) => r[c.key])),
    total: list.length,
    matched: rows.length,
  };
}

const VALUES_MAX = 60;

/** What the model is told of a table: never a record. */
export const tableShape = (t: AskTable) => ({
  id: t.id,
  label: t.label,
  ...(t.hint && { hint: t.hint }),
  columns: t.columns.map((c) => {
    const values = c.type === "categoria" ? [...new Set(t.rows.map((r) => r[c.key]).filter((v) => !empty(v)).map(String))] : [];
    return { ...c, ...(values.length > 0 && values.length <= VALUES_MAX && { values: values.sort() }) };
  }),
});
export type AskShape = ReturnType<typeof tableShape>;

// ----- people's names never reach the model -----

/** Surnames that are also everyday words: masked only when capitalised. */
const WORDS = new Set(["costa", "conti", "sala", "monti", "villa", "porta", "corte", "serra", "ferro", "grande", "longo", "valle", "leone", "fiore", "bianco", "rosa", "basso", "alti", "piano", "parte", "media", "massimo", "totale", "gentile", "franco", "ricci", "testa", "mancini", "fabbri", "ferrari", "lista", "data", "anno", "mese", "team"]);

/** Every name in `people` found in the text becomes [P1], [P2]…; `found` (grown in place) keeps the originals. */
export function maskNames(text: string, people: string[], found: string[]): string {
  const token = (original: string) => {
    const i = found.findIndex((x) => norm(x) === norm(original));
    return `[P${(i >= 0 ? i : found.push(original) - 1) + 1}]`;
  };
  const names = new Set<string>();
  for (const p of people) for (const t of p.split(/[\s.@]+/)) if (t.length >= 3) names.add(norm(t));
  // runs of consecutive words that are all parts of names ("Mario Rossi")
  return text.replace(/\p{L}[\p{L}'’-]*(?:\s+\p{L}[\p{L}'’-]*)*/gu, (run) => {
    const parts = run.split(/(\s+)/);
    const isName = (w: string) => {
      const n = norm(w);
      if (!names.has(n)) return false;
      return !WORDS.has(n) || /^\p{Lu}/u.test(w);
    };
    let out = "";
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i].trim() || !isName(parts[i])) {
        out += parts[i];
        continue;
      }
      let end = i;
      while (end + 2 < parts.length && isName(parts[end + 2])) end += 2;
      out += token(parts.slice(i, end + 1).join(""));
      i = end;
    }
    return out;
  });
}

/** Puts the masked names back. */
export const unmask = (text: string, found: string[]) => text.replace(/\[P(\d+)\]/g, (m, n) => found[Number(n) - 1] ?? m);

export function unmaskQuery(q: AskQuery, found: string[]): AskQuery {
  const filters = (list: AskFilter[]) => list.map((f) => ({ ...f, valori: f.valori.map((v) => unmask(v, found)) }));
  return { ...q, titolo: unmask(q.titolo, found), filtri: filters(q.filtri), misure: q.misure.map((m) => ({ ...m, etichetta: unmask(m.etichetta, found), filtri: filters(m.filtri) })) };
}
