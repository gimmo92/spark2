import { mapSteps, validate, wfId, type FieldType, type WfColumn, type WfField, type WfStep, type WorkflowDef } from "./model";
import type { LetterTemplate } from "../letters/data";

/** Ready-made workflows HR starts from (Workflow → Nuovo → da modello), then adapts. Italian content. */
export interface WfTemplate {
  id: string;
  name: string;
  description: string;
  build: () => Pick<WorkflowDef, "name" | "description" | "aboutPerson" | "starters" | "steps" | "triggers">;
}

const f = (label: string, type: FieldType, required = true, options?: string[]): WfField => ({ id: wfId("f"), label, type, required, ...(options && { options }) });
const reserved = (field: WfField): WfField => ({ ...field, private: true });
const col = (label: string, type: WfColumn["type"], options?: string[]): WfColumn => ({ id: wfId("c"), label, type, ...(options && { options }) });
/** Letter steps name the letter they expect: loading the examples links the template of Gestione Lettere with that name. */
const letter = (title: string): WfStep => ({ id: wfId(), kind: "lettera", title, role: "hr" });
const SCORE = ["1 · Insufficiente", "2 · Da migliorare", "3 · In linea", "4 · Oltre le attese", "5 · Eccellente"];

export const WF_TEMPLATES: WfTemplate[] = [
  {
    id: "salary-review",
    name: "Salary review",
    description: "Proposta di aumento del responsabile, approvazione della direzione HR oltre il 5%, gestionale e lettera",
    build: () => {
      const pct = f("Aumento %", "percentuale");
      return {
        name: "Salary review",
        description: "Ciclo degli aumenti",
        aboutPerson: true,
        starters: ["hr", "responsabile"],
        steps: [
          {
            id: wfId(),
            kind: "modulo",
            title: "Proposta di aumento",
            role: "responsabile",
            dueDays: 14,
            fields: [reserved(f("RAL attuale", "importo")), pct, reserved({ ...f("Nuova RAL", "calcolato"), formula: "{RAL attuale} * (1 + {Aumento %} / 100)" }), f("Decorrenza", "data"), f("Motivazione", "testo_lungo")],
          },
          {
            id: wfId(),
            kind: "condizione",
            title: "Aumento oltre il 5%?",
            field: pct.id,
            op: "gt",
            value: "5",
            yes: [{ id: wfId(), kind: "approvazione", title: "Approvazione del direttore HR", role: "hr", onReject: "indietro", dueDays: 5, description: "Aumento sopra la soglia del 5%: verifica fascia, posizione nella fascia e aumenti recenti" }],
            no: [{ id: wfId(), kind: "approvazione", title: "Approvazione HR business partner", role: "hr", onReject: "indietro", dueDays: 5 }],
          },
          { id: wfId(), kind: "gestionale", title: "Aggiorna gestionale paghe", role: "hr", description: "Inserire la nuova voce di aumento dalla decorrenza" },
          letter("Lettera di aumento"),
          { id: wfId(), kind: "notifica", title: "Comunica l'esito", to: ["responsabile"], subject: "{workflow}: completato", text: "L'aumento del {aumento %} per {persona} è stato registrato." },
        ],
      };
    },
  },
  {
    id: "role-change",
    name: "Cambio mansione o di livello",
    description: "Nuovo ruolo proposto dal responsabile, approvazione della direzione se cambia il livello, gestionale e lettera",
    build: () => {
      const levelChange = f("Cambia il livello?", "si_no");
      return {
        name: "Cambio mansione o di livello",
        aboutPerson: true,
        starters: ["responsabile", "hr"],
        steps: [
          {
            id: wfId(),
            kind: "modulo",
            title: "Nuovo ruolo",
            role: "responsabile",
            dueDays: 10,
            fields: [{ ...f("Ruolo attuale", "testo", false), prefill: "ruolo" }, f("Nuovo ruolo", "testo"), levelChange, f("Nuovo livello", "testo", false), f("Decorrenza", "data"), f("Motivazione", "testo_lungo")],
          },
          {
            id: wfId(),
            kind: "condizione",
            title: "Cambia il livello?",
            field: levelChange.id,
            op: "si",
            value: "",
            yes: [{ id: wfId(), kind: "approvazione", title: "Approvazione della direzione", role: "responsabile2", onReject: "indietro", dueDays: 5, escalateDays: 7, escalateTo: "hr", description: "Confronta ruolo attuale e nuovo, e la fascia" }],
            no: [{ id: wfId(), kind: "approvazione", title: "Approvazione HR business partner", role: "hr", onReject: "indietro", dueDays: 5 }],
          },
          { id: wfId(), kind: "gestionale", title: "Aggiorna ruolo e livello nel gestionale", role: "hr" },
          letter("Lettera di cambio mansione"),
        ],
      };
    },
  },
  {
    id: "training-request",
    name: "Richiesta di formazione esterna",
    description: "Il dipendente chiede un corso, approva il responsabile e, sopra un costo, l'HR",
    build: () => {
      const cost = f("Costo", "importo");
      return {
        name: "Richiesta di formazione esterna",
        aboutPerson: false,
        starters: ["dipendente"],
        steps: [
          { id: wfId(), kind: "modulo", title: "Richiesta", role: "richiedente", fields: [f("Corso", "testo"), f("Ente", "testo", false), cost, f("Data", "data", false), f("Perché ti serve", "testo_lungo"), f("Programma del corso", "allegato", false)] },
          { id: wfId(), kind: "approvazione", title: "Approvazione del responsabile", role: "responsabile", onReject: "fine", dueDays: 5 },
          {
            id: wfId(),
            kind: "condizione",
            title: "Costo oltre 1.000 €?",
            field: cost.id,
            op: "gt",
            value: "1000",
            yes: [{ id: wfId(), kind: "approvazione", title: "Approvazione HR", role: "hr", onReject: "fine", dueDays: 5 }],
            no: [],
          },
          { id: wfId(), kind: "notifica", title: "Conferma al dipendente", to: ["richiedente"], subject: "Richiesta di formazione approvata", text: "La tua richiesta per {corso} è stata approvata." },
        ],
      };
    },
  },
  {
    id: "onboarding",
    name: "Onboarding nuovo assunto",
    description: "Parte da solo quando si aggiunge una persona: attività di HR e responsabile prima e dopo il primo giorno",
    build: () => {
      const day = f("Primo giorno", "data");
      return {
        name: "Onboarding nuovo assunto",
        aboutPerson: true,
        starters: ["hr"],
        triggers: [{ id: wfId("t"), kind: "nuovo_utente" }],
        steps: [
          { id: wfId(), kind: "modulo", title: "Dati di ingresso", role: "hr", fields: [day, f("Postazione e dotazioni", "testo_lungo", false)] },
          { id: wfId(), kind: "gestionale", title: "Apri l'anagrafica nel gestionale", role: "hr" },
          { id: wfId(), kind: "modulo", title: "Piano del primo mese", role: "responsabile", dueDays: 7, fields: [f("Obiettivi del primo mese", "testo_lungo"), f("Buddy", "persona", false)] },
          { id: wfId(), kind: "scadenza", title: "Attendi il primo giorno", mode: "data", field: day.id },
          { id: wfId(), kind: "notifica", title: "Benvenuto", to: ["persona"], subject: "Benvenuto in {azienda}", text: "Ciao {persona}, benvenuto! Il tuo responsabile ti aspetta." },
          { id: wfId(), kind: "scadenza", title: "Dopo 30 giorni", mode: "giorni", days: 30 },
          { id: wfId(), kind: "modulo", title: "Feedback del primo mese", role: "responsabile", dueDays: 7, fields: [f("Come sta andando", "scelta", true, ["Molto bene", "Bene", "Da seguire"]), f("Note", "testo_lungo", false)] },
        ],
      };
    },
  },
  {
    id: "fixed-term-extension",
    name: "Proroga del contratto a termine",
    description: "HR segnala la scadenza, il responsabile decide proroga, trasformazione o fine, HR verifica i limiti di legge",
    build: () => {
      const decision = f("Decisione", "scelta", true, ["Proroga", "Trasformazione a tempo indeterminato", "Non rinnovare"]);
      return {
        name: "Proroga del contratto a termine",
        aboutPerson: true,
        starters: ["hr"],
        steps: [
          { id: wfId(), kind: "modulo", title: "Contratto in scadenza", role: "hr", fields: [f("Scadenza del contratto", "data"), f("Proroghe già fatte", "numero"), f("Mesi già lavorati a termine", "numero")] },
          { id: wfId(), kind: "modulo", title: "Decisione del responsabile", role: "responsabile", dueDays: 10, fields: [decision, f("Durata della proroga (mesi)", "numero", false), f("Motivazione", "testo_lungo")] },
          {
            id: wfId(),
            kind: "condizione",
            title: "Non rinnovare?",
            field: decision.id,
            op: "eq",
            value: "Non rinnovare",
            yes: [{ id: wfId(), kind: "notifica", title: "Avvisa HR della fine del rapporto", to: ["hr"], subject: "{persona}: contratto non rinnovato", text: "Il responsabile ha deciso di non rinnovare il contratto di {persona}, in scadenza il {scadenza del contratto}." }],
            no: [
              { id: wfId(), kind: "approvazione", title: "Verifica HR dei limiti di legge", role: "hr", onReject: "indietro", dueDays: 5, description: "Al massimo 4 proroghe e 24 mesi complessivi; oltre i 12 mesi serve una causale" },
              { id: wfId(), kind: "gestionale", title: "Aggiorna il contratto nel gestionale", role: "hr" },
              letter("Lettera di proroga del contratto"),
            ],
          },
        ],
      };
    },
  },
  {
    id: "offboarding",
    name: "Uscita e offboarding",
    description: "Ultimo giorno e motivo, passaggio di consegne, restituzione delle dotazioni, chiusura nel gestionale e intervista di uscita",
    build: () => {
      const last = f("Ultimo giorno", "data");
      return {
        name: "Uscita e offboarding",
        aboutPerson: true,
        starters: ["hr"],
        steps: [
          { id: wfId(), kind: "modulo", title: "Dati dell'uscita", role: "hr", fields: [last, f("Motivo", "scelta", true, ["Dimissioni", "Fine contratto", "Pensionamento", "Risoluzione consensuale", "Licenziamento"]), reserved(f("Note riservate", "testo_lungo", false))] },
          { id: wfId(), kind: "modulo", title: "Passaggio di consegne", role: "responsabile", dueDays: 7, fields: [f("Attività da passare e a chi", "testo_lungo"), f("Dotazioni da restituire", "testo_lungo", false)] },
          { id: wfId(), kind: "modulo", title: "Intervista di uscita", role: "persona", dueDays: 7, fields: [f("Motivo principale", "scelta", false, ["Crescita professionale", "Retribuzione", "Rapporto con il responsabile", "Equilibrio vita-lavoro", "Motivi personali", "Altro"]), f("Cosa miglioreresti", "testo_lungo", false)] },
          { id: wfId(), kind: "scadenza", title: "Attendi l'ultimo giorno", mode: "data", field: last.id },
          { id: wfId(), kind: "gestionale", title: "Chiudi l'anagrafica e calcola le competenze finali", role: "hr" },
          { id: wfId(), kind: "notifica", title: "Disattiva gli accessi", to: ["hr"], subject: "{persona}: disattiva gli accessi", text: "Oggi è l'ultimo giorno di {persona}: disattiva gli accessi e ritira le dotazioni." },
        ],
      };
    },
  },
  {
    id: "job-architecture",
    name: "Nuovo ruolo e job description",
    description: "Il responsabile chiede un nuovo ruolo, HR scrive la job description e propone il livello, approva la direzione",
    build: () => ({
      name: "Nuovo ruolo e job description",
      description: "Job architecture",
      aboutPerson: false,
      starters: ["responsabile", "hr"],
      steps: [
        { id: wfId(), kind: "modulo", title: "Richiesta del nuovo ruolo", role: "richiedente", fields: [f("Titolo del ruolo", "testo"), { ...f("Team", "scelta"), optionsFrom: "team" }, f("Responsabilità principali", "testo_lungo"), f("Competenze richieste", "testo_lungo", false)] },
        { id: wfId(), kind: "modulo", title: "Job description e livello", role: "hr", dueDays: 10, fields: [f("Job description", "testo_lungo"), f("Livello proposto", "testo"), f("Punteggio di job grading", "numero", false)] },
        { id: wfId(), kind: "approvazione", title: "Approvazione della direzione", role: "responsabile2", onReject: "indietro", dueDays: 7 },
        { id: wfId(), kind: "notifica", title: "Ruolo approvato", to: ["richiedente"], subject: "Ruolo {titolo del ruolo} approvato", text: "Il ruolo {titolo del ruolo} è stato approvato al livello {livello proposto}." },
      ],
    }),
  },
  {
    id: "appraisal",
    name: "Valutazione annuale della performance",
    description: "Autovalutazione, valutazione del responsabile, calibrazione HR e colloquio di feedback",
    build: () => ({
      name: "Valutazione annuale della performance",
      description: "Appraisal",
      aboutPerson: true,
      starters: ["hr"],
      steps: [
        { id: wfId(), kind: "modulo", title: "Autovalutazione", role: "persona", dueDays: 14, fields: [f("Risultati dell'anno", "testo_lungo"), f("Autovalutazione complessiva", "scelta", true, SCORE), f("Cosa vorresti sviluppare", "testo_lungo", false)] },
        { id: wfId(), kind: "modulo", title: "Valutazione del responsabile", role: "responsabile", dueDays: 14, fields: [f("Valutazione complessiva", "scelta", true, SCORE), f("Punti di forza", "testo_lungo"), f("Aree di sviluppo", "testo_lungo"), reserved(f("Potenziale", "scelta", true, ["Basso", "Medio", "Alto"]))] },
        { id: wfId(), kind: "approvazione", title: "Calibrazione HR", role: "hr", onReject: "indietro", dueDays: 10, description: "Allinea le valutazioni tra i team" },
        { id: wfId(), kind: "modulo", title: "Colloquio di feedback", role: "responsabile", dueDays: 14, fields: [f("Data del colloquio", "data"), f("Azioni concordate", "testo_lungo")] },
        { id: wfId(), kind: "notifica", title: "Valutazione conclusa", to: ["persona"], subject: "La tua valutazione {workflow} è conclusa", text: "Ciao {persona}, la tua valutazione è conclusa. Azioni concordate: {azioni concordate}." },
      ],
    }),
  },
  {
    id: "feedback-360",
    name: "Feedback 360°",
    description: "La persona propone i valutatori, il responsabile li approva, HR avvia la raccolta e il responsabile restituisce i risultati",
    build: () => ({
      name: "Feedback 360°",
      aboutPerson: true,
      starters: ["hr", "responsabile"],
      steps: [
        { id: wfId(), kind: "modulo", title: "Proposta dei valutatori", role: "persona", dueDays: 7, fields: [f("Colleghi", "testo_lungo"), f("Collaboratori", "testo_lungo", false), f("Altri interlocutori", "testo_lungo", false)] },
        { id: wfId(), kind: "approvazione", title: "Approvazione dei valutatori", role: "responsabile", onReject: "indietro", dueDays: 5 },
        { id: wfId(), kind: "gestionale", title: "Avvia la raccolta in Valutazioni", role: "hr", description: "Crea la valutazione 360° con i valutatori approvati, risposte anonime" },
        { id: wfId(), kind: "scadenza", title: "Tempo per rispondere", mode: "giorni", days: 21 },
        { id: wfId(), kind: "modulo", title: "Restituzione dei risultati", role: "responsabile", dueDays: 14, fields: [f("Data del colloquio", "data"), f("Punti di forza emersi", "testo_lungo"), f("Azioni di sviluppo", "testo_lungo")] },
      ],
    }),
  },
  {
    id: "skills-mapping",
    name: "Mappatura delle competenze",
    description: "La persona si autovaluta sulle competenze del ruolo, il responsabile conferma il livello e indica i gap",
    build: () => {
      const table: WfField = { ...f("Competenze", "tabella"), columns: [col("Competenza", "testo"), col("Livello atteso", "scelta", ["1", "2", "3", "4", "5"]), col("Livello attuale", "scelta", ["1", "2", "3", "4", "5"])] };
      return {
        name: "Mappatura delle competenze",
        description: "Skill",
        aboutPerson: true,
        starters: ["hr", "responsabile"],
        steps: [
          { id: wfId(), kind: "modulo", title: "Autovalutazione delle competenze", role: "persona", dueDays: 10, fields: [{ ...f("Ruolo", "testo", false), prefill: "ruolo" }, table] },
          { id: wfId(), kind: "modulo", title: "Verifica del responsabile", role: "responsabile", dueDays: 10, editFields: [table.id], fields: [f("Gap principali", "testo_lungo"), f("Formazione suggerita", "testo_lungo", false)] },
          { id: wfId(), kind: "notifica", title: "Gap pronti per la formazione", to: ["hr"], subject: "{persona}: competenze mappate", text: "La mappatura di {persona} è conclusa. Gap principali: {gap principali}." },
        ],
      };
    },
  },
  {
    id: "learning-plan",
    name: "Piano di formazione sui gap",
    description: "Il responsabile pianifica i corsi sui gap della persona, HR approva sopra il budget e li inserisce nel piano",
    build: () => {
      const total = f("Costo totale", "importo");
      return {
        name: "Piano di formazione sui gap",
        description: "Learning plans",
        aboutPerson: true,
        starters: ["responsabile", "hr"],
        steps: [
          {
            id: wfId(),
            kind: "modulo",
            title: "Piano dei corsi",
            role: "responsabile",
            dueDays: 14,
            fields: [{ ...f("Corsi", "tabella"), columns: [col("Corso", "testo"), col("Gap da colmare", "testo"), col("Trimestre", "scelta", ["Q1", "Q2", "Q3", "Q4"]), col("Costo", "importo")] }, total],
          },
          {
            id: wfId(),
            kind: "condizione",
            title: "Oltre 2.000 €?",
            field: total.id,
            op: "gt",
            value: "2000",
            yes: [{ id: wfId(), kind: "approvazione", title: "Approvazione HR", role: "hr", onReject: "indietro", dueDays: 7 }],
            no: [],
          },
          { id: wfId(), kind: "gestionale", title: "Inserisci i corsi nel piano di formazione", role: "hr" },
          { id: wfId(), kind: "notifica", title: "Piano condiviso", to: ["persona"], subject: "Il tuo piano di formazione", text: "Ciao {persona}, il tuo piano di formazione è pronto: lo trovi nel tuo profilo." },
        ],
      };
    },
  },
  {
    id: "career-plan",
    name: "Piano di carriera",
    description: "Il responsabile propone il prossimo ruolo e le azioni di sviluppo, la persona commenta, HR approva",
    build: () => ({
      name: "Piano di carriera",
      description: "Career plans",
      aboutPerson: true,
      starters: ["responsabile", "hr"],
      steps: [
        {
          id: wfId(),
          kind: "modulo",
          title: "Percorso proposto",
          role: "responsabile",
          dueDays: 14,
          fields: [{ ...f("Ruolo attuale", "testo", false), prefill: "ruolo" }, f("Ruolo obiettivo", "testo"), f("Orizzonte", "scelta", true, ["Entro 1 anno", "1-2 anni", "3 anni o più"]), f("Competenze da sviluppare", "testo_lungo"), f("Azioni di sviluppo", "testo_lungo")],
        },
        { id: wfId(), kind: "modulo", title: "Commenti della persona", role: "persona", dueDays: 7, fields: [f("Ti interessa questo percorso?", "si_no"), f("Commenti", "testo_lungo", false)] },
        { id: wfId(), kind: "approvazione", title: "Approvazione HR", role: "hr", onReject: "indietro", dueDays: 7 },
        { id: wfId(), kind: "notifica", title: "Piano approvato", to: ["persona", "responsabile"], subject: "Piano di carriera approvato", text: "Il piano di carriera di {persona} verso {ruolo obiettivo} è approvato." },
      ],
    }),
  },
  {
    id: "band-exception",
    name: "Eccezione alla fascia retributiva",
    description: "Retribuzione proposta fuori dalla fascia del livello: motivazione, approvazione della direzione e dell'HR",
    build: () => ({
      name: "Eccezione alla fascia retributiva",
      description: "Salary bands",
      aboutPerson: true,
      starters: ["responsabile", "hr"],
      steps: [
        {
          id: wfId(),
          kind: "modulo",
          title: "Proposta fuori fascia",
          role: "responsabile",
          dueDays: 10,
          fields: [
            reserved(f("RAL proposta", "importo")),
            reserved(f("Massimo della fascia", "importo")),
            reserved({ ...f("Oltre il massimo %", "calcolato"), formula: "({RAL proposta} - {Massimo della fascia}) / {Massimo della fascia} * 100" }),
            f("Motivazione", "testo_lungo"),
          ],
        },
        { id: wfId(), kind: "approvazione", title: "Approvazione della direzione", role: "responsabile2", onReject: "fine", dueDays: 7 },
        { id: wfId(), kind: "approvazione", title: "Approvazione HR", role: "hr", onReject: "fine", dueDays: 7, description: "Verifica l'effetto sul gap di genere della categoria" },
        { id: wfId(), kind: "gestionale", title: "Aggiorna la retribuzione nel gestionale", role: "hr" },
      ],
    }),
  },
  {
    id: "pay-transparency-request",
    name: "Richiesta di informazioni retributive",
    description: "Il dipendente chiede il proprio livello retributivo e le medie per genere della categoria (direttiva UE 2023/970, art. 7), HR risponde entro 2 mesi",
    build: () => ({
      name: "Richiesta di informazioni retributive",
      description: "Salary transparency",
      aboutPerson: false,
      starters: ["dipendente"],
      steps: [
        { id: wfId(), kind: "modulo", title: "Richiesta", role: "richiedente", fields: [f("Informazioni richieste", "scelta", true, ["Il mio livello retributivo", "Le medie per genere della mia categoria", "Entrambi"]), f("Note", "testo_lungo", false)] },
        {
          id: wfId(),
          kind: "modulo",
          title: "Preparazione della risposta",
          role: "hr",
          dueDays: 60,
          fields: [f("Categoria di pari valore", "testo"), reserved(f("Retribuzione individuale", "importo")), f("Media uomini", "importo"), f("Media donne", "importo")],
        },
        letter("Lettera informativa sulla retribuzione"),
        { id: wfId(), kind: "notifica", title: "Risposta pronta", to: ["richiedente"], subject: "Risposta alla tua richiesta di informazioni retributive", text: "Ciao {richiedente}, la risposta alla tua richiesta è pronta: HR ti consegnerà la lettera." },
      ],
    }),
  },
  {
    id: "market-adjustment",
    name: "Adeguamento al mercato",
    description: "Retribuzione sotto il benchmark del ruolo: proposta del responsabile con compa-ratio, approvazioni e lettera",
    build: () => {
      const amount = reserved(f("Adeguamento proposto", "importo"));
      return {
        name: "Adeguamento al mercato",
        description: "Benchmark retributivi",
        aboutPerson: true,
        starters: ["responsabile", "hr"],
        steps: [
          {
            id: wfId(),
            kind: "modulo",
            title: "Proposta di adeguamento",
            role: "responsabile",
            dueDays: 10,
            fields: [
              reserved(f("RAL attuale", "importo")),
              reserved(f("Mediana di mercato", "importo")),
              reserved({ ...f("Compa-ratio %", "calcolato"), formula: "{RAL attuale} / {Mediana di mercato} * 100" }),
              amount,
              reserved({ ...f("Nuova RAL", "calcolato"), formula: "{RAL attuale} + {Adeguamento proposto}" }),
              f("Decorrenza", "data"),
              f("Rischio di uscita", "scelta", true, ["Basso", "Medio", "Alto"]),
              f("Motivazione", "testo_lungo"),
            ],
          },
          { id: wfId(), kind: "approvazione", title: "Approvazione HR", role: "hr", onReject: "indietro", dueDays: 7 },
          {
            id: wfId(),
            kind: "condizione",
            title: "Oltre 3.000 €?",
            field: amount.id,
            op: "gt",
            value: "3000",
            yes: [{ id: wfId(), kind: "approvazione", title: "Approvazione della direzione", role: "responsabile2", onReject: "fine", dueDays: 7 }],
            no: [],
          },
          { id: wfId(), kind: "gestionale", title: "Aggiorna gestionale paghe", role: "hr" },
          letter("Lettera di aumento"),
        ],
      };
    },
  },
];

