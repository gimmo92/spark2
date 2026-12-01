import { fullName, tr, type User } from "@spark/core";
import { cycleLabel, statusLabel, type Scheda } from "../lib/mbo";
import type { SchedaForecast } from "../lib/forecast";

interface ForecastExport {
  scenario: string;
  base: string;
  year: string;
  company: string;
  currency?: string;
  kpi: { avg: number; actualAvg: number | null; atTarget: number; zeroed: number; bonusAtTarget: number; bonusForecast: number };
  results: SchedaForecast[];
  people: (ids: string[]) => User[];
  bonusOf: (s: Scheda) => number;
}

/** Forecast MBO → Excel: summary, one row per scheda, one row per objective of each scheda (current scenario). */
export async function downloadForecastExcel(x: ForecastExport) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const money = x.currency ? `#,##0 "${x.currency}"` : "#,##0";
  const head = (ws: import("exceljs").Worksheet) => {
    const row = ws.getRow(1);
    row.font = { bold: true };
    row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF1F5" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
  };

  const sum = wb.addWorksheet(tr("Riepilogo"));
  sum.columns = [{ width: 34 }, { width: 28 }];
  sum.addRows([
    [tr("Forecast MBO"), ""],
    [tr("Scenario"), tr(x.scenario)],
    [tr("Punto di partenza"), tr(x.base)],
    [tr("Anno"), x.year || tr("Tutti")],
    [tr("Società"), x.company || tr("Tutte")],
    [],
    [tr("Payout medio stimato"), x.kpi.avg / 100],
    [tr("Consuntivo attuale"), x.kpi.actualAvg == null ? "—" : x.kpi.actualAvg / 100],
    [tr("Budget bonus a target"), x.kpi.bonusAtTarget],
    [tr("Costo bonus stimato"), x.kpi.bonusForecast],
    [tr("Schede a target o oltre"), x.kpi.atTarget],
    [tr("Azzerate dalla soglia"), x.kpi.zeroed],
    [tr("Schede"), x.results.length],
  ]);
  sum.getCell("A1").font = { bold: true, size: 13 };
  sum.getCell("B7").numFmt = "0%";
  sum.getCell("B8").numFmt = "0%";
  sum.getCell("B9").numFmt = money;
  sum.getCell("B10").numFmt = money;

  const sheets = wb.addWorksheet(tr("Schede"));
  sheets.columns = [
    { header: tr("Scheda"), width: 34 },
    { header: tr("Assegnatari"), width: 34 },
    { header: tr("Società"), width: 26 },
    { header: tr("Ciclo"), width: 14 },
    { header: tr("Stato"), width: 14 },
    { header: tr("Soglia"), width: 14 },
    { header: tr("Payout stimato"), width: 15, style: { numFmt: "0%" } },
    { header: tr("Bonus a target"), width: 16, style: { numFmt: money } },
    { header: tr("Bonus stimato"), width: 16, style: { numFmt: money } },
  ];
  const objectives = wb.addWorksheet(tr("Obiettivi"));
  objectives.columns = [
    { header: tr("Scheda"), width: 34 },
    { header: tr("Assegnatari"), width: 34 },
    { header: tr("Obiettivo"), width: 40 },
    { header: tr("Peso"), width: 9, style: { numFmt: "0%" } },
    { header: tr("Valore stimato"), width: 16, style: { numFmt: "#,##0.##" } },
    { header: tr("Payout"), width: 10, style: { numFmt: "0%" } },
    { header: tr("Contributo"), width: 12, style: { numFmt: "0.0%" } },
    { header: tr("Stima manuale"), width: 14 },
  ];
  for (const r of x.results) {
    const who = x.people(r.scheda.assigneeIds);
    const names = who.map(fullName).join(", ");
    const bonus = x.bonusOf(r.scheda);
    sheets.addRow([
      r.scheda.name,
      names,
      [...new Set(who.map((u) => u.company).filter(Boolean))].join(", "),
      tr(cycleLabel(r.scheda.cycle)),
      statusLabel(r.scheda.status),
      r.gateOk ? tr("Raggiunta") : tr("Non raggiunta"),
      r.score / 100,
      bonus,
      (bonus * r.score) / 100,
    ]);
    for (const it of r.items)
      objectives.addRow([
        r.scheda.name,
        names,
        it.name,
        it.weight / 100,
        it.value ?? null,
        it.payout / 100,
        r.gateOk ? (it.weight * it.payout) / 10000 : 0,
        it.estimated ? tr("Sì") : "",
      ]);
  }
  head(sheets);
  head(objectives);

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `forecast-mbo-${x.year || "tutti"}${x.company ? `-${x.company.replace(/[^\w-]+/g, "_")}` : ""}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
