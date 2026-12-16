import { localeTag, tr } from "../i18n/i18n";

/** "Ruoli di mercato" talks to /api/market (Spark staff), which forwards to the Edge Function market-admin. */
export async function callMarket<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch("/api/market", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) }).catch(() => null);
  const out = (await r?.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r?.ok || !out || out.error) throw new Error(out?.error ?? "market_unreachable");
  return out;
}

export const MARKET_ERRORS: Record<string, string> = {
  market_config: "Motore di mercato non configurato: mancano MARKET_ADMIN_SECRET o l'indirizzo delle funzioni.",
  market_unreachable: "Il motore di mercato non risponde.",
  forbidden: "Riservato allo staff Spark.",
  name: "Scrivi il nome del ruolo.",
  ral: "RAL non valida.",
  nothing: "Nessuna modifica.",
  value: "Valore non valido.",
};
export const marketError = (e: unknown) => tr(MARKET_ERRORS[e instanceof Error ? e.message : ""] ?? "Operazione non riuscita.");

export interface SearchRoleRow {
  id: string;
  role_id: string;
  name: string;
  family: string;
  status: "attivo" | "in_pausa" | "proposto" | "archiviato";
  priority: "alta" | "media" | "bassa";
  priority_suggested: string | null;
  proposed_reason: string | null;
  target_obs: number;
  areas: string[];
  collected: string | null;
  with_pay: string | null;
  valid: string | null;
  internal: string | null;
  companies: string | null;
  last_posting: string | null;
  cost_30d: string | null;
  above_threshold: boolean | null;
  observations: number | null;
  confidence: string | null;
  alerts?: number;
}

export interface SearchRoleFull extends SearchRoleRow {
  aliases: string[];
  synonyms: string[];
  exclude: string[];
  sources: Sources;
}

export interface Sources {
  theirstack?: { enabled?: boolean };
  serp?: { enabled?: boolean; queries?: string[] };
  apify?: { enabled?: boolean; actor?: string; input?: unknown };
}

export interface Cell {
  cell_key: string;
  level: string | null;
  seniority: string | null;
  area_type: string;
  area: string;
  p10: number | null;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  p90: number | null;
  mean: number | null;
  n_postings: number;
  n_internal: number;
  n_companies: number;
  sources: string[];
  confidence: string | null;
  ccnl_premium_pct: string | null;
  published: boolean;
}

export interface Posting {
  raw_id: string;
  title: string;
  company: string | null;
  role_id?: string | null;
  role_name?: string | null;
  status: "ok" | "excluded";
  excluded_reason: string | null;
  ral_min: number | null;
  ral_max: number | null;
  level: string | null;
  level_min: string | null;
  level_max: string | null;
  level_reason: string | null;
  confidence: string | null;
  manual_override?: boolean;
  flagged?: boolean;
  flag_note?: string | null;
  months_assumed?: boolean;
  issues: string[] | null;
  url: string | null;
  source?: string;
  province?: string | null;
  published_at?: string;
}

export const STATUS_LABELS: Record<string, string> = { attivo: "Attivo", in_pausa: "In pausa", proposto: "Proposto", archiviato: "Archiviato" };
export const PRIORITY_LABELS: Record<string, string> = { alta: "Priorità alta", media: "Priorità media", bassa: "Priorità bassa" };
export const CONFIDENCE_LABELS: Record<string, string> = { alta: "Affidabilità alta", media: "Affidabilità media", bassa: "Affidabilità bassa" };
export const SOURCE_LABELS: Record<string, string> = { theirstack: "TheirStack", serp: "SerpApi", apify: "Apify", interni: "Dati clienti", anthropic: "Claude", enrichment: "Dati aziende" };
export const ALERT_LABELS: Record<string, string> = {
  mediana_sotto_minimo: "Mediana sotto il minimo CCNL",
  livelli_fuori_ordine: "Livello superiore pagato meno",
  seniority_fuori_ordine: "Seniority superiore pagata meno",
  range_anomalo: "Range P10–P90 anomalo",
};
export const REASON_LABELS: Record<string, string> = {
  senza_ral: "Senza RAL",
  netto: "Importo netto",
  tariffa_giornaliera: "Tariffa giornaliera",
  importo_incoerente: "Importo incoerente",
  part_time_senza_percentuale: "Part time senza percentuale",
  sopra_300k: "Sopra 300k",
  importo_assurdo: "Importo non plausibile",
  contratto_non_comparabile: "Stage o partita IVA",
  confidenza_bassa: "Confidenza bassa",
  sotto_minimo_ccnl: "Sotto il minimo CCNL",
  segnalato: "Segnalato",
  corretto_a_mano: "Escluso a mano",
  errore_normalizzazione: "Errore di lettura",
  rifiutato_dal_modello: "Non letto dal modello",
  risposta_troncata: "Lettura incompleta",
};
export const RUN_STATUS: Record<string, { label: string; tone: "green" | "amber" | "grey" | "blue" }> = {
  ok: { label: "OK", tone: "green" },
  zero: { label: "Zero righe", tone: "amber" },
  error: { label: "Errore", tone: "amber" },
  budget: { label: "Budget", tone: "amber" },
  running: { label: "In corso", tone: "blue" },
  skipped: { label: "Saltato", tone: "grey" },
};

export const num = (v: unknown) => (v == null || v === "" ? 0 : Number(v));
export const fmtInt = (v: unknown) => (v == null || v === "" ? "—" : Math.round(Number(v)).toLocaleString(localeTag()));
export const fmtEur = (v: unknown, digits = 0) =>
  v == null || v === "" ? "—" : `${Number(v).toLocaleString(localeTag(), { minimumFractionDigits: digits, maximumFractionDigits: digits })} €`;
export const fmtDate = (v: string | null | undefined, time = false) =>
  v ? new Date(v).toLocaleString(localeTag(), { day: "2-digit", month: "short", year: time ? undefined : "2-digit", ...(time && { hour: "2-digit", minute: "2-digit" }) }) : "—";
export const ralRange = (p: { ral_min: number | null; ral_max: number | null }) =>
  p.ral_min == null ? "—" : p.ral_min === p.ral_max ? fmtEur(p.ral_min) : `${fmtInt(p.ral_min)}–${fmtEur(p.ral_max)}`;
export const levelText = (p: { level: string | null; level_min: string | null; level_max: string | null }) =>
  p.level ?? (p.level_min ? (p.level_min === p.level_max ? p.level_min : `${p.level_min}–${p.level_max}`) : "—");
export const lines = (s: string) => s.split(/\n|,/).map((x) => x.trim()).filter(Boolean);
