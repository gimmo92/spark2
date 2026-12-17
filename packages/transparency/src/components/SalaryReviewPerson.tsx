"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, MessageSquareQuote, TriangleAlert, X } from "lucide-react";
import { PersonSections, Tooltip, inputCls, tr, useCore, useData } from "@spark/core";
import { amount, guide, perfRow, proposalIssues, PERF_SHORT, type Proposal, type Rules, type SheetRow } from "../lib/salaryReview";
import { TIER_COLOR } from "./SalaryReviewCharts";
import { eur, num } from "./format";

const pctTxt = (n: number) => `${num(n, 2)}%`;

/**
 * Side panel of a sheet row (salary review): the raise proposal next to what the manager needs to decide it,
 * the position in the band, the performance (MBO / OKR sections of the person page) and the appraisal feedback.
 */
export function PersonReviewPanel({
  row,
  proposal,
  rules,
  editable,
  residual,
  setP,
  onClose,
  onPrev,
  onNext,
}: {
  row: SheetRow;
  proposal: Proposal | undefined;
  rules: Rules;
  editable: boolean;
  /** Residual of the sheet with the current proposals. */
  residual: number;
  setP: (p: Partial<Proposal>) => void;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const { users } = useCore();
  const user = users.find((u) => u.id === row.id);
  const g = guide(row.suggested, rules.threshold);
  const is = proposalIssues(row, proposal, rules);
  const raise = amount(row.ral, proposal?.pct);
  const tier = perfRow(row.perf, rules.perfBands);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if (e.key === "ArrowDown" || e.key === "j") onNext?.();
      if (e.key === "ArrowUp" || e.key === "k") onPrev?.();
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose, onNext, onPrev]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="animate-fade absolute inset-0 bg-[#16203a]/25" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-label={row.name} className="relative flex h-full w-full max-w-[600px] flex-col bg-canvas shadow-2xl">
        <header className="flex items-center gap-3 border-b border-line bg-white px-5 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold">
              {row.name}
              {row.newHire && <span className="ml-2 rounded-full bg-[#f1ecfb] px-1.5 py-[1px] align-middle text-[10.5px] font-semibold text-[#6a3fc1]">{tr("Neoassunto")}</span>}
            </p>
            <p className="truncate text-[12px] text-muted">{[row.role, user?.team, row.email].filter(Boolean).join(" · ")}</p>
          </div>
          <Tooltip label={tr("Precedente")}>
            <button type="button" aria-label={tr("Precedente")} disabled={!onPrev} onClick={onPrev} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink disabled:opacity-30">
              <ChevronLeft className="h-4 w-4" />
            </button>
          </Tooltip>
          <Tooltip label={tr("Successivo")}>
            <button type="button" aria-label={tr("Successivo")} disabled={!onNext} onClick={onNext} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink disabled:opacity-30">
              <ChevronRight className="h-4 w-4" />
            </button>
          </Tooltip>
          <Tooltip label={tr("Chiudi")}>
            <button type="button" aria-label={tr("Chiudi")} onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
              <X className="h-4 w-4" />
            </button>
          </Tooltip>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <section className="card space-y-3 p-4">
            <div className="grid grid-cols-3 gap-3">
              <Figure label={tr("RAL attuale")} value={eur(row.ral)} />
              <Figure label={tr("Suggerito")} value={pctTxt(row.suggested)} sub={tr("Guida {0}–{1}", [pctTxt(g.lo), pctTxt(g.hi)])} />
              <Figure label={tr("Nuova RAL")} value={eur(row.ral + raise)} sub={raise ? `+${eur(raise)}` : undefined} strong />
            </div>
            <div className="grid grid-cols-[1fr_1fr] gap-3">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("% proposta")}</span>
                <span className="flex gap-2">
                  <input
                    disabled={!editable}
                    type="number"
                    step={0.1}
                    min={0}
                    className={`${inputCls} text-right tabular-nums ${is.overCap ? "border-red-300" : is.outOfGuide ? "border-amber-300" : ""}`}
                    value={proposal?.pct ?? ""}
                    onChange={(e) => setP({ pct: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })}
                  />
                  {editable && proposal?.pct !== row.suggested && (
                    <button type="button" onClick={() => setP({ pct: row.suggested })} className="shrink-0 rounded-lg border border-line px-2.5 text-[12px] font-semibold text-brand hover:border-brand">
                      {tr("Usa il suggerito")}
                    </button>
                  )}
                </span>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Una tantum")}</span>
                <input disabled={!editable} type="number" min={0} className={`${inputCls} text-right tabular-nums`} value={proposal?.oneOff ?? ""} onChange={(e) => setP({ oneOff: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })} />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Motivazione")}</span>
              <textarea disabled={!editable} rows={2} className={`${inputCls} resize-y ${is.needsReason ? "border-red-300" : ""}`} value={proposal?.reason ?? ""} onChange={(e) => setP({ reason: e.target.value })} />
            </label>
            {(is.overCap || is.outOfGuide || (row.newHire && (proposal?.pct ?? 0) > 0)) && (
              <p className={`flex items-start gap-1.5 text-[12px] font-semibold ${is.overCap ? "text-red-600" : "text-amber-700"}`}>
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {is.overCap ? tr("Sopra il tetto del {0}% per persona.", [rules.cap]) : is.outOfGuide ? tr("Proposta fuori dalla linea guida: motivazione obbligatoria.") : tr("Neoassunto: motivazione obbligatoria.")}
              </p>
            )}
            <p className={`text-[12px] font-semibold ${residual < 0 ? "text-red-600" : "text-muted"}`}>{tr("Residuo della scheda: {0}", [eur(residual)])}</p>
          </section>

          <section className="card space-y-3 p-4">
            <div className="grid grid-cols-3 gap-3">
              <Figure
                label={tr("Performance")}
                value={row.perf == null ? "—" : `${num(row.perf, 0)}/100`}
                sub={
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: TIER_COLOR[tier] }} /> {tr(PERF_SHORT[tier])}
                  </span>
                }
              />
              <Figure label={tr("Compa-ratio")} value={row.compa == null ? "—" : `${num(row.compa, 0)}%`} sub={row.band === "Banda generica" ? tr("Banda generica") : row.band} />
              <Figure label={tr("Ultimo aumento")} value={row.lastRaise ? pctTxt(row.lastRaise.pct) : "—"} sub={row.lastRaise ? row.lastRaise.date.split("-").reverse().join("/") : undefined} />
            </div>
            {row.bandRange && <BandBar range={row.bandRange} ral={row.ral} next={row.ral + raise} />}
          </section>

          <div>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Scheda di performance")}</h3>
            {user ? (
              <PersonSections key={user.id} user={user} only={["mbo", "okr"]} columns={1} empty={<p className="card px-4 py-5 text-center text-[12.5px] text-muted">{tr("Nessuna scheda MBO o OKR per questa persona")}</p>} />
            ) : (
              <p className="card px-4 py-5 text-center text-[12.5px] text-muted">{tr("Nessuna scheda MBO o OKR per questa persona")}</p>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Feedback")}</h3>
            <AppraisalFeedback key={row.id} userId={row.id} />
          </div>
        </div>
      </aside>
    </div>
  );
}

