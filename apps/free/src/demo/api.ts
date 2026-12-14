// Demo of the locked modules: the answers to the app's own /api (which the demo never calls).
import { demoWorkflow, demoWorkflowAssistant, tr, type AskQuery, type DemoAnswer, type DemoRequest, type SparkModule, type User } from "@spark/core";
import { buildReport, reportList, type Appraisal, type AppraisalForm, type Calibration } from "@spark/appraisal";
import { demoCompensationApi } from "@spark/transparency";
import { DEFAULT_SKILL_SETTINGS, defaultBehaviours, type Skill } from "@spark/skills";
import { handleClimate, memoryStore, sampleClimate, type ClimateStore } from "@spark/climate";
import { COMPANY, SECTOR } from "./people";
import { PROFILE } from "./data";

const query = (q: Partial<AskQuery> & Pick<AskQuery, "titolo" | "tabella" | "vista">): AskQuery => ({ filtri: [], gruppo: null, periodo: null, misure: [], colonne: [], ordina: null, verso: "desc", limite: null, ...q });

/** The suggested questions of Ask my data (Italian text) and the query the assistant would write. */
const QUESTIONS: [string, AskQuery][] = [
  [
    "Quante persone ci sono in ogni team?",
    query({ titolo: "Persone per team", tabella: "persone", vista: "barre", gruppo: "team", filtri: [{ campo: "stato", op: "uguale", valori: ["Attivo"] }], misure: [{ etichetta: "Persone", funzione: "conta", campo: null, filtri: [] }], ordina: "misura" }),
  ],
  ["Payout medio MBO per team", query({ titolo: "Payout medio MBO per team", tabella: "schede_mbo", vista: "barre", gruppo: "team", misure: [{ etichetta: "Payout medio", funzione: "media", campo: "payout", filtri: [] }], ordina: "misura" })],
  ["Le 10 persone con la valutazione più alta", query({ titolo: "Le 10 persone con la valutazione più alta", tabella: "valutazioni", vista: "tabella", colonne: ["persona", "ruolo", "team", "indice"], ordina: "indice", limite: 10 })],
  [
    "Chi ha la formazione obbligatoria scaduta o mancante?",
    query({ titolo: "Formazione obbligatoria scaduta o mancante", tabella: "obblighi_formativi", vista: "tabella", filtri: [{ campo: "stato", op: "uguale", valori: ["Scaduto", "Mancante"] }], colonne: ["persona", "team", "corso", "stato", "scadenza"], ordina: "persona", verso: "asc" }),
  ],
  [
    "Divario retributivo tra uomini e donne per livello",
    query({ titolo: "Divario retributivo tra uomini e donne per livello", tabella: "retribuzioni", vista: "barre", gruppo: "livello", misure: [{ etichetta: "Divario", funzione: "divario_genere", campo: "ral", filtri: [] }], ordina: "misura" }),
  ],
  [
    "Quali OKR sono in ritardo?",
    query({ titolo: "OKR in ritardo", tabella: "okr", vista: "tabella", filtri: [{ campo: "stato", op: "uguale", valori: ["In ritardo"] }, { campo: "chiuso", op: "uguale", valori: ["No"] }], colonne: ["obiettivo", "persona", "team_okr", "progresso"], ordina: "progresso", verso: "asc" }),
  ],
  [
    "Quali workflow sono in ritardo?",
    query({ titolo: "Workflow in ritardo", tabella: "workflow", vista: "tabella", filtri: [{ campo: "in_ritardo", op: "uguale", valori: ["Sì"] }], colonne: ["workflow", "persona", "passaggio", "in_attesa_di", "avvio"], ordina: "avvio", verso: "asc" }),
  ],
];

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function ask(question: string): DemoAnswer {
  const q = QUESTIONS.find(([text]) => [norm(text), norm(tr(text))].includes(norm(question)));
  return { body: q ? { query: q[1] } : { query: null, messaggio: tr("Nella demo puoi provare le domande suggerite.") } };
}

function appraisalReport(r: DemoRequest): DemoAnswer {
  const all = () => true;
  const appraisals = ((r.data.appraisals ?? []) as Appraisal[]).filter((a) => a.status !== "bozza");
  const id = r.params.get("id");
  if (!id) return { body: reportList(appraisals, all) };
  const appraisal = appraisals.find((a) => a.id === id);
  if (!appraisal) return { status: 404, body: { error: "missing" } };
  return {
    body: buildReport({
      appraisal,
      forms: (r.data.appraisalForms ?? []) as AppraisalForm[],
      calibrations: (r.data.appraisalCalibrations ?? []) as Calibration[],
      skills: (r.data.skills ?? []) as Skill[],
      users: (r.data.users ?? []) as User[],
      visible: all,
      manage: true,
    }),
  };
}

