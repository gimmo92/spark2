/** One entry of the product analytics (`_activity`, server-only), shared by the server and the Spark panel. */
export interface ActivityEvent {
  /** When it happened (data saves: first save of the half hour). */
  at: string;
  /** Data saves: last save merged into this event. */
  last?: string;
  email: string;
  /** "visit" (first app load of the day) | "login" | "register" | "invite" | "data" | "ai:<feature>" */
  action: string;
  /** "data": the collection saved, with the counts of records created / changed / deleted. */
  collection?: string;
  created?: number;
  updated?: number;
  deleted?: number;
  /** "data": names of the records created. */
  names?: string[];
  /** Role searched, file read… */
  detail?: string;
  /** Done by Spark staff (hidden by default in the panel). */
  staff?: boolean;
}

/** GET /api/spark?activity=<days>: events of the period with the company and the person's name. */
export interface ActivityDTO {
  events: (ActivityEvent & { tenant?: string; name?: string })[];
  /** Multi-tenant apps: company names by id. */
  tenants: Record<string, string>;
  /** Multi-tenant apps: companies marked as test in the panel. */
  tests: string[];
  /** The period was cut at this many events. */
  truncated?: boolean;
}

/** What an action is called in the panel (Italian, translated where shown). */
export const ACTION_LABELS: Record<string, string> = {
  visit: "Visita",
  login: "Accesso",
  register: "Registrazione",
  invite: "Invito inviato",
  "ai:benchmark-search": "Ricerca benchmark",
  "ai:job-ads": "Ricerca annunci di lavoro",
  "ai:competitors": "Annunci dei concorrenti",
  "ai:job-grading": "Punteggi job grading con AI",
  "ai:job-leveling": "Livelli standard dei ruoli con AI",
  "ai:role-profiles": "Profili ruolo con AI",
  "ai:ccnl-extract": "Tabella CCNL da PDF",
  "ai:company-lookup": "Profilo azienda dal sito",
  "ai:skills": "Competenze generate con AI",
  "ai:column-mapping": "Abbinamento colonne con AI",
  "ai:workflow-assistant": "Assistente workflow con AI",
  "ai:ask": "Chiedi all'AI",
  "ai:letter-import": "Modello di lettera caricato",
  "letter:send": "Lettera inviata",
  "climate:open": "Analisi di clima aperta",
  "climate:close": "Analisi di clima chiusa",
  "climate:notify": "Email dell'analisi di clima",
  "workflow:start": "Workflow avviato",
  "workflow:step": "Passaggio di workflow completato",
};

/** Collections saved through /api/data, by the name shown in the panel. */
export const COLLECTION_LABELS: Record<string, string> = {
  users: "Utenti",
  settings: "Impostazioni",
  letters: "Lettere",
  askViews: "Chiedi all'AI (viste)",
  payAnalyses: "Dati retributivi",
  roleWeights: "Job grading",
  roleLevels: "Livelli standard",
  roleProfiles: "Profili ruolo",
  benchmarks: "Benchmark",
  ccnlTables: "Minimi CCNL",
  salaryReviewCycles: "Salary review (cicli)",
  salaryReviewSheets: "Salary review (schede)",
  salaryReviewHistory: "Salary review (storico)",
  schede: "Schede MBO",
  objectives: "Obiettivi MBO",
  presets: "Preset MBO",
  appraisals: "Valutazioni",
  appraisalForms: "Schede di valutazione",
  appraisalCalibrations: "Calibrazioni",
  skills: "Competenze",
  okrs: "OKR",
  wfDefinitions: "Workflow",
  wfRuns: "Workflow avviati",
};
