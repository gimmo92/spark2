"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { tr, inputCls } from "@spark/core";
import { NINE_BOX, POTENTIALS, performanceBand, potentialBand, type Potential } from "../lib/appraisal";
import type { ReportDTO } from "../lib/report";
import { useAppraisal } from "../store";
import { ReportFrame } from "./ReportFrame";
import { idx, sc } from "./ui";

type Tab = "9box" | "distribuzione" | "heatmap" | "calibra";

/** Valutazioni → Calibrazione: 9-box, distribution (bell curve), managers' heatmap, calibration table. */
export function CalibrationPage() {
  const [refresh, setRefresh] = useState(0);
  const [tab, setTab] = useState<Tab>("9box");
  return (
    <ReportFrame view="calibrazione" refresh={refresh}>
      {(r) => {
        const tabs: { key: Tab; label: string }[] = [
          { key: "9box", label: "9-box" },
          { key: "distribuzione", label: "Distribuzione" },
          ...(r.managers ? [{ key: "heatmap" as Tab, label: "Heatmap manager" }] : []),
          ...(r.canCalibrate ? [{ key: "calibra" as Tab, label: "Calibra" }] : []),
        ];
        const current = tabs.some((t) => t.key === tab) ? tab : "9box";
        return (
          <div className="space-y-4">
            <div className="inline-flex rounded-lg bg-white p-1 shadow-[0_1px_2px_rgb(16_24_40/0.06)]" role="tablist">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={current === t.key}
                  onClick={() => setTab(t.key)}
                  className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold ${current === t.key ? "bg-brand text-white" : "text-muted hover:text-ink"}`}
                >
                  {tr(t.label)}
                </button>
              ))}
            </div>
            {current === "9box" && <NineBox r={r} />}
            {current === "distribuzione" && <Distribution r={r} />}
            {current === "heatmap" && <ManagerHeatmap r={r} />}
            {current === "calibra" && <CalibrateTable r={r} onSaved={() => setRefresh((x) => x + 1)} />}
          </div>
        );
      }}
    </ReportFrame>
  );
}

const reportLink = (r: ReportDTO, id: string) => `/valutazioni/report?id=${r.appraisal.id}&persona=${id}`;

function NineBox({ r }: { r: ReportDTO }) {
  const placed = r.people.filter((p) => p.result.final != null && p.result.potential);
  const missing = r.people.length - placed.length;
  const cell = (pot: number, perf: number) => placed.filter((p) => potentialBand(p.result.potential) === pot && performanceBand(p.result.final!) === perf);
  const tone = (pot: number, perf: number) => (pot + perf >= 3 ? "bg-emerald-50 border-emerald-100" : pot + perf <= 1 ? "bg-amber-50/70 border-amber-100" : "bg-white border-line");
  return (
    <div className="card p-5">
      <div className="grid grid-cols-[28px_1fr] gap-2">
        <div className="flex items-center justify-center">
          <span className="-rotate-90 whitespace-nowrap text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Potenziale")}</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[2, 1, 0].map((pot) =>
            [0, 1, 2].map((perf) => {
              const list = cell(pot, perf);
              return (
                <div key={`${pot}-${perf}`} className={`min-h-[118px] rounded-xl border p-2.5 ${tone(pot, perf)}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[12px] font-bold">{tr(NINE_BOX[pot][perf])}</p>
                    <span className="text-[18px] font-extrabold tabular-nums">{list.length}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {list.slice(0, 8).map((p) => (
                      <Link key={p.id} href={reportLink(r, p.id)} className="rounded-full bg-white/80 px-2 py-[1px] text-[11px] font-semibold text-ink ring-1 ring-line hover:text-brand">
                        {p.name}
                      </Link>
                    ))}
                    {list.length > 8 && <span className="text-[11px] text-muted">+{list.length - 8}</span>}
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

function Distribution({ r }: { r: ReportDTO }) {
  const xs = r.people.map((p) => p.result.final).filter((x): x is number => x != null);
  if (!xs.length) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Nessun indice ancora calcolato")}</div>;
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length) || 1;
  const buckets = Array.from({ length: 10 }, (_, i) => ({ from: i * 10, n: xs.filter((x) => (i === 9 ? x >= 90 : x >= i * 10 && x < i * 10 + 10)).length }));
  const W = 640;
  const H = 220;
  const pad = { l: 34, r: 12, t: 12, b: 28 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const maxN = Math.max(...buckets.map((b) => b.n), 1);
  // expected count per 10-point bucket of a normal curve with the same mean and spread
  const pdf = (x: number) => (Math.exp(-((x - mean) ** 2) / (2 * sd * sd)) / (sd * Math.sqrt(2 * Math.PI))) * xs.length * 10;
  const top = Math.max(maxN, ...Array.from({ length: 101 }, (_, x) => pdf(x)));
  const y = (v: number) => pad.t + ih - (v / top) * ih;
  const x = (v: number) => pad.l + (v / 100) * iw;
  const curve = Array.from({ length: 101 }, (_, v) => `${v ? "L" : "M"}${x(v).toFixed(1)},${y(pdf(v)).toFixed(1)}`).join(" ");
  const ticks = [0, Math.round(top / 2), Math.round(top)];
  return (
    <div className="card p-5">
      <div className="mb-3 flex flex-wrap gap-5 text-[12.5px]">
        <span>
          <span className="text-muted">{tr("Persone")}</span> <b className="tabular-nums">{xs.length}</b>
        </span>
        <span>
          <span className="text-muted">{tr("Media")}</span> <b className="tabular-nums">{idx(mean)}</b>
        </span>
        <span>
          <span className="text-muted">{tr("Deviazione standard")}</span> <b className="tabular-nums">{sd.toFixed(1)}</b>
        </span>
        <span className="ml-auto inline-flex items-center gap-3 text-[11.5px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-brand" /> {tr("Persone per fascia di indice")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-[#eb6834]" /> {tr("Curva normale attesa")}
          </span>
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={tr("Distribuzione degli indici")}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#eef1f5" />
            <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="#7d8698">
              {t}
            </text>
          </g>
        ))}
        {buckets.map((b) => {
          const bx = x(b.from) + 2;
          const bw = iw / 10 - 4;
          const h = (b.n / top) * ih;
          return (
            <g key={b.from}>
              <rect x={bx} y={pad.t + ih - h} width={bw} height={Math.max(h, 0)} rx={4} fill="#1673e6" opacity={0.85}>
                <title>{`${b.from}–${b.from + 10}: ${b.n}`}</title>
              </rect>
              <text x={bx + bw / 2} y={H - 10} textAnchor="middle" fontSize="10" fill="#7d8698">
                {b.from}
              </text>
            </g>
          );
        })}
        <path d={curve} fill="none" stroke="#eb6834" strokeWidth={2} />
        <line x1={x(mean)} x2={x(mean)} y1={pad.t} y2={pad.t + ih} stroke="#1f2a3c" strokeDasharray="3 3" />
      </svg>
    </div>
  );
}

function ManagerHeatmap({ r }: { r: ReportDTO }) {
  const rows = r.managers ?? [];
  const bs = r.appraisal.behaviours;
  if (!rows.length) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Nessuna scheda top-down compilata")}</div>;
  // average given by all managers, per behaviour: the reference each manager is compared with
  const ref: Record<string, number> = {};
  for (const b of bs) {
    const v = rows.map((m) => m.byBehaviour[b.id]).filter((x): x is number => x != null);
    ref[b.id] = v.reduce((s, x) => s + x, 0) / (v.length || 1);
  }
  const refIndex = rows.reduce((s, m) => s + m.index, 0) / rows.length;
  // diverging: more generous than the average = blue, more severe = orange, close = grey
  const color = (d: number) => {
    const t = Math.min(Math.abs(d) / 1, 1);
    if (Math.abs(d) < 0.15) return "#f1f3f6";
    return d > 0 ? `rgba(22,115,230,${0.12 + t * 0.55})` : `rgba(235,104,52,${0.12 + t * 0.55})`;
  };
  return (
    <div className="card overflow-x-auto p-5">
      <div className="mb-3 flex flex-wrap items-center gap-4 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-5 rounded-sm" style={{ background: "rgba(22,115,230,0.55)" }} /> {tr("Più generoso della media")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-5 rounded-sm bg-[#f1f3f6]" /> {tr("In linea")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-5 rounded-sm" style={{ background: "rgba(235,104,52,0.55)" }} /> {tr("Più severo della media")}
        </span>
      </div>
      <table className="w-full min-w-[640px] border-separate border-spacing-1 text-[12.5px]">
        <thead>
          <tr className="text-[11px] font-bold uppercase tracking-wide text-muted">
            <th className="px-2 py-1 text-left">{tr("Manager")}</th>
            <th className="px-2 py-1 text-right">{tr("Schede")}</th>
            <th className="px-2 py-1 text-center">{tr("Indice medio dato")}</th>
            {bs.map((b) => (
              <th key={b.id} className="max-w-[110px] px-2 py-1 text-center normal-case">
                {b.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id}>
              <td className="whitespace-nowrap px-2 py-1.5 font-semibold">{m.name}</td>
              <td className="px-2 py-1.5 text-right tabular-nums text-muted">{m.forms}</td>
              <td className="rounded-md px-2 py-1.5 text-center font-bold tabular-nums" style={{ background: color((m.index - refIndex) / 15) }} title={tr("Media di tutti i manager: {0}", [idx(refIndex)])}>
                {idx(m.index)}
              </td>
              {bs.map((b) => {
                const v = m.byBehaviour[b.id];
                return (
                  <td key={b.id} className="rounded-md px-2 py-1.5 text-center tabular-nums" style={{ background: v == null ? "transparent" : color(v - ref[b.id]) }} title={v == null ? "" : tr("{0} · media manager {1}", [sc(v), sc(ref[b.id])])}>
                    {sc(v)}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="text-muted">
            <td className="px-2 py-1.5 text-[11.5px] font-bold uppercase">{tr("Media")}</td>
            <td />
            <td className="px-2 py-1.5 text-center tabular-nums">{idx(refIndex)}</td>
            {bs.map((b) => (
              <td key={b.id} className="px-2 py-1.5 text-center tabular-nums">
                {sc(ref[b.id])}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function CalibrateTable({ r, onSaved }: { r: ReportDTO; onSaved: () => void }) {
  const { setCalibration, calibrations } = useAppraisal();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // reload the server results shortly after an edit (the data store saves after 500 ms)
  const changed = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(onSaved, 1200);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const people = [...r.people].sort((a, b) => (b.result.index ?? -1) - (a.result.index ?? -1));
  const own = (id: string) => calibrations.find((c) => c.id === `${r.appraisal.id}:${id}`);
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[820px] text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
            <th className="px-4 py-2.5">{tr("Persona")}</th>
            <th className="px-3 py-2.5">{tr("Responsabile")}</th>
            <th className="px-3 py-2.5 text-right">{tr("Indice")}</th>
            <th className="px-3 py-2.5">{tr("Potenziale")}</th>
            <th className="px-3 py-2.5">{tr("Indice calibrato")}</th>
            <th className="px-3 py-2.5">{tr("Nota")}</th>
          </tr>
        </thead>
        <tbody>
          {people.map((p) => {
            const c = own(p.id);
            return (
              <tr key={p.id} className="border-b border-line last:border-0">
                <td className="px-4 py-2">
                  <Link href={reportLink(r, p.id)} className="font-semibold hover:text-brand">
                    {p.name}
                  </Link>
                </td>
                <td className="px-3 py-2 text-muted">{p.managerName ?? "—"}</td>
                <td className="px-3 py-2 text-right font-bold tabular-nums">{idx(p.result.index)}</td>
                <td className="px-3 py-2">
                  <select
                    className={`${inputCls} !py-1`}
                    value={c?.potential ?? ""}
                    onChange={(e) => {
                      setCalibration(r.appraisal.id, p.id, { potential: (e.target.value || undefined) as Potential | undefined });
                      changed();
                    }}
                  >
                    <option value="">{p.result.potential && !c?.potential ? tr("{0} (dai valutatori)", [tr(p.result.potential)]) : "—"}</option>
                    {POTENTIALS.map((x) => (
                      <option key={x} value={x}>
                        {tr(x)}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    className={`${inputCls} w-[90px] !py-1 text-right tabular-nums`}
                    placeholder={idx(p.result.index)}
                    value={c?.index ?? ""}
                    onChange={(e) => {
                      setCalibration(r.appraisal.id, p.id, { index: e.target.value === "" ? undefined : Math.min(100, Math.max(0, Number(e.target.value))) });
                      changed();
                    }}
                  />
                </td>
                <td className="px-3 py-2">
                  <input className={`${inputCls} !py-1`} value={c?.note ?? ""} onChange={(e) => setCalibration(r.appraisal.id, p.id, { note: e.target.value })} onBlur={changed} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