/** Skills the generation proposes in the demo, per category. */
const PROPOSALS: Record<string, [name: string, description: string][]> = {
  Tecniche: [
    ["Lettura del disegno tecnico", "Interpreta disegni, quote e tolleranze."],
    ["Gestione delle non conformità", "Individua, registra e risolve gli scarti di processo."],
    ["Pianificazione della produzione", "Organizza tempi, materiali e carichi di lavoro."],
    ["Controllo dei costi", "Legge i costi del proprio ambito e propone risparmi."],
  ],
  Trasversali: [
    ["Ascolto attivo", "Comprende il punto di vista degli altri prima di rispondere."],
    ["Adattabilità", "Si adegua in fretta a cambi di priorità e di contesto."],
    ["Gestione del tempo", "Rispetta le scadenze e sa cosa viene prima."],
  ],
  Manageriali: [
    ["Delega", "Affida compiti chiari e ne segue l'avanzamento."],
    ["Feedback e sviluppo", "Dà riscontri frequenti e fa crescere le persone."],
    ["Gestione dei conflitti", "Affronta le tensioni nel team e trova un accordo."],
  ],
  Digitali: [
    ["Analisi dei dati", "Estrae e legge i dati per decidere meglio."],
    ["Uso del gestionale", "Usa il gestionale aziendale nelle attività quotidiane."],
  ],
  Lingue: [["Inglese tecnico", "Legge e scrive documentazione tecnica in inglese."]],
};
/** Category of any name → the proposals closest to it. */
function proposalsFor(category: string) {
  const c = category.toLowerCase();
  if (c.includes("manag") || c.includes("leader")) return PROPOSALS.Manageriali!;
  if (c.includes("digit")) return PROPOSALS.Digitali!;
  if (c.includes("soft") || c.includes("trasvers") || c.includes("relaz")) return PROPOSALS.Trasversali!;
  if (c.includes("lingu")) return PROPOSALS.Lingue!;
  return PROPOSALS.Tecniche!;
}

function generateSkills(r: DemoRequest): DemoAnswer {
  const roles = (r.body.roles ?? []) as string[];
  const categories = (r.body.categories ?? []) as string[];
  const taken = new Set(((r.body.existing ?? []) as string[]).map((n) => n.trim().toLowerCase()));
  const per = Number(r.body.perCategory) || 4;
  const skills = categories.flatMap((category) => {
    const list = proposalsFor(category);
    const transversal = list === PROPOSALS.Trasversali;
    const picked = list.filter(([name]) => !taken.has(name.toLowerCase())).slice(0, per);
    for (const [name] of picked) taken.add(name.toLowerCase());
    return picked.map(([name, description]) => ({
      name,
      description,
      category,
      behaviours: defaultBehaviours(DEFAULT_SKILL_SETTINGS, name),
      transversal,
      ...(transversal && { transversalLevel: 3 }),
      assignments: transversal ? [] : roles.map((target) => ({ kind: "ruolo" as const, target, level: 3 })),
    }));
  });
  return { body: { skills } };
}

/** Climate surveys of the demo, kept until the page is reloaded. */
let climate: ClimateStore | undefined;
function climateApi(r: DemoRequest): Promise<DemoAnswer> {
  const users = (r.data.users ?? []) as User[];
  climate ??= memoryStore(sampleClimate(users));
  return handleClimate(r, { userId: r.viewer.userId, users, manage: true, results: true }, climate);
}

export const demoApi =
  (modules: SparkModule[]) =>
  (r: DemoRequest): DemoAnswer | undefined | Promise<DemoAnswer | undefined> => {
    const get = r.method === "GET";
    switch (r.path) {
      case "/api/invites": {
        const users = (r.data.users ?? []) as User[];
        return get ? { body: { invites: users.map((u) => ({ email: u.email, code: "", sent_at: u.createdAt, registered_at: u.createdAt })) } } : undefined;
      }
      case "/api/workflow":
        return demoWorkflow(r, modules, COMPANY);
      case "/api/workflow/assistant":
        // answered in the browser by simple rules: no AI call in the demo
        return demoWorkflowAssistant(r, modules);
      case "/api/appraisal/report":
        return appraisalReport(r);
      case "/api/skills/generate":
        return generateSkills(r);
      case "/api/climate":
        return climateApi(r);
      case "/api/ask":
        return ask(String(r.body.question ?? ""));
      case "/api/letters/send":
        // no email leaves the demo: the letter counts as sent
        return { body: { ok: true } };
    }
    if (r.path.startsWith("/api/transparency/")) return demoCompensationApi(r, { sector: SECTOR, profile: PROFILE });
    return undefined;
  };