function Figure({ label, value, sub, strong }: { label: string; value: string; sub?: React.ReactNode; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-0.5 truncate text-[16px] font-bold tabular-nums ${strong ? "text-brand" : ""}`}>{value}</p>
      {sub && <p className="truncate text-[11.5px] text-muted">{sub}</p>}
    </div>
  );
}

/** The band min–max with its midpoint, today's RAL and the RAL after the proposal. */
export function BandBar({ range, ral, next }: { range: { min: number; mid: number; max: number }; ral: number; next: number }) {
  const lo = Math.min(range.min, ral) * 0.94;
  const hi = Math.max(range.max, next) * 1.04;
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  return (
    <div className="pt-1">
      <div className="relative h-9">
        <div className="absolute top-3.5 h-2 w-full rounded-full bg-[#f1f3f7]" />
        <div className="absolute top-3.5 h-2 rounded-full bg-[#d9e6f8]" style={{ left: x(range.min), width: `calc(${x(range.max)} - ${x(range.min)})` }} />
        <div className="absolute top-2.5 h-4 w-0.5 bg-[#5b8fd9]" style={{ left: x(range.mid) }} />
        {next !== ral && <div className="absolute top-[18px] h-0.5 bg-brand" style={{ left: x(ral), width: `calc(${x(next)} - ${x(ral)})` }} />}
        <span className="absolute top-2.5 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-white bg-[#8a94a6] shadow" style={{ left: x(ral) }} />
        {next !== ral && <span className="absolute top-2.5 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-white bg-brand shadow" style={{ left: x(next) }} />}
      </div>
      <div className="relative h-4 text-[11px] tabular-nums text-muted">
        <span className="absolute -translate-x-1/2" style={{ left: x(range.min) }}>
          {tr("Min")} {eur(range.min)}
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: x(range.mid) }}>
          {tr("Mid")} {eur(range.mid)}
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: x(range.max) }}>
          {tr("Max")} {eur(range.max)}
        </span>
      </div>
    </div>
  );
}

// ——— appraisal feedback, read by shape (no import of the Valutazioni module) ———

type Direction = "top_down" | "bottom_up" | "peer" | "self";
interface AppraisalLite {
  id: string;
  title: string;
  status: string;
  startDate: string;
  evaluateeIds: string[];
}
interface ReportLite {
  appraisal: { id: string; title: string; behaviours: { id: string; name: string }[]; scale: string[]; sections: { id: string; title: string }[] };
  people: {
    id: string;
    result: { final?: number | null; potential?: string; completed: number; total: number; behaviours: Record<string, { mean?: number }> };
    feedback: { direction: Direction; reviewer?: string; behaviourId?: string; sectionId?: string; text: string }[];
  }[];
}

const FROM: Record<Direction, string> = { top_down: "Dal responsabile", peer: "Dai colleghi", bottom_up: "Dai collaboratori", self: "Autovalutazione" };
const reports = new Map<string, Promise<ReportLite | null>>();
const loadReport = (id: string) => {
  if (!reports.has(id))
    reports.set(
      id,
      fetch(`/api/appraisal/report?id=${encodeURIComponent(id)}`, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<ReportLite>) : null))
        .catch(() => null),
    );
  return reports.get(id)!;
};

/** The person's latest appraisal: final index, potential, behaviours and the written feedback. */
function AppraisalFeedback({ userId }: { userId: string }) {
  const { data } = useData();
  const latest = ((data.appraisals ?? []) as unknown as AppraisalLite[])
    .filter((a) => a.status !== "bozza" && a.evaluateeIds?.includes(userId))
    .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  const [report, setReport] = useState<ReportLite | null | undefined>(undefined);

  useEffect(() => {
    if (!latest) return;
    let live = true;
    void loadReport(latest.id).then((r) => live && setReport(r));
    return () => {
      live = false;
    };
  }, [latest?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- only the appraisal id matters

  const empty = <p className="card px-4 py-5 text-center text-[12.5px] text-muted">{tr("Nessuna valutazione per questa persona")}</p>;
  if (!latest) return empty;
  if (report === undefined) return <div className="card h-28 animate-pulse" />;
  const p = report?.people.find((x) => x.id === userId);
  if (!report || !p) return empty;
  const max = report.appraisal.scale.length || 5;
  const final = p.result.final;
  const sectionTitle = (id?: string) => report.appraisal.sections.find((s) => s.id === id)?.title;
  const behaviourName = (id?: string) => report.appraisal.behaviours.find((b) => b.id === id)?.name;
  const groups = new Map<string, ReportLite["people"][number]["feedback"]>();
  for (const f of p.feedback) {
    const key = sectionTitle(f.sectionId) ?? behaviourName(f.behaviourId) ?? tr("Commenti");
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }

  return (
    <div className="space-y-3">
      <section className="card space-y-3 p-4">
        <div className="flex items-baseline gap-3">
          <p className="min-w-0 flex-1 truncate text-[13px] font-semibold">{report.appraisal.title}</p>
          <p className="text-[16px] font-bold tabular-nums">{final == null ? tr("In corso") : `${Math.round(final)}/100`}</p>
        </div>
        <p className="-mt-2 text-[11.5px] text-muted">
          {[p.result.potential && tr("Potenziale {0}", [p.result.potential]), tr("{0}/{1} schede completate", [p.result.completed, p.result.total])].filter(Boolean).join(" · ")}
        </p>
        <div className="space-y-1.5">
          {report.appraisal.behaviours.map((b) => {
            const m = p.result.behaviours[b.id]?.mean;
            return (
              <div key={b.id} className="grid grid-cols-[1fr_120px_32px] items-center gap-2 text-[12px]">
                <span className="truncate">{b.name}</span>
                <span className="h-1.5 rounded-full bg-[#f1f3f7]">
                  <span className="block h-1.5 rounded-full bg-brand" style={{ width: `${m ? ((m - 1) / Math.max(1, max - 1)) * 100 : 0}%` }} />
                </span>
                <span className="text-right tabular-nums text-muted">{m ? num(m, 1) : "—"}</span>
              </div>
            );
          })}
        </div>
      </section>
      {[...groups].map(([title, list]) => (
        <section key={title} className="card p-4">
          <h4 className="mb-2 text-[12px] font-bold">{title}</h4>
          <ul className="space-y-2.5">
            {list.map((f, i) => (
              <li key={i} className="flex gap-2 text-[12.5px]">
                <MessageSquareQuote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
                <div className="min-w-0">
                  <p>{f.text}</p>
                  <p className="text-[11px] text-muted">{[tr(FROM[f.direction] ?? f.direction), f.reviewer].filter(Boolean).join(" · ")}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!p.feedback.length && <p className="text-[12px] text-muted">{tr("Nessun commento scritto")}</p>}
    </div>
  );
}
