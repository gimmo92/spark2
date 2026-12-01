import { INPS_BY_QUALIFICA, INPS_BY_SECTION, INPS_YEAR } from "./inpsData";
import { AREAS, type BenchmarkScope } from "./benchmark";

/** Regions of each macro-area (INPS / ISTAT split). */
const MACRO_AREAS: Record<string, string[]> = {
  "nord-ovest": ["Piemonte", "Valle d'Aosta", "Liguria", "Lombardia"],
  "nord-est": ["Trentino-Alto Adige", "Veneto", "Friuli-Venezia Giulia", "Emilia-Romagna"],
  centro: ["Toscana", "Umbria", "Marche", "Lazio"],
  "sud-isole": ["Abruzzo", "Molise", "Campania", "Puglia", "Basilicata", "Calabria", "Sicilia", "Sardegna"],
};

const QUALIFICHE = ["Apprendisti", "Operai", "Impiegati", "Quadri", "Dirigenti"];

const eur = (n: number) => `${Math.round(n).toLocaleString("it-IT")} €`;

/** Average pay of a qualifica over some regions, weighted by workers. */
function average(qualifica: string, regions: string[]) {
  let workers = 0;
  let pay = 0;
  for (const r of regions) {
    const row = INPS_BY_QUALIFICA[qualifica]?.[r];
    if (!row) continue;
    workers += row[0];
    pay += row[0] * row[1];
  }
  return workers ? pay / workers : undefined;
}

/** The regions of a scope's geography (none = Italy as a whole). */
function scopeRegions(s: BenchmarkScope): string[] | undefined {
  if (s.area === "regione") return s.region && INPS_BY_QUALIFICA.Totale?.[s.region] ? [s.region] : undefined;
  return MACRO_AREAS[s.area];
}

/** INPS qualifica of a free-text qualification ("Impiegato", "quadri", "Dirigente industria"…). */
function inpsQualifica(qualification: string | undefined) {
  const q = qualification?.trim().toLowerCase() ?? "";
  if (q.startsWith("dirig")) return "Dirigenti";
  if (q.startsWith("quadr")) return "Quadri";
  if (q.startsWith("impieg")) return "Impiegati";
  if (q.startsWith("oper")) return "Operai";
  if (q.startsWith("appren")) return "Apprendisti";
  return undefined;
}

/**
 * INPS average annual pay of a qualification in the scope's geography (Italy when no region /
 * macro-area), shown next to a benchmark as its official reference. Undefined when the
 * qualification is unknown.
 */
export function inpsAverage(qualification: string | undefined, scope: BenchmarkScope) {
  const qualifica = inpsQualifica(qualification);
  if (!qualifica) return undefined;
  const regions = scopeRegions(scope);
  const local = regions && average(qualifica, regions);
  const value = local ?? INPS_BY_QUALIFICA[qualifica]?.Italia?.[1];
  if (!value) return undefined;
  const where = local ? (scope.area === "regione" ? scope.region! : AREAS.find((a) => a.id === scope.area)!.label) : "Italia";
  return { qualifica, where, value: Math.round(value), year: INPS_YEAR };
}

/**
 * Official averages from INPS (Osservatorio sui lavoratori dipendenti, private sector, full time
 * all year) as text for the benchmark prompt: average annual pay per qualifica in Italy and in the
 * scope's geography, and per ATECO section. Used as an anchor for the estimates.
 */
export function inpsReference(scope: BenchmarkScope) {
  const regions = scopeRegions(scope);
  const where = scope.area === "regione" ? scope.region : AREAS.find((a) => a.id === scope.area)?.label;
  const byQualifica = QUALIFICHE.map((q) => {
    const italy = INPS_BY_QUALIFICA[q]?.Italia?.[1];
    if (!italy) return "";
    const local = regions && average(q, regions);
    return `- ${q}: Italia ${eur(italy)}${local && where ? `; ${where} ${eur(local)}` : ""}`;
  }).filter(Boolean);
  const total = INPS_BY_SECTION.Totale?.[1];
  const bySection = Object.entries(INPS_BY_SECTION)
    .filter(([name]) => name !== "Totale")
    .map(([name, [, pay]]) => `- ${name}: ${eur(pay)}${total ? ` (${pay >= total ? "+" : ""}${Math.round((pay / total - 1) * 100)}% sulla media)` : ""}`);
  return [
    `Riferimento ufficiale INPS (anno ${INPS_YEAR}, dipendenti del settore privato a tempo pieno tutto l'anno; retribuzione imponibile media annua, comprende anche variabile, straordinari e mensilità aggiuntive):`,
    "Per qualifica:",
    ...byQualifica,
    "Per settore (sezione ATECO, tutte le qualifiche insieme):",
    ...bySection,
  ].join("\n");
}
