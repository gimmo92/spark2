/**
 * Excel export for every dashboard of the app (core + modules): one call builds a workbook from plain
 * sheets (header row bold on grey, frozen, auto filter, number formats) and downloads it. exceljs is
 * imported on click, so it never weighs on the pages. Headers and sheet names are passed already
 * translated (`tr`); the file name gets today's date.
 */

/** Format of a column: number (1 234), decimal (1 234,5), percent (a value 0-100 shown as 12,5%), money (€), date (ISO string or Date), text. */
export type ExcelKind = "text" | "number" | "decimal" | "percent" | "money" | "date";

export interface ExcelColumn {
  header: string;
  kind?: ExcelKind;
  /** Characters; default from the header and kind. */
  width?: number;
}

export type ExcelCell = string | number | boolean | Date | null | undefined;

export interface ExcelSheet {
  name: string;
  columns: ExcelColumn[];
  rows: ExcelCell[][];
}

const FORMAT: Partial<Record<ExcelKind, string>> = {
  number: "#,##0",
  decimal: "#,##0.0",
  percent: "0.0%",
  money: '#,##0 "€"',
  date: "dd/mm/yyyy",
};

/** Sheet names: max 31 characters, no []:*?/\ , unique in the workbook. */
export function sheetName(name: string, used: Set<string>) {
  const base = (name.replace(/[[\]:*?/\\]/g, " ").trim() || "Foglio").slice(0, 31);
  let n = base;
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
  used.add(n.toLowerCase());
  return n;
}

/** File name: lower case, dashes, today's date, .xlsx. */
export function excelFileName(name: string, day = new Date().toISOString().slice(0, 10)) {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "export"}-${day}.xlsx`;
}

/** Value written in a cell: percents as fractions (Excel's % format), ISO dates as dates, empty as blank. */
export function cellValue(v: ExcelCell, kind: ExcelKind = "text"): string | number | boolean | Date | null {
  if (v == null || v === "") return null;
  if (kind === "percent" && typeof v === "number") return v / 100;
  if (kind === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return new Date(`${v.slice(0, 10)}T00:00:00`);
  if (typeof v === "number" && !Number.isFinite(v)) return null;
  return v;
}

export async function downloadExcel(name: string, sheets: ExcelSheet[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Spark";
  const used = new Set<string>();
  for (const s of sheets) {
    const ws = wb.addWorksheet(sheetName(s.name, used));
    ws.columns = s.columns.map((c) => ({
      header: c.header,
      width: c.width ?? Math.min(48, Math.max(c.kind && c.kind !== "text" ? 12 : 16, c.header.length + 3)),
      style: FORMAT[c.kind ?? "text"] ? { numFmt: FORMAT[c.kind ?? "text"] } : {},
    }));
    for (const r of s.rows) ws.addRow(s.columns.map((c, i) => cellValue(r[i], c.kind)));
    const head = ws.getRow(1);
    head.font = { bold: true };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF1F5" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    if (s.columns.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.columns.length } };
  }
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = excelFileName(name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
