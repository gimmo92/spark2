/**
 * Company profile (settings doc `org`): what the company does, its size, where it is and which
 * contracts it applies. Asked once by the welcome wizard (`SparkConfig.onboarding`) and editable in
 * La mia azienda → Modifica azienda; modules use it to tailor AI analyses and market benchmarks.
 */
export interface CompanyProfileData {
  /** What the company does, in a sentence. */
  activity?: string;
  /** Longer free description of the company (Modifica azienda). */
  description?: string;
  /** Company size band (same ids as the benchmark scope). */
  size?: CompanySize;
  /** Number of employees, if given. */
  employees?: number;
  /** Region of the headquarters (Italian regions). */
  region?: string;
  city?: string;
  /** Collective agreements applied. */
  ccnl?: string[];
  /** When the welcome wizard was completed. */
  completedAt?: string;
}

export type CompanySize = "" | "micro" | "piccola" | "media" | "grande";

export const COMPANY_SIZES: { id: CompanySize; label: string }[] = [
  { id: "micro", label: "Meno di 10 dipendenti" },
  { id: "piccola", label: "10–49 dipendenti" },
  { id: "media", label: "50–249 dipendenti" },
  { id: "grande", label: "250 dipendenti e oltre" },
];

/** Size band of a headcount. */
export const sizeOf = (n: number): CompanySize => (n < 10 ? "micro" : n < 50 ? "piccola" : n < 250 ? "media" : "grande");

export const SECTORS = [
  "Manifatturiero",
  "Metalmeccanico",
  "Chimico e farmaceutico",
  "Alimentare",
  "Moda e tessile",
  "Edilizia",
  "Energia e utility",
  "Commercio e retail",
  "Logistica e trasporti",
  "Tecnologia e software",
  "Telecomunicazioni",
  "Banche e finanza",
  "Assicurazioni",
  "Servizi professionali e consulenza",
  "Sanità",
  "Turismo e ristorazione",
  "Istruzione e formazione",
  "Non profit",
];

export const REGIONS = [
  "Abruzzo", "Basilicata", "Calabria", "Campania", "Emilia-Romagna", "Friuli-Venezia Giulia", "Lazio", "Liguria", "Lombardia", "Marche",
  "Molise", "Piemonte", "Puglia", "Sardegna", "Sicilia", "Toscana", "Trentino-Alto Adige", "Umbria", "Valle d'Aosta", "Veneto",
];

export const COMMON_CCNL = [
  "Metalmeccanico industria",
  "Commercio e terziario",
  "Chimico-farmaceutico",
  "Alimentare industria",
  "Tessile e abbigliamento",
  "Edilizia",
  "Logistica, trasporto merci e spedizione",
  "Telecomunicazioni",
  "Credito",
  "ANIA (assicurazioni)",
  "Studi professionali",
  "Turismo",
  "Dirigenti industria (Federmanager)",
  "Dirigenti commercio",
];

/** The profile as one line of context for the AI (Italian, empty fields left out). */
export function companyContext(sector: string, p: CompanyProfileData | undefined) {
  const size = COMPANY_SIZES.find((s) => s.id === p?.size)?.label;
  return [
    sector && `Settore: ${sector}`,
    p?.activity && `Attività: ${p.activity}`,
    p?.description && `Descrizione: ${p.description}`,
    (p?.employees || size) && `Dimensione: ${p?.employees ? `${p.employees} dipendenti` : size}`,
    p?.region && `Sede: ${[p.city, p.region].filter(Boolean).join(", ")}`,
    p?.ccnl?.length && `Contratti applicati: ${p.ccnl.join(", ")}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
