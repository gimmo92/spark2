import { wfId, type FieldType, type WfField, type WorkflowDef } from "./model";

/** Ready-made workflows HR starts from (Workflow → Nuovo → da modello), then adapts. Italian content. */
export interface WfTemplate {
  id: string;
  name: string;
  description: string;
  build: () => Pick<WorkflowDef, "name" | "description" | "aboutPerson" | "starters" | "steps">;
}

const f = (label: string, type: FieldType, required = true, options?: string[]): WfField => ({ id: wfId("f"), label, type, required, ...(options && { options }) });

export const WF_TEMPLATES: WfTemplate[] = [
  {
    id: "salary-review",
    name: "Salary review",
    description: "Proposta di aumento del responsabile, approvazione HR oltre una soglia, gestionale e lettera",
    build: () => {
      const pct = f("Aumento %", "percentuale");
      return {
        name: "Salary review",
        description: "Ciclo degli aumenti",
        aboutPerson: true,
        starters: ["hr", "responsabile"],
        steps: [
          { id: wfId(), kind: "modulo", title: "Proposta di aumento", role: "responsabile", dueDays: 14, fields: [pct, f("Decorrenza", "data"), f("Motivazione", "testo_lungo")] },
          {
            id: wfId(),
            kind: "condizione",
            title: "Aumento oltre il 5%?",
            field: pct.id,
            op: "gt",
            value: "5",
            yes: [{ id: wfId(), kind: "approvazione", title: "Approvazione", role: "hr", onReject: "indietro", dueDays: 7, description: "Aumento sopra la soglia del 5%" }],
            no: [],
          },
          { id: wfId(), kind: "gestionale", title: "Aggiorna gestionale paghe", role: "hr", description: "Inserire la nuova voce di aumento dalla decorrenza" },
          { id: wfId(), kind: "lettera", title: "Lettera al dipendente", role: "hr" },
          { id: wfId(), kind: "notifica", title: "Comunica l'esito", to: ["responsabile"], subject: "{workflow}: completato", text: "L'aumento del {aumento %} per {persona} è stato registrato." },
        ],
      };
    },
  },
  {
    id: "training-request",
    name: "Richiesta di formazione",
    description: "Il dipendente chiede un corso, approva il responsabile e, sopra un costo, l'HR",
    build: () => {
      const cost = f("Costo", "importo");
      return {
        name: "Richiesta di formazione",
        aboutPerson: false,
        starters: ["dipendente"],
        steps: [
          { id: wfId(), kind: "modulo", title: "Richiesta", role: "richiedente", fields: [f("Corso", "testo"), f("Ente", "testo", false), cost, f("Data", "data", false), f("Perché ti serve", "testo_lungo")] },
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
    id: "promotion",
    name: "Promozione o cambio ruolo",
    description: "Proposta del responsabile, approvazione del suo responsabile e dell'HR, lettera",
    build: () => ({
      name: "Promozione o cambio ruolo",
      aboutPerson: true,
      starters: ["responsabile", "hr"],
      steps: [
        { id: wfId(), kind: "modulo", title: "Proposta", role: "responsabile", dueDays: 10, fields: [f("Nuovo ruolo", "testo"), f("Nuovo livello", "testo", false), f("Nuova RAL", "importo", false), f("Decorrenza", "data"), f("Motivazione", "testo_lungo")] },
        { id: wfId(), kind: "approvazione", title: "Approvazione di primo livello", role: "responsabile2", onReject: "indietro", dueDays: 7 },
        { id: wfId(), kind: "approvazione", title: "Approvazione HR", role: "hr", onReject: "indietro", dueDays: 7 },
        { id: wfId(), kind: "gestionale", title: "Aggiorna anagrafica e paghe", role: "hr" },
        { id: wfId(), kind: "lettera", title: "Lettera al dipendente", role: "hr" },
      ],
    }),
  },
  {
    id: "onboarding",
    name: "Onboarding nuovo assunto",
    description: "Attività di HR e responsabile prima e dopo il primo giorno",
    build: () => {
      const day = f("Primo giorno", "data");
      return {
        name: "Onboarding nuovo assunto",
        aboutPerson: true,
        starters: ["hr"],
        steps: [
          { id: wfId(), kind: "modulo", title: "Dati di ingresso", role: "hr", fields: [day, f("Postazione e dotazioni", "testo_lungo", false)] },
          { id: wfId(), kind: "gestionale", title: "Apri l'anagrafica nel gestionale", role: "hr" },
          { id: wfId(), kind: "modulo", title: "Piano del primo mese", role: "responsabile", dueDays: 7, fields: [f("Obiettivi del primo mese", "testo_lungo"), f("Buddy", "testo", false)] },
          { id: wfId(), kind: "scadenza", title: "Attendi il primo giorno", mode: "data", field: day.id },
          { id: wfId(), kind: "notifica", title: "Benvenuto", to: ["persona"], subject: "Benvenuto in {azienda}", text: "Ciao {persona}, benvenuto! Il tuo responsabile ti aspetta." },
          { id: wfId(), kind: "scadenza", title: "Dopo 30 giorni", mode: "giorni", days: 30 },
          { id: wfId(), kind: "modulo", title: "Feedback del primo mese", role: "responsabile", dueDays: 7, fields: [f("Come sta andando", "scelta", true, ["Molto bene", "Bene", "Da seguire"]), f("Note", "testo_lungo", false)] },
        ],
      };
    },
  },
];
