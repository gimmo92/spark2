import { tr } from "@spark/core";

export interface BandExportRow {
  label: string;
  sub?: string;
  people: number;
  min: number;
  mid: number;
  max: number;
  manual: boolean;
  progression: number | null;
  compa: number | null;
  below: number;
  above: number;
  cost: number;
  gap: number | null;
  market: number | null;
}

export interface OutExportRow {
  name: string;
  band: string;
  pay: number;
  limit: number;
  diff: number;
  pct: number;
  cost: number;
  side: "below" | "above";
}

/** Salary bands → Excel: the structure (one row per band) and the people out of their band. */
export async function downloadBandsExcel(title: string, bands: BandExportRow[], out: OutExportRow[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const head = (ws: import("exceljs").Worksheet) => {
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF1F5" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
  };
  const eur = "#,##0 €";
  const pct = "0.0";

  const s = wb.addWorksheet(tr("Fasce"));
  s.columns = [
    { header: tr("Fascia"), width: 28 },
    { header: tr("Dettaglio"), width: 22 },
    { header: tr("Persone"), width: 10 },
    { header: tr("Minimo"), width: 13, style: { numFmt: eur } },
    { header: tr("Punto medio"), width: 13, style: { numFmt: eur } },
    { header: tr("Massimo"), width: 13, style: { numFmt: eur } },
    { header: tr("Modificata a mano"), width: 12 },
    { header: tr("Progressione punto medio %"), width: 14, style: { numFmt: pct } },
    { header: tr("Compa-ratio medio"), width: 12, style: { numFmt: "0.00" } },
    { header: tr("Sotto il minimo"), width: 12 },
    { header: tr("Sopra il massimo"), width: 12 },
    { header: tr("Costo adeguamento al minimo"), width: 16, style: { numFmt: eur } },
    { header: tr("Gap M/F %"), width: 10, style: { numFmt: pct } },
    { header: tr("Punto medio vs mercato %"), width: 14, style: { numFmt: pct } },
  ];
  for (const b of bands)
    s.addRow([b.label, b.sub ?? "", b.people, Math.round(b.min), Math.round(b.mid), Math.round(b.max), b.manual ? tr("Sì") : "", b.progression, b.compa, b.below, b.above, Math.round(b.cost), b.gap, b.market]);
  head(s);

  const o = wb.addWorksheet(tr("Fuori fascia"));
  o.columns = [
    { header: tr("Dipendente"), width: 28 },
    { header: tr("Fascia"), width: 28 },
    { header: tr("Posizione"), width: 16 },
    { header: tr("Retribuzione base FTE"), width: 16, style: { numFmt: eur } },
    { header: tr("Limite della fascia"), width: 16, style: { numFmt: eur } },
    { header: tr("Differenza"), width: 13, style: { numFmt: eur } },
    { header: tr("Differenza %"), width: 12, style: { numFmt: pct } },
    { header: tr("Costo annuo"), width: 13, style: { numFmt: eur } },
  ];
  for (const r of out)
    o.addRow([r.name, r.band, r.side === "below" ? tr("Sotto il minimo") : tr("Sopra il massimo"), Math.round(r.pay), Math.round(r.limit), Math.round(r.diff), r.pct, r.side === "below" ? Math.round(r.cost) : null]);
  head(o);

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
