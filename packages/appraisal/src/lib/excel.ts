import { tr, type User } from "@spark/core";
import { directionLabel, personResult, type Appraisal, type AppraisalForm, type Calibration } from "./appraisal";

/**
 * Valutazioni → Excel: sheet "Risultati" (one row per person: index raw / calibrated / final, rating on the
 * scale, score per type, potential, forms) and "Competenze" (mean score of each skill per person).
 */
export async function downloadAppraisalExcel(a: Appraisal, forms: AppraisalForm[], calibrations: Calibration[], users: User[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const max = a.scale.length;
  const head = (ws: import("exceljs").Worksheet) => {
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF1F5" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
  };
  const r1 = (v?: number) => (v == null ? null : Math.round(v * 10) / 10);
  const people = a.evaluateeIds.map((id) => ({ id, u: users.find((x) => x.id === id), res: personResult(a, forms, id, calibrations.find((c) => c.id === `${a.id}:${id}`)) }));

  const res = wb.addWorksheet(tr("Risultati"));
  res.columns = [
    { header: tr("Cognome"), width: 18 },
    { header: tr("Nome"), width: 16 },
    { header: tr("Email"), width: 30 },
    { header: tr("Ruolo"), width: 24 },
    { header: tr("Team"), width: 20 },
    { header: tr("Società"), width: 24 },
    { header: tr("Indice"), width: 10, style: { numFmt: "0.0" } },
    { header: tr("Indice calibrato"), width: 15, style: { numFmt: "0.0" } },
    { header: tr("Indice finale"), width: 13, style: { numFmt: "0.0" } },
    { header: tr("Voto (1–{0})", [max]), width: 11, style: { numFmt: "0.0" } },
    ...a.directions.map((d) => ({ header: tr(directionLabel(d)), width: 14, style: { numFmt: "0.0" } })),
    { header: tr("Potenziale"), width: 12 },
    { header: tr("Schede compilate"), width: 16 },
    { header: tr("Schede totali"), width: 13 },
  ];
  for (const { u, res: r } of people)
    res.addRow([
      u?.lastName ?? "",
      u?.firstName ?? "",
      u?.email ?? "",
      u?.role ?? "",
      u?.team ?? "",
      u?.company ?? "",
      r1(r.index),
      r1(r.calibrated),
      r1(r.final),
      r.final == null ? null : r1(1 + (r.final / 100) * (max - 1)),
      ...a.directions.map((d) => r1(r.byDirection[d])),
      r.potential ? tr(r.potential) : "",
      r.completed,
      r.total,
    ]);
  head(res);

  const sk = wb.addWorksheet(tr("Competenze"));
  sk.columns = [{ header: tr("Persona"), width: 28 }, ...a.behaviours.map((b) => ({ header: b.name, width: Math.min(Math.max(b.name.length + 2, 12), 28), style: { numFmt: "0.0" } }))];
  for (const { u, id, res: r } of people) sk.addRow([u ? `${u.lastName} ${u.firstName}` : id, ...a.behaviours.map((b) => r1(r.behaviours[b.id]?.mean))]);
  head(sk);

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${a.title.toLowerCase().replace(/[^\w]+/g, "-").replace(/^-|-$/g, "") || a.id}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
