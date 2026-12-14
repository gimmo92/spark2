"use client";

import Link from "next/link";
import { ExportButton, Tooltip, tr, type ExcelSheet } from "@spark/core";
import { NINE_BOX, performanceBand, potentialBand } from "../lib/appraisal";
import type { ReportDTO, ReportPerson } from "../lib/report";
import { ReportFrame } from "./ReportFrame";

const reportLink = (r: ReportDTO, id: string) => `/valutazioni/report?id=${r.appraisal.id}&persona=${id}`;

/** "Mario Rossi" → "MR"; one word → its first two letters. */
export function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const TONE = (pot: number, perf: number) =>
  pot + perf >= 3
    ? { cell: "bg-emerald-50/70 border-emerald-100", dot: "bg-emerald-600 text-white" }
    : pot + perf <= 1
      ? { cell: "bg-amber-50/60 border-amber-100", dot: "bg-amber-500 text-white" }
      : { cell: "bg-white border-line", dot: "bg-brand text-white" };

/**
 * Valutazioni → 9-box (own report, owner 2026-12-14): performance (final index) × potential of the
 * people the caller may see. Each person is a dot with their initials; hover shows the full name,
 * click opens their individual report.
 */
export function NineBoxPage() {
  return <ReportFrame view="9box">{(r) => <NineBox r={r} />}</ReportFrame>;
}

function NineBox({ r }: { r: ReportDTO }) {
  const placed = r.people.filter((p) => p.result.final != null && p.result.potential);
  const missing = r.people.length - placed.length;
  const cell = (pot: number, perf: number) =>
    placed.filter((p) => potentialBand(p.result.potential) === pot && performanceBand(p.result.final!) === perf).sort((a, b) => b.result.final! - a.result.final!);

  const sheets = (): ExcelSheet[] => [
    {
      name: tr("9-box"),
      columns: [
        { header: tr("Persona"), width: 26 },
        { header: tr("Ruolo") },
        { header: tr("Team") },
        { header: tr("Indice finale"), kind: "decimal" },
        { header: tr("Potenziale") },
        { header: tr("Riquadro"), width: 24 },
      ],
      rows: placed.map((p) => [
        p.name,
        p.role,
        p.team,
        p.result.final,
        tr(p.result.potential!),
        tr(NINE_BOX[potentialBand(p.result.potential)][performanceBand(p.result.final!)]),
      ]),
    },
    {
      name: tr("Riepilogo"),
      columns: [{ header: tr("Riquadro"), width: 24 }, { header: tr("Persone"), kind: "number" }],
      rows: [2, 1, 0].flatMap((pot) => [0, 1, 2].map((perf) => [tr(NINE_BOX[pot][perf]), cell(pot, perf).length])),
    },
  ];

  return (
    <div className="card p-5">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="text-[13px] font-semibold">{tr("9-box")}</h2>
        <span className="text-[12px] text-muted">{tr("{0} persone", [placed.length])}</span>
        <ExportButton className="ml-auto" name={`${tr("9-box")} ${r.appraisal.title}`} sheets={sheets} disabled={!placed.length} />
      </div>
      <div className="grid grid-cols-[28px_1fr] gap-2">
        <div className="flex items-center justify-center">
          <span className="-rotate-90 whitespace-nowrap text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Potenziale")}</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[2, 1, 0].map((pot) =>
            [0, 1, 2].map((perf) => {
              const list = cell(pot, perf);
              const tone = TONE(pot, perf);
              return (
                <div key={`${pot}-${perf}`} className={`min-h-[132px] rounded-xl border p-2.5 ${tone.cell}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[12px] font-bold">{tr(NINE_BOX[pot][perf])}</p>
                    <span className="text-[18px] font-extrabold tabular-nums">{list.length}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {list.map((p) => (
                      <Dot key={p.id} person={p} href={reportLink(r, p.id)} tone={tone.dot} />
                    ))}
                  </div>
                </div>
              );
            }),
          )}
        </div>
        <div />
        <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-semibold text-muted">
          <span>{tr("Performance bassa (< 50)")}</span>
          <span>{tr("Performance media (50–75)")}</span>
          <span>{tr("Performance alta (> 75)")}</span>
        </div>
      </div>
      {missing > 0 && <p className="mt-3 text-[12px] text-muted">{tr("{0} persone non sono nella 9-box: manca l'indice o il potenziale.", [missing])}</p>}
    </div>
  );
}

function Dot({ person: p, href, tone }: { person: ReportPerson; href: string; tone: string }) {
  return (
    <Tooltip label={p.name}>
      <Link
        href={href}
        aria-label={p.name}
        className={`grid h-7 w-7 place-items-center rounded-full text-[10.5px] font-bold shadow-[0_1px_2px_rgba(16,24,40,0.12)] ring-2 ring-white transition-transform hover:scale-110 ${tone}`}
      >
        {initialsOf(p.name)}
      </Link>
    </Tooltip>
  );
}
