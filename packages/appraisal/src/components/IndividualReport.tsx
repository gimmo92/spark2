"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Printer, Search } from "lucide-react";
import { inputCls, tr } from "@spark/core";
import type { Direction } from "../lib/appraisal";
import type { ReportDTO, ReportPerson } from "../lib/report";
import { ReportFrame } from "./ReportFrame";
import { DirectionPill, idx, sc } from "./ui";

/** Valutazioni → Report individuale: one person's index, behaviours by direction, comments. */
export function IndividualReport() {
  return <ReportFrame view="report">{(r) => <Body r={r} />}</ReportFrame>;
}

function Body({ r }: { r: ReportDTO }) {
  const search = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState("");
  const people = [...r.people].sort((a, b) => a.name.localeCompare(b.name, "it"));
  const sel = people.find((p) => p.id === search.get("persona")) ?? people[0];
  const pick = (id: string) => {
    const next = new URLSearchParams(search.toString());
    next.set("persona", id);
    router.replace(`${path}?${next.toString()}`);
  };
  if (!sel) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Nessuna persona da mostrare")}</div>;
  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <aside className="card h-fit overflow-hidden print:hidden">
        <div className="border-b border-line p-2">
          <span className="relative block">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input className={`${inputCls} pl-8`} placeholder={tr("Cerca persona…")} value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
        </div>
        <ul className="max-h-[560px] overflow-y-auto">
          {people
            .filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()))
            .map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => pick(p.id)}
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left ${p.id === sel.id ? "bg-brand-soft" : "hover:bg-canvas"}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[13px] font-semibold ${p.id === sel.id ? "text-brand" : ""}`}>{p.name}</span>
                    <span className="block truncate text-[11.5px] text-muted">{p.role}</span>
                  </span>
                  <span className="text-[12.5px] font-bold tabular-nums">{idx(p.result.final)}</span>
                </button>
              </li>
            ))}
        </ul>
      </aside>
      <PersonReport r={r} p={sel} />
    </div>
  );
}

function PersonReport({ r, p }: { r: ReportDTO; p: ReportPerson }) {
  const a = r.appraisal;
  const max = a.scale.length;
  const res = p.result;
  const dirs = a.directions;
  const sectionTitle = (id?: string) => a.sections.find((s) => s.id === id)?.title;
  const behaviourName = (id?: string) => a.behaviours.find((b) => b.id === id)?.name;
  const avgIndex = (() => {
    const xs = r.people.map((x) => x.result.final).filter((x): x is number => x != null);
    return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined;
  })();
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-5 p-5">
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-bold">{p.name}</p>
          <p className="text-[12.5px] text-muted">{[p.role, p.team, p.managerName && tr("Responsabile: {0}", [p.managerName])].filter(Boolean).join(" · ")}</p>
          <p className="mt-1 text-[12px] text-muted">{tr("{0} schede su {1} compilate", [res.completed, res.total])}</p>
        </div>
        <Metric label={tr("Indice finale")} value={idx(res.final)} sub={res.calibrated != null ? tr("calibrato (era {0})", [idx(res.index)]) : avgIndex != null ? tr("media {0}", [idx(avgIndex)]) : ""} strong />
        {res.potential && <Metric label={tr("Potenziale")} value={tr(res.potential)} />}
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[12.5px] font-semibold text-muted hover:text-ink print:hidden">
          <Printer className="h-3.5 w-3.5" /> {tr("Stampa")}
        </button>
      </div>
      {p.note && <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">{tr("Nota di calibrazione: {0}", [p.note])}</p>}

      <div className="card p-5">
        <h2 className="mb-3 text-[13.5px] font-bold">{tr("Indice per tipologia")}</h2>
        <div className="space-y-2">
          {dirs.map((d) => {
            const v = res.byDirection[d];
            return (
              <div key={d} className="grid grid-cols-[130px_1fr_44px] items-center gap-3">
                <span>
                  <DirectionPill direction={d} />
                </span>
                <div className="h-2.5 overflow-hidden rounded-full bg-[#eef1f5]">{v != null && <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(v, 2)}%` }} />}</div>
                <span className="text-right text-[13px] font-bold tabular-nums">{idx(v)}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[560px] text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
              <th className="px-4 py-2.5">{tr("Competenza")}</th>
              {p.expected && <th className="px-3 py-2.5 text-right">{tr("Atteso")}</th>}
              <th className="w-[200px] px-3 py-2.5">{tr("Media (1–{0})", [max])}</th>
              {dirs.map((d) => (
                <th key={d} className="px-3 py-2.5 text-right">
                  <DirectionPill direction={d} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {a.behaviours.map((b) => {
              const row = res.behaviours[b.id];
              return (
                <tr key={b.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-2.5 font-semibold">{b.name}</td>
                  {p.expected && (
                    <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${p.expected[b.id] == null ? "text-faint" : row?.mean != null && row.mean < p.expected[b.id] - 0.25 ? "text-amber-700" : "text-emerald-700"}`}>
                      {p.expected[b.id] ?? "—"}
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#eef1f5]">
                        {row?.mean != null && <div className="h-full rounded-full bg-brand" style={{ width: `${((row.mean - 1) / (max - 1)) * 100}%` }} />}
                      </div>
                      <span className="w-8 text-right font-bold tabular-nums">{sc(row?.mean)}</span>
                    </div>
                  </td>
                  {dirs.map((d) => (
                    <td key={d} className="px-3 py-2.5 text-right tabular-nums text-muted">
                      {sc(row?.byDirection[d as Direction])}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {p.feedback.length > 0 && (
        <div className="card p-5">
          <h2 className="mb-3 text-[13.5px] font-bold">{tr("Commenti")}</h2>
          <ul className="space-y-2.5">
            {p.feedback.map((f, i) => (
              <li key={i} className="rounded-xl border border-line px-3 py-2">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
                  <DirectionPill direction={f.direction} />
                  <span className="font-semibold text-ink">{f.reviewer ?? tr("Anonimo")}</span>
                  <span>· {behaviourName(f.behaviourId) ?? sectionTitle(f.sectionId)}</span>
                </div>
                <p className="whitespace-pre-line text-[13px]">{f.text.replace("|", " — ").replace(/ — $/, "")}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <div className="text-center">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className={`tabular-nums ${strong ? "text-[30px] font-extrabold text-brand" : "text-[20px] font-bold"}`}>{value}</p>
      {sub && <p className="text-[11.5px] text-muted">{sub}</p>}
    </div>
  );
}
