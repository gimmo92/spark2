import { fullName, tr, type User } from "@spark/core";
import { cycleLabel, globalGateMet, itemDef, payoutFor, schedaScore, statusLabel, thresholdMet, type Catalog, type GlobalGate, type Scheda } from "../lib/mbo";

interface PayoutExport {
  schede: Scheda[];
  catalog: Catalog;
  global?: GlobalGate;
  byId: Map<string, User>;
  /** Client option: each person's target bonus (and its currency). */
  bonusOf?: (u: User) => number | undefined;
  bonusCurrencyOf?: (u: User) => string | undefined;
}

/**
 * Schede obiettivo → Excel of the payouts: one row per person and scheda (payout %, thresholds and,
 * with the client's bonus option, target and accrued bonus), one row per objective (weight, target,
 * actual, payout, contribution). The schede listed by the page's filters.
 */
export async function downloadPayoutExcel(x: PayoutExport) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const gateOk = globalGateMet(x.catalog, x.global);
  const head = (ws: import("exceljs").Worksheet) => {
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF1F5" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
  };

  const people = wb.addWorksheet(tr("Payout"));
  people.columns = [
    { header: tr("Cognome"), width: 18 },
    { header: tr("Nome"), width: 16 },
    { header: tr("Email"), width: 30 },
    { header: tr("Società"), width: 26 },
    { header: tr("Team"), width: 22 },
    { header: tr("Scheda"), width: 34 },
    { header: tr("Ciclo"), width: 16 },
    { header: tr("Stato"), width: 15 },
    { header: tr("Soglia globale"), width: 15 },
    { header: tr("Soglia scheda"), width: 15 },
    { header: tr("Payout"), width: 10, style: { numFmt: "0%" } },
    ...(x.bonusOf
      ? [
          { header: tr("Valuta"), width: 9 },
          { header: tr("Bonus target"), width: 14, style: { numFmt: "#,##0" } },
          { header: tr("Bonus maturato"), width: 15, style: { numFmt: "#,##0" } },
        ]
      : []),
  ];
  const objectives = wb.addWorksheet(tr("Obiettivi"));
  objectives.columns = [
    { header: tr("Scheda"), width: 34 },
    { header: tr("Assegnatari"), width: 34 },
    { header: tr("Obiettivo"), width: 40 },
    { header: tr("Unità"), width: 10 },
    { header: tr("Peso"), width: 9, style: { numFmt: "0%" } },
    { header: tr("Target"), width: 14, style: { numFmt: "#,##0.##" } },
    { header: tr("Actual"), width: 14, style: { numFmt: "#,##0.##" } },
    { header: tr("Payout"), width: 10, style: { numFmt: "0%" } },
    { header: tr("Contributo"), width: 12, style: { numFmt: "0.0%" } },
  ];

  const yes = (ok: boolean) => (ok ? tr("Raggiunta") : tr("Non raggiunta"));
  for (const s of x.schede) {
    const score = schedaScore(x.catalog, s, x.global);
    const own = s.threshold ? thresholdMet(x.catalog, s) : undefined;
    const who = s.assigneeIds.map((id) => x.byId.get(id)).filter((u): u is User => !!u);
    for (const u of who) {
      const bonus = x.bonusOf?.(u);
      people.addRow([
        u.lastName,
        u.firstName,
        u.email,
        u.company,
        u.team,
        s.name,
        tr(cycleLabel(s.cycle)),
        statusLabel(s.status),
        x.global?.objectiveId ? yes(gateOk) : "—",
        own == null ? "—" : yes(own),
        score / 100,
        ...(x.bonusOf ? [x.bonusCurrencyOf?.(u) || "", bonus ?? null, bonus != null ? (bonus * score) / 100 : null] : []),
      ]);
    }
    const passed = gateOk && own !== false;
    for (const it of s.items) {
      const def = itemDef(x.catalog, it);
      if (!def) continue;
      const payout = payoutFor(def, it.actual);
      const target = def.levels.find((l) => l.payout === 100)?.target ?? def.levels[def.levels.length - 1]?.target;
      objectives.addRow([
        s.name,
        who.map(fullName).join(", "),
        def.name,
        def.unit,
        (Number(it.weight) || 0) / 100,
        target ?? null,
        it.actual ?? null,
        it.actual == null ? null : payout / 100,
        passed ? ((Number(it.weight) || 0) * payout) / 10000 : 0,
      ]);
    }
  }
  head(people);
  head(objectives);

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `payout-mbo-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
