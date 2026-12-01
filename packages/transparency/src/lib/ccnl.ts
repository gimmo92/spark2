import type { Doc } from "@spark/core";
import { LevelTaxonomy } from "./analysis/LevelTaxonomy";
import { yearsOfService } from "./analysis/RoleAnalyzer";
import type { Employee } from "./models/Employee";

/**
 * Official minimum pay of a CCNL (collection `ccnlTables`, one record per contract as named in the
 * payroll data). A row gives the monthly minimum of a level (one value, or one per seniority class)
 * or an annual guarantee (executives). Annual minimum = monthly × `mensilita`.
 */
export interface CcnlTableDoc extends Doc {
  /** CCNL name exactly as in the payroll data (column CCNL). */
  ccnl: string;
  /** Document the figures come from (agreement, date, pages). */
  source: string;
  /** Date from which the figures apply (YYYY-MM-DD). */
  validFrom?: string;
  /** Contract expiry, if known (shown: an expired CCNL keeps applying until renewed). */
  expires?: string;
  mensilita: number;
  /** Seniority classes: first class covers `first` years, then one class every `step` years. */
  classes?: { first: number; step: number };
  rows: CcnlRow[];
  note?: string;
  source_kind: "libreria" | "pdf" | "manuale";
  updatedAt: string;
  updatedBy?: string;
}

export interface CcnlRow {
  level: string;
  /** Monthly minimum, one value per seniority class (a single value when there are no classes). */
  monthly?: number[];
  /** Annual minimum guarantee (e.g. executives), used instead of the monthly figures. */
  annual?: number;
}

/** Level as written in the payroll data, normalised to compare with the table ("Livello 3" → "3"). */
export const levelKey = (raw: unknown) =>
  String(raw == null ? "" : LevelTaxonomy.displayLabel(raw))
    .replace(/^livello\s*/i, "")
    .trim()
    .toLowerCase();

export const classIndex = (years: number, classes: CcnlTableDoc["classes"], count: number) => {
  if (!classes || count <= 1) return 0;
  const i = years < classes.first ? 0 : Math.floor((years - classes.first) / Math.max(1, classes.step)) + 1;
  return Math.min(count - 1, i);
};

export interface MinimumCheck {
  monthly: number | null;
  annual: number;
  classNo: number | null;
}

/** Official minimum of a person under a table (null = level not in the table). */
export function minimumFor(table: CcnlTableDoc, e: Employee): MinimumCheck | null {
  const row = table.rows.find((r) => levelKey(r.level) === levelKey(e.level));
  if (!row) return null;
  if (row.annual != null) return { monthly: null, annual: row.annual, classNo: null };
  const values = (row.monthly ?? []).filter((v) => Number.isFinite(v) && v > 0);
  if (!values.length) return null;
  const i = classIndex(yearsOfService(e) ?? 0, table.classes, values.length);
  const monthly = values[i]!;
  return { monthly, annual: monthly * table.mensilita, classNo: values.length > 1 ? i + 1 : null };
}

/**
 * Official tables already read by Spark from the agreements (the user can still check and edit them).
 * `match`: words that identify the contract in the payroll data.
 */
