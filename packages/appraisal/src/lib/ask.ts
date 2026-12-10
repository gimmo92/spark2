import { PERSON_COLUMNS, personRow, type AskContext, type AskSource, type AskTable } from "@spark/core";
import type { ReportDTO, ReportListDTO } from "./report";

/** Latest appraisals read. */
const MAX = 4;

async function get<T>(url: string): Promise<T | null> {
  const r = await fetch(url, { cache: "no-store" });
  return r.ok ? ((await r.json()) as T) : null;
}

/** Appraisal tables of Ask my data, from the report route: only the people the user may see, no reviewers. */
async function tables(ctx: AskContext): Promise<AskTable[]> {
  if (!ctx.data.appraisals?.length) return [];
  const list = await get<ReportListDTO>("/api/appraisal/report");
  const found = await Promise.all((list?.appraisals ?? []).slice(0, MAX).map((a) => get<ReportDTO>(`/api/appraisal/report?id=${encodeURIComponent(a.id)}`)));
  const reports = found.filter((r): r is ReportDTO => !!r);
  return [
    {
      id: "valutazioni",
      label: "Risultati delle valutazioni",
      hint: "Una riga per persona valutata e valutazione. Indice da 0 a 100",
      columns: [
        ...PERSON_COLUMNS,
        { key: "valutazione", label: "Valutazione", type: "categoria" },
        { key: "inizio", label: "Inizio della valutazione", type: "data" },
        { key: "indice", label: "Indice", type: "numero" },
        { key: "potenziale", label: "Potenziale", type: "categoria" },
        { key: "completate", label: "Schede completate", type: "numero" },
        { key: "previste", label: "Schede previste", type: "numero" },
      ],
      rows: reports.flatMap((r) =>
        r.people.map((p) => ({
          ...personRow(ctx, p.id),
          valutazione: r.appraisal.title,
          inizio: r.appraisal.startDate,
          indice: p.result.final ?? null,
          potenziale: p.result.potential,
          completate: p.result.completed,
          previste: p.result.total,
        })),
      ),
    },
    {
      id: "competenze_valutate",
      label: "Punteggi per competenza",
      hint: "Una riga per persona valutata e competenza, con il punteggio medio ricevuto",
      columns: [
        ...PERSON_COLUMNS,
        { key: "valutazione", label: "Valutazione", type: "categoria" },
        { key: "competenza", label: "Competenza", type: "categoria" },
        { key: "punteggio", label: "Punteggio", type: "numero" },
      ],
      rows: reports.flatMap((r) =>
        r.people.flatMap((p) =>
          r.appraisal.behaviours.map((b) => ({ ...personRow(ctx, p.id), valutazione: r.appraisal.title, competenza: b.name, punteggio: p.result.behaviours[b.id]?.mean ?? null })),
        ),
      ),
    },
  ];
}

export const appraisalAsk: AskSource = { tables, examples: [{ text: "Le 10 persone con la valutazione più alta", collection: "appraisals" }] };
