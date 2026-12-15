import { INPS_BY_QUALIFICA, INPS_BY_SECTION, INPS_YEAR } from "./inpsData";
import { ISTAT_CONTRACT_INDEX, ISTAT_LAST_MONTH } from "./istatData";
import { SES_BY_AGE, SES_BY_SECTION, SES_BY_SIZE, SES_BY_TENURE, SES_DISTRIBUTION, SES_OCCUPATIONS, SES_SECTIONS } from "./sesData";
import { AREAS, type BenchmarkScope } from "./benchmark";

/** Regions of each macro-area (INPS / ISTAT split). */
export const MACRO_AREAS: Record<string, string[]> = {
  "nord-ovest": ["Piemonte", "Valle d'Aosta", "Liguria", "Lombardia"],
  "nord-est": ["Trentino-Alto Adige", "Veneto", "Friuli-Venezia Giulia", "Emilia-Romagna"],
  centro: ["Toscana", "Umbria", "Marche", "Lazio"],
  "sud-isole": ["Abruzzo", "Molise", "Campania", "Puglia", "Basilicata", "Calabria", "Sicilia", "Sardegna"],
};

export const INPS_QUALIFICHE = ["Apprendisti", "Operai", "Impiegati", "Quadri", "Dirigenti"];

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
export function inpsQualifica(qualification: string | undefined) {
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
  const byQualifica = INPS_QUALIFICHE.map((q) => {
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

const pct = (ratio: number) => `${ratio >= 1 ? "+" : ""}${Math.round((ratio - 1) * 100)}%`;
const times = (ratio: number) => `${ratio.toFixed(2).replace(".", ",")}×`;

/**
 * Structure of pay from Eurostat's Structure of Earnings Survey (Italy) as text for the benchmark
 * prompt, per ISCO occupation group: spread of the distribution (first / ninth decile over the
 * median), effect of company size and of the sector. Ratios only: the levels come from INPS.
 */
export function sesReference() {
  const lines = Object.entries(SES_OCCUPATIONS).map(([id, name]) => {
    const [d1, med, d9] = SES_DISTRIBUTION[id] ?? [];
    const [small, mid, large] = SES_BY_SIZE[id] ?? [];
    const [young, middle, older, everyAge] = SES_BY_AGE[id] ?? [];
    const sectors = SES_BY_SECTION[id] ?? {};
    const all = sectors["*"];
    const parts = [
      d1 && med && d9 ? `distribuzione: 1° decile ${times(d1 / med)}, 9° decile ${times(d9 / med)} la mediana` : "",
      young && middle && older && everyAge ? `età rispetto alla media: sotto i 30 ${times(young / everyAge)}, 30–49 ${times(middle / everyAge)}, 50 e oltre ${times(older / everyAge)}` : "",
      small && (mid || large)
        ? `dimensione rispetto a 10–49 dipendenti: ${[mid && `50–249 ${pct(mid / small)}`, large && `250–499 ${pct(large / small)}`].filter(Boolean).join(", ")}`
        : "",
      all
        ? `settore rispetto alla media del gruppo: ${Object.entries(sectors)
            .filter(([s]) => s !== "*")
            .map(([s, v]) => `${SES_SECTIONS[s] ?? s} ${pct(v / all)}`)
            .join(", ")}`
        : "",
    ].filter(Boolean);
    return `- ${name}: ${parts.join("; ")}`;
  });
  const tenureLabels = ["meno di 1 anno", "1–5 anni", "6–9", "10–14", "15–19", "20–29", "30 e oltre"];
  const tenureAll = SES_BY_TENURE[7];
  const tenure = tenureAll
    ? `Anzianità nell'azienda (tutte le professioni, 2022), rispetto alla media: ${SES_BY_TENURE.slice(0, 7)
        .map((v, i) => (v ? `${tenureLabels[i]} ${times(v / tenureAll)}` : ""))
        .filter(Boolean)
        .join(", ")}.`
    : "";
  return [
    "Struttura delle retribuzioni Eurostat (indagine SES, Italia; distribuzione 2018 a tempo pieno, età, dimensione e settore 2022), per gruppo professionale: scegli il gruppo del ruolo.",
    ...lines,
    tenure,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Short names of the ISCO groups, for the UI. */
const SES_SHORT: Record<string, string> = {
  OC1: "Manager e direttori",
  OC2: "Specialisti",
  OC3: "Professioni tecniche",
  OC4: "Impiegati d'ufficio",
  OC5: "Commercio e servizi",
  OC7: "Operai specializzati",
  OC8: "Conduttori di impianti",
  OC9: "Professioni non qualificate",
};

/**
 * Eurostat reference shown next to a benchmark (SES 2022, Italy): mean annual gross pay of the
 * role's occupation group in the sector used (companies with 10+ employees), else in the scope's
 * company size, else in every sector. Undefined when the estimate gave no group (older figures).
 */
export function sesAverage(isco: string | undefined, section: string | undefined, scope: BenchmarkScope) {
  if (!isco || !SES_SHORT[isco]) return undefined;
  const group = SES_SHORT[isco];
  const bySection = SES_BY_SECTION[isco] ?? {};
  if (section && bySection[section]) return { group, context: SES_SECTIONS[section] ?? section, value: bySection[section], year: 2022 };
  const sizeIndex = { piccola: 0, media: 1, grande: 2 }[scope.size as string];
  const bySize = sizeIndex != null ? SES_BY_SIZE[isco]?.[sizeIndex] : undefined;
  if (bySize) return { group, context: ["10–49 dipendenti", "50–249 dipendenti", "250–499 dipendenti"][sizeIndex!]!, value: bySize, year: 2022 };
  return bySection["*"] ? { group, context: "Tutti i settori", value: bySection["*"], year: 2022 } : undefined;
}

/**
 * Contractual pay growth from ISTAT (index per employee, executives excluded) from the 2025 average
 * to the latest month, overall and per contract group, as text for the benchmark prompt: brings the
 * 2025 INPS levels up to date with the role's contract.
 */
export function istatReference() {
  const [y, m] = ISTAT_LAST_MONTH.split("-");
  const growth = (v: [string, number, number]) => pct(v[2] / v[1]);
  const all = ISTAT_CONTRACT_INDEX.Z2520;
  const groups = Object.entries(ISTAT_CONTRACT_INDEX)
    .filter(([id]) => id !== "Z2520")
    .map(([, v]) => `${v[0]} ${growth(v)}`)
    .join(", ");
  return [
    `Aggiornamento a oggi (ISTAT, retribuzioni contrattuali per dipendente esclusi i dirigenti, dalla media 2025 a ${m}/${y}): settore privato ${all ? growth(all) : "n.d."}.`,
    `Per contratto: ${groups}. Porta i livelli 2025 a oggi con l'aumento del contratto del ruolo (o del settore privato se il contratto non è indicato); 0% = contratto non ancora rinnovato.`,
  ].join("\n");
}
