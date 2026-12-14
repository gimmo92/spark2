import { describe, expect, it } from "vitest";
import { cellValue, excelFileName, sheetName } from "./excel";

describe("excel export helpers", () => {
  it("cleans and de-duplicates sheet names", () => {
    const used = new Set<string>();
    expect(sheetName("Per livello: CCNL/qualifica", used)).toBe("Per livello  CCNL qualifica");
    expect(sheetName("Riepilogo", used)).toBe("Riepilogo");
    expect(sheetName("riepilogo", used)).toBe("riepilogo 2");
    expect(sheetName("x".repeat(40), used)).toHaveLength(31);
  });
  it("names files with the date", () => {
    expect(excelFileName("Dashboard MBO · 2026", "2026-12-14")).toBe("dashboard-mbo-2026-2026-12-14.xlsx");
  });
  it("writes percents as fractions and ISO dates as dates", () => {
    expect(cellValue(12.5, "percent")).toBe(0.125);
    expect(cellValue("2026-03-01", "date")).toEqual(new Date("2026-03-01T00:00:00"));
    expect(cellValue("", "text")).toBeNull();
    expect(cellValue(Number.NaN, "number")).toBeNull();
  });
});