type Base = ReturnType<WfTemplate["build"]>;

/**
 * Workflows built from templates, ready to save ("Carica i workflow di esempio").
 * Letter steps are linked to the letter template with their title (from `letters`, else from `examples`,
 * which are then returned in `addLetters`); a workflow that still doesn't validate is saved as a draft.
 */
export function exampleWorkflows(templates: (WfTemplate & { module?: string })[], letters: Pick<LetterTemplate, "id" | "name">[], examples: LetterTemplate[] = [], now = new Date().toISOString()) {
  const addLetters: LetterTemplate[] = [];
  const find = (title: string) => {
    const key = title.trim().toLowerCase();
    const have = [...letters, ...addLetters].find((l) => l.name.trim().toLowerCase() === key);
    if (have) return have.id;
    const ex = examples.find((l) => l.name.trim().toLowerCase() === key);
    if (ex) addLetters.push(ex);
    return ex?.id;
  };
  const defs: WorkflowDef[] = templates.map((t) => {
    const b: Base = t.build();
    const steps = mapSteps(b.steps, (s) => (s.kind === "lettera" && !s.template ? { ...s, template: find(s.title) } : s));
    const ok = !validate({ ...b, steps }).length;
    return {
      ...b,
      steps,
      id: wfId("wf"),
      template: t.id,
      ...(t.module && { module: t.module }),
      status: ok ? "pubblicato" : "bozza",
      createdAt: now,
      ...(ok && { publishedAt: now }),
    };
  });
  return { defs, addLetters };
}
