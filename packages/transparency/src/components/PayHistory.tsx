"use client";

import { useMemo, useState } from "react";
import { localeTag, tr, type ExcelSheet } from "@spark/core";
import { delta, payHistory, type HistoryOptions, type HistoryPoint } from "../lib/history";
import { EU_GAP_THRESHOLD_PCT } from "../lib/models/constants";
import type { PayAnalysisDoc } from "../store";
import { eur, gap, gapTone, kEur, pct } from "./format";
import { GENDER_COLOR } from "./PayStripChart";

const day = (iso: string) => new Date(iso).toLocaleDateString(localeTag(), { day: "2-digit", month: "2-digit", year: "2-digit" });
/** Change in percentage points, signed. */
const pp = (n: number | null) => (n == null ? "" : `${n > 0 ? "+" : ""}${n.toLocaleString(localeTag(), { maximumFractionDigits: 1, minimumFractionDigits: 1 })} pp`);

export function usePayHistory(docs: PayAnalysisDoc[] | undefined, o: HistoryOptions) {
  const key = JSON.stringify(o);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (docs ? payHistory(docs, o) : []), [docs, key]);
}

/** Excel sheet of the history (one row per uploaded file). */
export function historySheet(points: HistoryPoint[]): ExcelSheet {
  return {
    name: tr("Storico"),
    columns: [
      { header: tr("Dati"), width: 30 },
      { header: tr("Data"), kind: "date" },
      { header: tr("Dipendenti analizzati"), kind: "number" },
      { header: tr("Donne"), kind: "percent" },
      { header: tr("Gap medio"), kind: "percent" },
      { header: tr("Gap mediano"), kind: "percent" },
      { header: tr("Gap orario medio"), kind: "percent" },
      { header: tr("Gap variabile medio"), kind: "percent" },
      { header: tr("Donne nel quartile più alto"), kind: "percent" },
      { header: tr("Media uomini"), kind: "money" },
      { header: tr("Media donne"), kind: "money" },
      { header: tr("Livelli CCNL critici"), kind: "number" },
    ],
    rows: points.map((p) => [p.name, new Date(p.date), p.people, p.womenPct, p.gapMean, p.gapMedian, p.gapHourlyMean, p.gapVarMean, p.topQuartileWomenPct, p.avgMen, p.avgWomen, p.redLevels]),
  };
}

type Series = { label: string; color: string; values: (number | null)[]; dashed?: boolean };

