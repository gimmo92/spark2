import { PERSON_COLUMNS, personRow, type AskContext, type AskSource, type AskTable } from "@spark/core";
import { HEALTH_LABEL, LEVEL_LABEL, healthOf, isStale, okrProgress, type Okr } from "./okr";

/** OKR table of Ask my data: one row per objective. */
function tables(ctx: AskContext): AskTable[] {
  return [
    {
      id: "okr",
      label: "OKR",
      hint: "Una riga per obiettivo OKR; persona = responsabile dell'obiettivo; team_okr = team a cui appartiene l'obiettivo",
      columns: [
        ...PERSON_COLUMNS,
        { key: "obiettivo", label: "Obiettivo", type: "testo" },
        { key: "livello", label: "Livello", type: "categoria" },
        { key: "team_okr", label: "Team dell'obiettivo", type: "categoria" },
        { key: "ciclo", label: "Ciclo", type: "categoria" },
        { key: "progresso", label: "Progresso", type: "percentuale" },
        { key: "stato", label: "Stato", type: "categoria" },
        { key: "da_aggiornare", label: "Da aggiornare", type: "si_no", hint: "Nessun check-in da più di 14 giorni" },
        { key: "chiuso", label: "Chiuso", type: "si_no" },
      ],
      rows: ((ctx.data.okrs ?? []) as Okr[]).map((o) => ({
        ...personRow(ctx, o.ownerId),
        obiettivo: o.title,
        livello: LEVEL_LABEL[o.level],
        team_okr: o.team,
        ciclo: o.cycle,
        progresso: Math.round(okrProgress(o)),
        stato: HEALTH_LABEL[healthOf(o, ctx.today)],
        da_aggiornare: isStale(o, ctx.today),
        chiuso: !!o.closed,
      })),
    },
  ];
}

export const okrAsk: AskSource = { tables, examples: [{ text: "Quali OKR sono in ritardo?", collection: "okrs" }] };