export const CCNL_LIBRARY: (Omit<CcnlTableDoc, "id" | "ccnl" | "updatedAt" | "source_kind"> & { key: string; label: string; match: RegExp; executives: boolean })[] = [
  {
    key: "ania",
    executives: false,
    label: "Assicurativo ANIA – personale non dirigente (dal 1/12/2024)",
    match: /assicurativ|ania/i,
    source: "Ipotesi di intesa rinnovo CCNL ANIA 22/2/2017, 16/11/2022, Allegati 2/B e 2/D (assunti dal 18/12/1999), decorrenza 1/12/2024",
    validFrom: "2024-12-01",
    expires: "2024-12-31",
    mensilita: 14,
    classes: { first: 4, step: 3 },
    rows: [
      { level: "7", monthly: [2791.88, 2883.46, 2975.03, 3066.61, 3158.18, 3249.75, 3341.33, 3432.9] },
      { level: "6", monthly: [2358.69, 2432.05, 2505.41, 2578.76, 2652.12, 2725.47, 2798.83, 2872.18, 2945.54, 3018.89, 3092.25, 3165.61] },
      { level: "5", monthly: [2210.31, 2279.05, 2347.79, 2416.53, 2485.26, 2554.01, 2622.75, 2691.49, 2760.23, 2828.97, 2897.71, 2966.45] },
      { level: "4", monthly: [2085.35, 2150.2, 2215.06, 2279.91, 2344.77, 2409.62, 2474.47, 2539.33, 2604.18, 2669.04, 2733.89, 2798.75] },
      { level: "3", monthly: [1911.4, 1970.85, 2030.29, 2089.74, 2149.18, 2208.63, 2268.07, 2327.52, 2386.96, 2446.4, 2505.85, 2565.29] },
      { level: "2", monthly: [1746.19, 1800.5, 1854.8, 1909.11, 1963.42, 2017.72, 2072.03, 2126.33, 2180.64, 2234.95, 2289.25, 2343.56] },
      { level: "1", monthly: [1656.31, 1707.82, 1759.33, 1810.84, 1862.35, 1913.86, 1965.37, 2016.88, 2068.4, 2119.91, 2171.42, 2222.93] },
      // funzionari: stipendio liv. 7 + indennità del grado (Allegato 2/D), stessa classe di anzianità
      { level: "Funzionario 1° grado", monthly: [3086.48, 3247.76, 3409.03, 3570.31, 3731.58, 3823.15, 3914.73, 4006.3] },
      { level: "Funzionario 2° grado", monthly: [3269.9, 3435.17, 3600.43, 3765.69, 3930.95, 4022.52, 4114.1, 4205.67] },
      { level: "Funzionario 3° grado", monthly: [3440.96, 3609.04, 3777.11, 3945.18, 4113.25, 4204.82, 4296.4, 4387.97] },
    ],
    note: "Classi di anzianità calcolate dagli anni di servizio (cl. 1 = anni 1-4, poi ogni 3 anni). Per i funzionari l'indennità segue gli anni da funzionario: qui approssimati con gli anni di servizio.",
  },
  {
    key: "ania-dirigenti",
    executives: true,
    label: "Dirigenti imprese assicuratrici ANIA (accordo 2/7/2018)",
    match: /assicur|ania|fidia/i,
    source: "Accordo ANIA–FIDIA 2/7/2018, Allegato 1 Tabella A: trattamento economico minimo complessivo",
    validFrom: "2018-07-02",
    mensilita: 14,
    rows: [{ level: "Dirigente", annual: 70000 }],
  },
  {
    key: "metalmeccanico",
    executives: false,
    label: "Metalmeccanico industria (minimi dal 1/6/2024)",
    match: /metalmeccanic|federmeccanica/i,
    source: "CCNL 5/2/2021 Federmeccanica-Assistal / Fim-Fiom-Uilm, tabella minimi dal 1/6/2024",
    validFrom: "2024-06-01",
    expires: "2024-06-30",
    mensilita: 13,
    rows: [
      { level: "D1", monthly: [1559.11] },
      { level: "D2", monthly: [1728.95] },
      { level: "C1", monthly: [1766.3] },
      { level: "C2", monthly: [1803.64] },
      { level: "C3", monthly: [1931.64] },
      { level: "B1", monthly: [2070.45] },
      { level: "B2", monthly: [2221.25] },
      { level: "B3", monthly: [2479.81] },
      { level: "A1", monthly: [2539.22] },
    ],
    note: "Tabella del contratto: se l'adeguamento IPCA supera l'aumento in tabella (giugno 2023) i minimi effettivi sono più alti.",
  },
  {
    key: "federmanager",
    executives: true,
    label: "Dirigenti industria Federmanager (garanzia 2026)",
    match: /federmanager|industr/i,
    source: "Rinnovo Confindustria–Federmanager 13/11/2024, art. 3: trattamento minimo complessivo di garanzia 80.000 € dal 2025, 85.000 € dal 2026",
    validFrom: "2026-01-01",
    mensilita: 13,
    rows: [{ level: "Dirigente", annual: 85000 }],
    note: "Il minimo di garanzia si confronta con il trattamento economico annuo complessivo del dirigente (qui la RAL a tempo pieno).",
  },
  // Tables read from the agreements filed at CNEL (2026-12-01). "Mensilità da verificare" = not stated in the document read.
  {
    key: "terziario",
    executives: false,
    label: "Terziario Confcommercio (minimi dal 1/11/2026)",
    match: /terziario|commercio|confcommercio|distribuzione/i,
    source: "CCNL Terziario Distribuzione Servizi Confcommercio, testo unico 3/2/2026, tabella minimi dal 1/11/2026, p. 363",
    validFrom: "2026-11-01",
    mensilita: 14,
    rows: [
      { level: "Quadro", monthly: [3044.98] },
      { level: "1", monthly: [2558.8] },
      { level: "2", monthly: [2280.93] },
      { level: "3", monthly: [2022.31] },
      { level: "4", monthly: [1816.68] },
      { level: "5", monthly: [1689.63] },
      { level: "6", monthly: [1568.09] },
      { level: "7", monthly: [1420.2] },
      { level: "Operatore di vendita 1", monthly: [1750.08] },
      { level: "Operatore di vendita 2", monthly: [1548.81] },
    ],
    note: "Minimo = paga base + altri elementi + contingenza/EDR. Prossimo aumento dal 1/2/2027.",
  },
  {
    key: "dirigenti-terziario",
    executives: true,
    label: "Dirigenti terziario Manageritalia (minimo dal 1/1/2026)",
    match: /commerc|terziar|manageritalia|confcommercio/i,
    source: "Ipotesi di rinnovo 5/11/2025 Confcommercio–Manageritalia, art. 3 minimo contrattuale mensile, p. 3",
    validFrom: "2026-01-01",
    mensilita: 14,
    rows: [{ level: "Dirigente", monthly: [4660] }],
    note: "4.920 € dal 1/1/2027, 5.140 € dal 1/1/2028. Mensilità da verificare.",
  },
  {
    key: "studi-professionali",
    executives: false,
    label: "Studi professionali Confprofessioni (minimi dal 1/12/2026)",
    match: /studi professionali|confprofessioni/i,
    source: "CCNL Studi professionali 16/2/2024, art. 140 tabella retributiva unica, tranche dal 1/12/2026, pp. 72-73",
    validFrom: "2026-12-01",
    mensilita: 14,
    rows: [
      { level: "Quadro", monthly: [2436.76] },
      { level: "1", monthly: [2156.38] },
      { level: "2", monthly: [1878.26] },
      { level: "3S", monthly: [1742.2] },
      { level: "3", monthly: [1726.37] },
      { level: "4S", monthly: [1674.1] },
      { level: "4", monthly: [1614.12] },
      { level: "5", monthly: [1502.19] },
    ],
    note: "Escluso l'elemento nazionale di allineamento contrattuale (solo ex Confedertecnica assunti prima del 1/7/2004).",
  },
  {
    key: "turismo",
    executives: false,
    label: "Turismo Federalberghi (minimi da maggio 2026)",
    match: /turismo|federalberghi|alberghi|faita/i,
    source: "Ipotesi di rinnovo CCNL Turismo Federalberghi–Faita 5/7/2024, art. 152 paga base nazionale conglobata, maggio 2026, p. 42",
    validFrom: "2026-05-01",
    mensilita: 14,
    rows: [
      { level: "A", monthly: [2416.82] },
      { level: "B", monthly: [2237.53] },
      { level: "1", monthly: [2084.71] },
      { level: "2", monthly: [1905.4] },
      { level: "3", monthly: [1797.04] },
      { level: "4", monthly: [1695.69] },
      { level: "5", monthly: [1590.27] },
      { level: "6S", monthly: [1529.13] },
      { level: "6", monthly: [1507.45] },
      { level: "7", monthly: [1412.6] },
    ],
    note: "Prossimo aumento ad aprile 2027. Alberghi 1-2 stelle e campeggi minori: minimi ridotti (p. 43). Mensilità da verificare.",
  },
  {
    key: "chimico",
    executives: false,
    label: "Chimico-farmaceutico industria (TEM dal 1/7/2026)",
    match: /chimic|farmaceutic|federchimica|farmindustria/i,
    source: "Ipotesi di rinnovo 15/4/2025, trattamento economico minimo (TEM = minimo + IPO) dal 1/7/2026, p. 48",
    validFrom: "2026-07-01",
    mensilita: 13,
    rows: [
      { level: "A1", monthly: [3338.48] },
      { level: "A2", monthly: [3071.59] },
      { level: "A3", monthly: [3003.22] },
      { level: "B1", monthly: [2854.98] },
      { level: "B2", monthly: [2749.61] },
      { level: "C1", monthly: [2597.65] },
      { level: "C2", monthly: [2498.86] },
      { level: "D1", monthly: [2420.26] },
      { level: "D2", monthly: [2311.77] },
      { level: "D3", monthly: [2250.76] },
      { level: "E1", monthly: [2139.28] },
      { level: "E2", monthly: [2026.14] },
      { level: "E3", monthly: [1954.29] },
      { level: "E4", monthly: [1905.04] },
      { level: "F", monthly: [1821.46] },
    ],
    note: "Prossimo aumento dal 1/7/2027 (con EDR mensile fuori dal TEM). Mensilità da verificare.",
  },
  {
    key: "alimentare",
    executives: false,
    label: "Alimentare industria (minimi dal 1/1/2026)",
    match: /alimentar/i,
    source: "Accordo di rinnovo 1/3/2024, art. 51 tabella minimi tabellari (paga base) dal 1/1/2026, p. 38",
    validFrom: "2026-01-01",
    mensilita: 14,
    rows: [
      { level: "1S", monthly: [2770.85] },
      { level: "1", monthly: [2409.4] },
      { level: "2", monthly: [1987.8] },
      { level: "3A", monthly: [1746.84] },
      { level: "3", monthly: [1566.16] },
      { level: "4", monthly: [1445.65] },
      { level: "5", monthly: [1325.21] },
      { level: "6", monthly: [1204.74] },
    ],
    note: "Solo paga base: contingenza, EDR e IAR sono voci separate. Prossimo aumento dal 1/1/2027.",
  },
  {
    key: "edilizia",
    executives: false,
    label: "Edilizia industria (minimi dal 1/3/2026)",
    match: /edil|costruzion|ance/i,
    source: "Accordo di rinnovo 21/2/2025, Allegato 10 minimi di paga base e di stipendio (industria) dal 1/3/2026, p. 31",
    validFrom: "2026-03-01",
    expires: "2028-06-30",
    mensilita: 14,
    rows: [
      { level: "7", monthly: [2234.71] },
      { level: "6", monthly: [2011.23] },
      { level: "5", monthly: [1676.02] },
      { level: "4", monthly: [1564.31] },
      { level: "3", monthly: [1452.56] },
      { level: "2", monthly: [1307.31] },
      { level: "1", monthly: [1117.36] },
    ],
    note: "Contingenza ed EDR esclusi. 14 mensilità per gli impiegati; per gli operai gratifica e ferie passano dalla Cassa Edile (mensilità da verificare). Prossimo aumento dal 1/3/2027.",
  },
  {
    key: "gomma-plastica",
    executives: false,
    label: "Gomma plastica industria (minimi dal 1/1/2026)",
    match: /gomma|plastic|cavi elettrici/i,
    source: "Ipotesi di rinnovo 10/12/2025, art. 17 trattamento economico, par. A comma 3, minimi retributivi dal 1/1/2026, p. 31",
    validFrom: "2026-01-01",
    mensilita: 14,
    rows: [
      { level: "Q", monthly: [2497.83] },
      { level: "A", monthly: [2351.85] },
      { level: "B", monthly: [2218.74] },
      { level: "C", monthly: [2189.6] },
      { level: "D", monthly: [2162.08] },
      { level: "E", monthly: [2074.83] },
      { level: "F", monthly: [2021.12] },
      { level: "G", monthly: [1883.45] },
      { level: "H", monthly: [1796.11] },
      { level: "I", monthly: [1614.73] },
    ],
    note: "Un valore per lettera (i sottolivelli 1/2/3 hanno lo stesso minimo). Prossimo aumento dal 1/4/2027. Mensilità da verificare.",
  },
  {
    key: "logistica",
    executives: false,
    label: "Logistica, trasporto merci e spedizione (minimi dal 1/1/2026)",
    match: /logistic|trasporto merci|spedizion/i,
    source: "CCNL Logistica 6/12/2024 (testo definitivo 25/9/2025), minimi + EPA personale non viaggiante dal 1/1/2026, pp. 80-82",
    validFrom: "2026-01-01",
    mensilita: 14,
    rows: [
      { level: "Quadro", monthly: [2574.98] },
      { level: "1", monthly: [2411.46] },
      { level: "2", monthly: [2218.22] },
      { level: "3S", monthly: [2000.37] },
      { level: "3", monthly: [1946.84] },
      { level: "4", monthly: [1850.23] },
      { level: "4J", monthly: [1802.92] },
      { level: "5", monthly: [1761.64] },
      { level: "6", monthly: [1648.74] },
    ],
    note: "Minimo contrattuale + Elemento Professionale d'Area (EPA). Personale viaggiante con tabella propria (p. 81). Prossimo aumento dal 1/1/2027.",
  },
  {
    key: "telecomunicazioni",
    executives: false,
    label: "Telecomunicazioni (minimi dal 1/12/2026)",
    match: /telecomunicazion|\btlc\b/i,
    source: "Ipotesi di rinnovo 11/11/2025, Allegato 1: retribuzione contrattuale al 31/12/2025 + aumenti 1/1/2026 e 1/12/2026, pp. 100-101",
    validFrom: "2026-12-01",
    mensilita: 14,
    rows: [
      { level: "Quadro", monthly: [2611.59] },
      { level: "7", monthly: [2611.59] },
      { level: "6", monthly: [2378.51] },
      { level: "5S", monthly: [2108.93] },
      { level: "5", monthly: [2038.73] },
      { level: "4", monthly: [1887.02] },
      { level: "3", monthly: [1743.34] },
      { level: "2", monthly: [1596.04] },
      { level: "1", monthly: [1429.8] },
    ],
    note: "Calcolato dalla retribuzione al 31/12/2025 più gli aumenti (minimi, ex contingenza, EDR, elemento di settore). CRM/BPO con importi propri. Prossimo aumento dal 1/7/2027. Mensilità da verificare.",
  },
  {
    key: "credito",
    executives: false,
    label: "Credito ABI (stipendi dal 1/3/2026)",
    match: /credito|\babi\b|bancari/i,
    source: "CCNL ABI 23/11/2023 (testo coordinato 14/7/2025), Allegato 2 tabelle economiche, stipendio dal 1/3/2026, p. 296",
    validFrom: "2026-03-01",
    expires: "2026-03-31",
    mensilita: 13,
    rows: [
      { level: "QD4", monthly: [5160.06] },
      { level: "QD3", monthly: [4396.88] },
      { level: "QD2", monthly: [3965.48] },
      { level: "QD1", monthly: [3743.21] },
      { level: "3A4", monthly: [3341.9] },
      { level: "3A3", monthly: [3059.49] },
      { level: "3A2", monthly: [2890.41] },
      { level: "3A1", monthly: [2742.34] },
      { level: "Area unificata", monthly: [2479.45] },
    ],
    note: "QD = quadri direttivi 1°-4° livello, 3A = 3ª area professionale 1°-4° livello, area unificata = ex 1ª e 2ª area. Scatti esclusi. Rinnovo in trattativa.",
  },
  {
    key: "metalmeccanico-confapi",
    executives: false,
    label: "Metalmeccanico PMI Confapi (minimi dal 1/6/2024)",
    match: /confapi|unionmeccanica|metalmeccanic.*(pmi|piccola)/i,
    source: "Verbale di accordo 11/6/2024 Unionmeccanica Confapi – Fim, Fiom, Uilm (adeguamento IPCA 6,9%), minimi dal 1/6/2024, p. 1",
    validFrom: "2024-06-01",
    mensilita: 13,
    rows: [
      { level: "1", monthly: [1566.89] },
      { level: "2", monthly: [1730.47] },
      { level: "3", monthly: [1920] },
      { level: "4", monthly: [2003.23] },
      { level: "5", monthly: [2145.87] },
      { level: "6", monthly: [2300.75] },
      { level: "7", monthly: [2468.33] },
      { level: "8", monthly: [2684.27] },
      { level: "8Q", monthly: [2684.27] },
      { level: "9", monthly: [2985.18] },
      { level: "9Q", monthly: [2985.18] },
    ],
    note: "Ultimo accordo depositato al CNEL: possibili adeguamenti successivi non inclusi.",
  },
  {
    key: "multiservizi",
    executives: false,
    label: "Multiservizi / pulizie (minimi dal 1/10/2026)",
    match: /multiservizi|pulizi|servizi integrati/i,
    source: "Accordo integrativo 6/8/2025 al rinnovo 13/6/2025, art. 73, retribuzione base dal 1/10/2026 (minimo tabellare + contingenza), p. 2",
    validFrom: "2026-10-01",
    mensilita: 14,
    rows: [
      { level: "Quadro", monthly: [2326.78] },
      { level: "7", monthly: [2171.78] },
      { level: "6", monthly: [1944.23] },
      { level: "5", monthly: [1660.61] },
      { level: "4", monthly: [1561.7] },
      { level: "3", monthly: [1478.05] },
      { level: "2", monthly: [1403.17] },
      { level: "1", monthly: [1328.5] },
    ],
    note: "EDR 10,33 € mensili escluso. Prossimo aumento dal 1/5/2027. Mensilità da verificare.",
  },
  {
    key: "cooperative-sociali",
    executives: false,
    label: "Cooperative sociali (minimi dal 1/10/2025)",
    match: /cooperative sociali|coop.*social/i,
    source: "Ipotesi di rinnovo 24/1/2024, minimi conglobati art. 75 dal 1/10/2025 (tabella FP CISL p. 2, C1 verificato sul verbale CNEL)",
    validFrom: "2025-10-01",
    expires: "2025-12-31",
    mensilita: 13.5,
    rows: [
      { level: "A1", monthly: [1359.85] },
      { level: "A2", monthly: [1372.53] },
      { level: "B1", monthly: [1436.79] },
      { level: "C1", monthly: [1545.21] },
      { level: "C2", monthly: [1591.06] },
      { level: "C3", monthly: [1637.57] },
      { level: "D1", monthly: [1637.57] },
      { level: "D2", monthly: [1727.83] },
      { level: "D3", monthly: [1839.15] },
      { level: "E1", monthly: [1839.15] },
      { level: "E2", monthly: [1985.42] },
      { level: "F1", monthly: [2192.54] },
      { level: "F2", monthly: [2504.09] },
    ],
    note: "XIV mensilità al 50% (art. 79bis): 13,5 mensilità. Contratto in attesa di rinnovo.",
  },
];

/** Library tables that fit a CCNL name of the payroll data (executives' contracts only for executives). */
export const libraryFor = (ccnl: string) => {
  const executives = /dirigent/i.test(ccnl);
  return CCNL_LIBRARY.filter((t) => t.match.test(ccnl) && t.executives === executives);
};

/**
 * Annual minimum of a level under the Spark library table that fits a CCNL name (first class when
 * the table has seniority classes). Used as the floor of market benchmarks and shown next to them.
 */
export function libraryMinimum(ccnl: string | undefined, level: string | undefined) {
  if (!ccnl?.trim() || !level?.trim()) return undefined;
  for (const t of libraryFor(ccnl)) {
    const row = t.rows.find((r) => levelKey(r.level) === levelKey(level));
    const monthly = row?.monthly?.find((v) => Number.isFinite(v) && v > 0);
    const annual = row?.annual ?? (monthly ? monthly * t.mensilita : undefined);
    if (row && annual) return { annual: Math.round(annual), level: row.level, table: t.label, validFrom: t.validFrom };
  }
  return undefined;
}
