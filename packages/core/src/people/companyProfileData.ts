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

/** Company sectors (stored as text: never rename an entry, add new ones; owner 2026-12-16 added the finer ones). */
export const SECTORS = [
  "Manifatturiero",
  "Metalmeccanico",
  "Meccanica e macchinari",
  "Automotive e componentistica",
  "Aerospazio e difesa",
  "Elettronica ed elettrotecnica",
  "Siderurgia e metallurgia",
  "Chimico e farmaceutico",
  "Biotecnologie e dispositivi medici",
  "Cosmetica",
  "Gomma e plastica",
  "Carta e packaging",
  "Legno e arredamento",
  "Vetro e ceramica",
  "Alimentare",
  "Bevande e vino",
  "Agricoltura e zootecnia",
  "Moda e tessile",
  "Calzature e pelletteria",
  "Occhialeria e gioielleria",
  "Edilizia",
  "Materiali da costruzione",
  "Impiantistica",
  "Immobiliare",
  "Energia e utility",
  "Energie rinnovabili",
  "Oil & gas",
  "Acqua e ambiente",
  "Rifiuti e riciclo",
  "Commercio e retail",
  "Grande distribuzione",
  "Commercio all'ingrosso",
  "E-commerce",
  "Concessionarie e auto",
  "Logistica e trasporti",
  "Trasporto aereo e marittimo",
  "Tecnologia e software",
  "Servizi IT e system integration",
  "Telecomunicazioni",
  "Media ed editoria",
  "Pubblicità e comunicazione",
  "Intrattenimento e cultura",
  "Banche e finanza",
  "Fintech e pagamenti",
  "Assicurazioni",
  "Servizi professionali e consulenza",
  "Studi legali e notarili",
  "Studi commercialisti",
  "Ricerca e selezione del personale",
  "Facility e servizi alle imprese",
  "Vigilanza e sicurezza",
  "Pulizie e multiservizi",
  "Sanità",
  "Assistenza sociale e RSA",
  "Farmacie",
  "Turismo e ristorazione",
  "Hotel e ospitalità",
  "Sport e benessere",
  "Istruzione e formazione",
  "Pubblica amministrazione",
  "Non profit",
  "Cooperative",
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
