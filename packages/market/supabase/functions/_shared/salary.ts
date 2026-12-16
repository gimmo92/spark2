/**
 * Pay rules of the engine, applied in code (not left to the model): the model only reads the amounts
 * as the ad states them; this file turns them into gross annual full-time pay (RAL) or says why not.
 */

const PAY_WORDS = /\b(ral|retribuzione|stipendio|compenso|salario|salary|lordo|lordi|annui|annuo|mensili|netto|netti|inquadramento|ccnl)\b/i;
const MONEY = /(€|\beur\b|\beuro\b)/i;
const AMOUNT = /\d{1,3}(?:[.\s']\d{3})+(?:,\d+)?|\d{4,6}(?:,\d+)?|\b\d{1,3}(?:[.,]\d)?\s?(?:k|mila)\b/i;

/**
 * Cheap check before the model: does the text state a pay at all? An amount (25.000, 1800, 35k,
 * "30 mila") within 80 characters of a pay word or a currency sign. Ads without it never reach the
 * model (they are saved as excluded "senza RAL").
 */
export function hasPaySignal(text: string, structured?: { min?: unknown; max?: unknown; text?: unknown }): boolean {
  if (Number(structured?.min) > 0 || Number(structured?.max) > 0) return true;
  if (typeof structured?.text === "string" && /\d/.test(structured.text)) return true;
  const s = String(text ?? "");
  const re = new RegExp(AMOUNT.source, "gi");
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const around = s.slice(Math.max(0, m.index - 80), m.index + m[0].length + 80);
    if (MONEY.test(around) || PAY_WORDS.test(around)) return true;
  }
  return false;
}

export type Period = "annuo" | "mensile" | "orario" | "giornaliero" | "non_indicato";
export type Basis = "lordo" | "netto" | "non_indicato";

/** What the model reads from the ad (amounts as written, after "35k" → 35000). */
export interface PayAsStated {
  min: number | null;
  max: number | null;
  period: Period;
  basis: Basis;
  /** 13 or 14 when stated, else null (13 assumed). */
  months: number | null;
  /** Weekly hours stated for hourly pay, else null (40 assumed). */
  weeklyHours: number | null;
  partTime: boolean;
  /** Part-time share 1–99 when stated. */
  partTimePct: number | null;
}

export interface Annual {
  ok: boolean;
  /** Gross annual full-time pay. */
  min?: number;
  max?: number;
  mid?: number;
  monthsAssumed: boolean;
  issues: string[];
  /** Why the ad does not count, when !ok. */
  reason?: string;
}

export const MAX_RAL = 300_000;
export const MIN_RAL = 12_000;

const round = (n: number) => Math.round(n / 10) * 10;

export function annualPay(p: PayAsStated): Annual {
  const issues: string[] = [];
  const fail = (reason: string, monthsAssumed = false): Annual => ({ ok: false, reason, monthsAssumed, issues });
  let lo = p.min && p.min > 0 ? p.min : null;
  let hi = p.max && p.max > 0 ? p.max : null;
  if (lo == null && hi == null) return fail("senza_ral");
  if (lo == null) lo = hi;
  if (hi == null) hi = lo;
  if (lo! > hi!) [lo, hi] = [hi, lo];
  if (p.basis === "netto") return fail("netto");
  if (p.basis === "non_indicato") issues.push("lordo assunto: l'annuncio non dice se è lordo o netto");
  if (p.period === "giornaliero") return fail("tariffa_giornaliera");

  let period = p.period;
  if (period === "non_indicato") {
    // the order of magnitude says it: 1.500 is a month, 30.000 a year, 15 an hour
    period = hi! >= 8_000 ? "annuo" : hi! >= 400 ? "mensile" : "orario";
    issues.push(`periodo dedotto dall'importo: ${period}`);
  }
  const months = p.months === 13 || p.months === 14 ? p.months : null;
  const monthsAssumed = period !== "annuo" && months == null;
  if (monthsAssumed) issues.push("mensilità non indicate: assunte 13");
  const m = months ?? 13;
  let factor = 1;
  if (period === "mensile") factor = m;
  if (period === "orario") {
    const hours = p.weeklyHours && p.weeklyHours >= 10 && p.weeklyHours <= 48 ? p.weeklyHours : 40;
    if (!p.weeklyHours) issues.push("ore settimanali non indicate: assunte 40");
    factor = ((hours * 52) / 12) * m;
  }
  if (period === "annuo" && hi! < 5_000) return fail("importo_incoerente", monthsAssumed);
  if (period === "mensile" && hi! > 20_000) return fail("importo_incoerente", monthsAssumed);
  if (period === "orario" && hi! > 300) return fail("importo_incoerente", monthsAssumed);

  if (p.partTime) {
    if (!p.partTimePct || p.partTimePct <= 0 || p.partTimePct >= 100) return fail("part_time_senza_percentuale", monthsAssumed);
    factor *= 100 / p.partTimePct;
    issues.push(`part-time ${p.partTimePct}% riportato a tempo pieno`);
  }
  const min = round(lo! * factor);
  const max = round(hi! * factor);
  if (max > MAX_RAL) return fail("sopra_300k", monthsAssumed);
  if (min < MIN_RAL) return fail("importo_assurdo", monthsAssumed);
  if (max / min > 2.5) issues.push("intervallo molto ampio");
  return { ok: true, min, max, mid: round((min + max) / 2), monthsAssumed, issues };
}

/** Contracts whose pay is not comparable with an employee's RAL. */
export const NOT_COMPARABLE = new Set(["stage", "partita_iva"]);
