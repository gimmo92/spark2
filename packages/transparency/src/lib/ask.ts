import type { AskContext, AskSource, AskTable } from "@spark/core";
import type { PayAnalysisDoc } from "../store";

/** Pay table of Ask my data: the people of the latest uploaded payroll file. */
function tables(ctx: AskContext): AskTable[] {
  const latest = ([...(ctx.data.payAnalyses ?? [])] as PayAnalysisDoc[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!latest) return [];
  return [
    {
      id: "retribuzioni",
      label: "Retribuzioni",
      hint: "Una riga per dipendente dell'ultimo file retributivo caricato. Usa questa tabella per stipendi, RAL, genere, CCNL e divario retributivo di genere; importi annui lordi riportati al tempo pieno",
      columns: [
        { key: "persona", label: "Persona", type: "persona" },
        { key: "genere", label: "Genere", type: "categoria" },
        { key: "ruolo", label: "Ruolo", type: "categoria" },
        { key: "livello", label: "Livello CCNL", type: "categoria" },
        { key: "qualifica", label: "Qualifica", type: "categoria" },
        { key: "ccnl", label: "CCNL", type: "categoria" },
        { key: "societa", label: "Società", type: "categoria" },
        { key: "centro_costo", label: "Centro di costo", type: "categoria" },
        { key: "ral", label: "RAL", type: "importo", hint: "Retribuzione base annua a tempo pieno" },
        { key: "variabile", label: "Variabile", type: "importo" },
        { key: "totale", label: "Retribuzione totale", type: "importo" },
        { key: "part_time", label: "Part-time", type: "si_no" },
        { key: "performance", label: "Performance", type: "numero" },
      ],
      rows: latest.snapshot.employees.map((e) => ({
        persona: e.name ?? [e.firstName, e.lastName].filter(Boolean).join(" "),
        genere: e.gender === "F" ? "Donna" : e.gender === "M" ? "Uomo" : null,
        ruolo: e.role,
        livello: e.level,
        qualifica: e.qualification ?? e.category,
        ccnl: e.ccnl,
        societa: e.company,
        centro_costo: e.costCenterDescription ?? e.costCenterCode,
        ral: e.baseSalaryFte,
        variabile: e.variableComponentsFte,
        totale: e.totalSalaryFte,
        part_time: e.partTimePct < 100,
        performance: e.performanceScore,
      })),
    },
  ];
}

export const transparencyAsk: AskSource = { tables, examples: [{ text: "Divario retributivo tra uomini e donne per livello", collection: "payAnalyses" }] };
