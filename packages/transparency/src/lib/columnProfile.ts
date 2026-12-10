import { MAPPING_UI_SECTIONS, COLUMN_ROLES, type ColumnMapping, type ColumnRole } from "./columnRoles";

/**
 * What the AI column matching sees of an uploaded file: per column its header and the shape of its
 * values, computed in the browser. Never the rows: text examples only for repeated values (sesso,
 * livello, qualifica…), so names and ids stay out; numbers only as a rounded min / median / max.
 */
export type ColumnProfile = {
  index: number;
  header: string;
  kind: "numero" | "testo" | "data" | "vuota";
  /** share of rows with a value, 0–100 */
  filled: number;
  distinct: number;
  /** repeated text values (max 12), only when the column has few distinct values */
  examples?: string[];
  /** numbers: rounded to 2 significant digits */
  min?: number;
  median?: number;
  max?: number;
};

/** Fields the AI may fill: the mapping screen's fields plus the single full-name column. */
export const AI_MAPPING_ROLES: ColumnRole[] = [
  COLUMN_ROLES.employeeName,
  ...MAPPING_UI_SECTIONS.flatMap((s) => s.fields.map((f) => f.role)),
];

const round2 = (n: number) => {
  if (!Number.isFinite(n) || n === 0) return 0;
  const p = Math.pow(10, Math.floor(Math.log10(Math.abs(n))) - 1);
  return Math.round(n / p) * p;
};

function asNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.replace(/[€\s]/g, "").replace(/%$/, "");
  if (!/^-?[\d.,]+$/.test(s)) return null;
  // Italian "1.234,56" and plain "1234.56"
  const norm = /,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

const isDate = (v: unknown) => v instanceof Date || (typeof v === "string" && /^\d{1,4}[/-]\d{1,2}[/-]\d{1,4}$/.test(v.trim()));

export function profileColumns(headers: unknown[], rows: unknown[][]): ColumnProfile[] {
  const sample = rows.slice(0, 2000);
  return headers.map((h, index) => {
    const header = String(h ?? "").trim();
    const values = sample.map((r) => r?.[index]).filter((v) => v != null && String(v).trim() !== "");
    const filled = sample.length ? Math.round((values.length / sample.length) * 100) : 0;
    if (!values.length) return { index, header, kind: "vuota", filled, distinct: 0 };
    const nums = values.map(asNumber);
    const dates = values.filter(isDate).length;
    const texts = values.map((v) => (v instanceof Date ? "" : String(v).trim().slice(0, 40)));
    const distinct = new Set(texts).size;
    if (dates >= values.length * 0.8) return { index, header, kind: "data", filled, distinct };
    const numeric = nums.filter((n): n is number => n != null);
    if (numeric.length >= values.length * 0.8) {
      const sorted = [...numeric].sort((a, b) => a - b);
      return {
        index,
        header,
        kind: "numero",
        filled,
        distinct,
        min: round2(sorted[0]),
        median: round2(sorted[Math.floor(sorted.length / 2)]),
        max: round2(sorted[sorted.length - 1]),
      };
    }
    // only categories (values repeated across people): never names, ids or free text
    const repeated = distinct <= 12 && distinct <= values.length / 2;
    return { index, header, kind: "testo", filled, distinct, ...(repeated && { examples: [...new Set(texts)].filter(Boolean) }) };
  });
}

/** Adds the AI proposal to the mapping: fields already matched and columns already used are kept. */
export function mergeAiMapping(current: ColumnMapping, proposal: ColumnMapping): { mapping: ColumnMapping; added: ColumnRole[] } {
  const mapping: ColumnMapping = { ...current };
  const used = new Set(Object.values(current).filter((i): i is number => i != null));
  const added: ColumnRole[] = [];
  for (const [role, col] of Object.entries(proposal) as [ColumnRole, number][]) {
    if (mapping[role] != null || used.has(col)) continue;
    mapping[role] = col;
    used.add(col);
    added.push(role);
  }
  return { mapping, added };
}
