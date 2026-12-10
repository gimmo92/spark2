import { PERSON_COLUMNS, personRow, type AskContext, type AskSource, type AskTable } from "@spark/core";
import { OBJECTIVE_TYPES, SCHEDA_STATUSES, hasActuals, itemDef, payoutFor, schedaScore, typeOf, type ObjectiveDef, type Scheda } from "./mbo";

/** MBO tables of Ask my data: one row per person and scheda, one per person and objective. */
function tables(ctx: AskContext): AskTable[] {
  const schede = (ctx.data.schede ?? []) as Scheda[];
  const catalog = (ctx.data.objectives ?? []) as ObjectiveDef[];
  const mbo = (ctx.data.settings ?? []).find((d) => d.id === "mbo") as { globalThresholdId?: string; globalThresholdActual?: number } | undefined;
  const gate = { objectiveId: mbo?.globalThresholdId, actual: mbo?.globalThresholdActual };
  const status = (s: Scheda) => SCHEDA_STATUSES.find((x) => x.value === s.status)?.label ?? s.status;
  // a collective scheda counts once per person
  const each = schede.flatMap((s) => s.assigneeIds.map((id) => ({ s, id })));
  return [
    {
      id: "schede_mbo",
      label: "Schede MBO",
      hint: "Una riga per persona e scheda obiettivi. Il payout è vuoto finché non ci sono consuntivi",
      columns: [
        ...PERSON_COLUMNS,
        { key: "scheda", label: "Scheda", type: "testo" },
        { key: "ciclo", label: "Ciclo", type: "categoria" },
        { key: "stato", label: "Stato", type: "categoria" },
        { key: "obiettivi", label: "Numero di obiettivi", type: "numero" },
        { key: "payout", label: "Payout %", type: "percentuale" },
        { key: "aggiornata", label: "Aggiornata il", type: "data" },
      ],
      rows: each.map(({ s, id }) => ({
        ...personRow(ctx, id),
        scheda: s.name,
        ciclo: s.cycle,
        stato: status(s),
        obiettivi: s.items.length,
        payout: hasActuals(s) ? schedaScore(catalog, s, gate) : null,
        aggiornata: s.updatedAt?.slice(0, 10),
      })),
    },
    {
      id: "obiettivi_mbo",
      label: "Obiettivi nelle schede MBO",
      hint: "Una riga per persona e obiettivo assegnato",
      columns: [
        ...PERSON_COLUMNS,
        { key: "obiettivo", label: "Obiettivo", type: "testo" },
        { key: "livello", label: "Livello", type: "categoria" },
        { key: "tipo", label: "Tipo", type: "categoria" },
        { key: "ciclo", label: "Ciclo", type: "categoria" },
        { key: "stato", label: "Stato della scheda", type: "categoria" },
        { key: "peso", label: "Peso %", type: "percentuale" },
        { key: "consuntivo", label: "Consuntivo", type: "numero" },
        { key: "payout", label: "Payout %", type: "percentuale" },
      ],
      rows: each.flatMap(({ s, id }) =>
        s.items.flatMap((it) => {
          const def = itemDef(catalog, it);
          if (!def) return [];
          return [
            {
              ...personRow(ctx, id),
              obiettivo: def.name,
              livello: def.category,
              tipo: OBJECTIVE_TYPES.find((t) => t.value === typeOf(def))?.label,
              ciclo: s.cycle,
              stato: status(s),
              peso: it.weight,
              consuntivo: it.actual,
              payout: it.actual == null ? null : payoutFor(def, it.actual),
            },
          ];
        }),
      ),
    },
  ];
}

export const mboAsk: AskSource = { tables, examples: [{ text: "Payout medio MBO per team", collection: "schede" }] };