/** Lines over the uploaded files (x = upload order, labelled with the date), hover = values of a file. */
function LineChart({ points, series, format, axis, reference }: { points: HistoryPoint[]; series: Series[]; format: (v: number) => string; axis: (v: number) => string; reference?: { value: number; label: string } }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 560;
  const H = 190;
  const L = 44;
  const R = 14;
  const T = 14;
  const B = 34;
  const all = series.flatMap((s) => s.values).filter((v): v is number => v != null);
  if (reference) all.push(reference.value);
  if (!all.length) return <p className="py-6 text-center text-[12.5px] text-muted">{tr("Nessun dato")}</p>;
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.15;
  lo -= pad;
  hi += pad;
  const x = (i: number) => (points.length === 1 ? (L + W - R) / 2 : L + (i / (points.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [0, 1, 2, 3].map((k) => lo + ((hi - lo) * k) / 3);
  const every = Math.ceil(points.length / 7);

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted">
        {series.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0 w-5 border-t-2" style={{ borderColor: s.color, borderStyle: s.dashed ? "dashed" : "solid" }} />
            {tr(s.label)}
          </span>
        ))}
        {reference && (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0 w-5 border-t border-dashed border-[#c6ccd6]" />
            {tr(reference.label)}
          </span>
        )}
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={series.map((s) => `${tr(s.label)}: ${s.values.map((v) => (v == null ? "–" : format(v))).join(", ")}`).join(" · ")} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#eef0f4" />
              <text x={L - 6} y={y(t) + 3.5} textAnchor="end" fontSize="10.5" fill="#8a93a3">
                {axis(t)}
              </text>
            </g>
          ))}
          {reference && <line x1={L} x2={W - R} y1={y(reference.value)} y2={y(reference.value)} stroke="#c6ccd6" strokeDasharray="4 3" />}
          {points.map((p, i) =>
            i % every === 0 || i === points.length - 1 ? (
              <text key={p.id} x={x(i)} y={H - 12} textAnchor="middle" fontSize="10.5" fill="#8a93a3">
                {day(p.date)}
              </text>
            ) : null,
          )}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="#dfe3ea" />}
          {series.map((s) => {
            const pts = s.values.map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean);
            return (
              <g key={s.label}>
                <polyline points={pts.join(" ")} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 4" : undefined} strokeLinejoin="round" />
                {s.values.map((v, i) => (v == null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 4.5 : 3} fill={s.color} />))}
              </g>
            );
          })}
          {/* hover targets, one column per file */}
          {points.map((p, i) => {
            const half = points.length > 1 ? (W - L - R) / (points.length - 1) / 2 : (W - L - R) / 2;
            return <rect key={p.id} x={x(i) - half} y={T} width={half * 2} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />;
          })}
        </svg>
        {hover != null && (
          <div
            className="pointer-events-none absolute top-1 z-10 min-w-[160px] -translate-x-1/2 rounded-lg border border-line bg-white px-2.5 py-2 text-[11.5px] shadow-lg"
            style={{ left: `${(x(hover) / W) * 100}%` }}
          >
            <p className="font-semibold">{points[hover]!.name}</p>
            <p className="mb-1 text-muted">{day(points[hover]!.date)}</p>
            {series.map((s) => (
              <p key={s.label} className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                  {tr(s.label)}
                </span>
                <span className="font-semibold tabular-nums">{s.values[hover] == null ? "–" : format(s.values[hover]!)}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const signedPct = (v: number) => gap(v);
const axisPct = (v: number) => `${Math.round(v)}%`;

/**
 * Trasparenza salariale → Storico (owner 2026-12-16): every uploaded payroll file is a point in time
 * (upload date), with the same filters as the other views (metric, voices, superminimi, company,
 * justified people left out). KPIs of the latest file against the previous one, charts of the gaps,
 * of the mean pay of men and women and of the women's share, and a table.
 */
export function PayHistory({ points, metricLabel }: { points: HistoryPoint[]; metricLabel: string }) {
  if (points.length < 2) {
    return (
      <div className="card px-5 py-10 text-center text-[12.5px] text-muted">
        {tr("Lo storico compare quando ci sono almeno due caricamenti di dati: carica i dati di un altro periodo per vedere come cambiano i divari.")}
      </div>
    );
  }
  const last = points[points.length - 1]!;
  const prev = points[points.length - 2]!;
  const kpis: { label: string; value: string; tone?: string; change: number | null; better: "down" | "up" }[] = [
    { label: "Gap medio", value: gap(last.gapMean), tone: gapTone(last.gapMean), change: delta(prev.gapMean == null ? null : Math.abs(prev.gapMean), last.gapMean == null ? null : Math.abs(last.gapMean)), better: "down" },
    { label: "Gap mediano", value: gap(last.gapMedian), tone: gapTone(last.gapMedian), change: delta(prev.gapMedian == null ? null : Math.abs(prev.gapMedian), last.gapMedian == null ? null : Math.abs(last.gapMedian)), better: "down" },
    { label: "Donne nel quartile più alto", value: pct(last.topQuartileWomenPct), change: delta(prev.topQuartileWomenPct, last.topQuartileWomenPct), better: "up" },
    { label: "Livelli CCNL critici", value: String(last.redLevels), change: last.redLevels - prev.redLevels, better: "down" },
  ];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {kpis.map((k) => {
          const good = k.change == null || k.change === 0 ? null : (k.change < 0) === (k.better === "down");
          const unit = k.label === "Livelli CCNL critici" ? (k.change ? `${k.change > 0 ? "+" : ""}${k.change}` : "") : pp(k.change);
          return (
            <div key={k.label} className="card px-3.5 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(k.label)}</p>
              <p className={`mt-0.5 text-[18px] font-bold tabular-nums ${k.tone ?? ""}`}>{k.value}</p>
              <p className={`text-[11.5px] tabular-nums ${good == null ? "text-muted" : good ? "text-emerald-700" : "text-red-600"}`}>
                {k.change == null || k.change === 0 ? tr("Invariato rispetto a {0}", [prev.name]) : tr("{0} rispetto a {1}", [unit, prev.name])}
              </p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="card p-4">
          <p className="mb-2 text-[12.5px] font-semibold">
            {tr("Divario retributivo")} <span className="font-normal text-muted">· {tr(metricLabel)}</span>
          </p>
          <LineChart
            points={points}
            series={[
              { label: "Gap medio", color: "#257de0", values: points.map((p) => p.gapMean) },
              { label: "Gap mediano", color: "#0f3d75", values: points.map((p) => p.gapMedian) },
              { label: "Gap orario medio", color: "#8fb8ee", values: points.map((p) => p.gapHourlyMean), dashed: true },
            ]}
            format={signedPct}
            axis={axisPct}
            reference={{ value: EU_GAP_THRESHOLD_PCT, label: "Soglia UE 5%" }}
          />
        </div>
        <div className="card p-4">
          <p className="mb-2 text-[12.5px] font-semibold">
            {tr("Retribuzione media per genere")} <span className="font-normal text-muted">· {tr(metricLabel)}</span>
          </p>
          <LineChart
            points={points}
            series={[
              { label: "Uomini", color: GENDER_COLOR.M, values: points.map((p) => p.avgMen) },
              { label: "Donne", color: GENDER_COLOR.F, values: points.map((p) => p.avgWomen) },
            ]}
            format={eur}
            axis={kEur}
          />
        </div>
        <div className="card p-4">
          <p className="mb-2 text-[12.5px] font-semibold">{tr("Presenza femminile")}</p>
          <LineChart
            points={points}
            series={[
              { label: "Donne sul totale", color: GENDER_COLOR.F, values: points.map((p) => p.womenPct) },
              { label: "Donne nel quartile più alto", color: "#b3471a", values: points.map((p) => p.topQuartileWomenPct), dashed: true },
            ]}
            format={(v) => pct(v)}
            axis={axisPct}
          />
        </div>
        <div className="card p-4">
          <p className="mb-2 text-[12.5px] font-semibold">{tr("Componenti variabili")}</p>
          <LineChart points={points} series={[{ label: "Gap variabile medio", color: "#257de0", values: points.map((p) => p.gapVarMean) }]} format={signedPct} axis={axisPct} reference={{ value: EU_GAP_THRESHOLD_PCT, label: "Soglia UE 5%" }} />
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
              <th className="px-3 py-2.5 pl-4">{tr("Dati")}</th>
              <th className="px-3 py-2.5">{tr("Data")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Persone")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Donne")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Gap medio")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Gap mediano")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Gap orario medio")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Gap variabile medio")}</th>
              <th className="px-3 py-2.5 pr-4 text-right">{tr("Livelli CCNL critici")}</th>
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((p) => (
              <tr key={p.id} className="border-b border-line text-[12.5px] last:border-0">
                <td className="px-3 py-2 pl-4 font-semibold">{p.name}</td>
                <td className="px-3 py-2 text-muted tabular-nums">{new Date(p.date).toLocaleDateString(localeTag())}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.people}</td>
                <td className="px-3 py-2 text-right tabular-nums">{pct(p.womenPct)}</td>
                <td className={`px-3 py-2 text-right font-semibold tabular-nums ${gapTone(p.gapMean)}`}>{gap(p.gapMean)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${gapTone(p.gapMedian)}`}>{gap(p.gapMedian)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{gap(p.gapHourlyMean)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{gap(p.gapVarMean)}</td>
                <td className="px-3 py-2 pr-4 text-right tabular-nums">{p.redLevels}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
