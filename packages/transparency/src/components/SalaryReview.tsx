"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useMemo, useState } from "react";
import { Check, ChevronDown, Download, Lock, Plus, RefreshCw, Send, Trash2, TriangleAlert, X } from "lucide-react";
import { ExportButton, GhostButton, Modal, MultiSelect, PrimaryButton, Tooltip, inputCls, tr, useAccess, useCollection, useCore, type ExcelSheet } from "@spark/core";
import { CompensationAnalysis } from "../lib/analysis/CompensationAnalysis";
import {
  BAND_POSITIONS,
  DEFAULT_PERF_BANDS,
  GENERIC_BAND,
  PERF_ROWS,
  PERF_SHORT,
  amount,
  budgetCheck,
  cascade,
  deriveBand,
  guide,
  payroll,
  perfRanges,
  perfRow,
  pool,
  proposalIssues,
  spent,
  validPerfBands,
  type Band,
  type Cycle,
  type Proposal,
  type Sheet,
} from "../lib/salaryReview";
import { newCycle, perimeterFrom, syncSheets } from "../lib/salaryReviewData";
import { SR_CYCLES, SR_HISTORY, SR_SHEETS } from "../module";
import { usePayAnalyses } from "../store";
import { eur, num } from "./format";
import { BudgetSankey, ManagerBudgets, PayForPerformance, TIER_COLOR } from "./SalaryReviewCharts";
import { PersonReviewPanel } from "./SalaryReviewPerson";

type Tab = "panoramica" | "budget" | "schede" | "approvazioni" | "chiusura";
type History = { id: string; pct: number; date: string; amount: number; cycleId: string };

const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Bozza", cls: "bg-[#eef1f5] text-[#5b6476]" },
  open: { label: "Aperto", cls: "bg-[#e8f1fd] text-[#1673e6]" },
  closed: { label: "Chiuso", cls: "bg-emerald-50 text-emerald-700" },
  submitted: { label: "Inviata", cls: "bg-amber-50 text-amber-700" },
  approved: { label: "Approvata", cls: "bg-emerald-50 text-emerald-700" },
  rejected: { label: "Rifiutata", cls: "bg-red-50 text-red-700" },
};
const Pill = ({ s }: { s: string }) => <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-[2px] text-[11px] font-semibold ${STATUS[s]?.cls ?? ""}`}>{tr(STATUS[s]?.label ?? s)}</span>;
const pctTxt = (n: number) => `${num(n, 2)}%`;

/** Compensation → Salary review: cycles with pool, cascade to the managers, merit matrix, sheets, approvals, closing. */
export function SalaryReview() {
  const { hydrated, users, notify } = useCore();
  const { allowed, isAdmin, me } = useAccess();
  const [cycles, setCycles] = useCollection<Cycle>(SR_CYCLES);
  const [sheets, setSheets] = useCollection<Sheet>(SR_SHEETS);
  const [historyDocs, setHistory] = useCollection<History>(SR_HISTORY);
  const { analyses } = usePayAnalyses();
  const search = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [creating, setCreating] = useState(false);
  const manage = isAdmin || allowed("salaryreview.manage");
  const history = useMemo(() => Object.fromEntries(historyDocs.map((h) => [h.id, { pct: h.pct, date: h.date }])), [historyDocs]);

  if (!hydrated) return <div className="card h-40 animate-pulse" />;
  const go = (p: Record<string, string>) => {
    const next = new URLSearchParams(search.toString());
    for (const [k, v] of Object.entries(p)) next.set(k, v);
    router.replace(`${path}?${next.toString()}`);
  };

  // managers see only their own sheets of open cycles
  if (!manage) {
    const mine = sheets.filter((s) => s.managerId === me?.id && s.cycleStatus === "open");
    const sel = mine.find((s) => s.cycleId === search.get("ciclo")) ?? mine[0];
    if (!sel) return <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessun ciclo di salary review aperto per te")}</div>;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[18px] font-bold">{tr("Salary review")}</h1>
          {mine.length > 1 ? (
            <select className={`${inputCls} w-auto`} value={sel.cycleId} onChange={(e) => go({ ciclo: e.target.value })}>
              {mine.map((s) => (
                <option key={s.cycleId} value={s.cycleId}>
                  {s.cycleName}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-[13px] font-semibold text-muted">{sel.cycleName}</span>
          )}
        </div>
        <SheetEditor key={sel.id} sheet={sel} manage={false} save={(next) => setSheets((prev) => prev.map((x) => (x.id === next.id ? next : x)))} notify={notify} />
      </div>
    );
  }

  const sorted = [...cycles].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const c = sorted.find((x) => x.id === search.get("ciclo")) ?? sorted[0];
  const tab = (search.get("tab") as Tab) || "panoramica";
  const cycleSheets = c ? sheets.filter((s) => s.cycleId === c.id) : [];

  /** Saves the cycle; while open, the managers' sheets follow (budgets, rows, rules; proposals kept). */
  const saveCycle = (next: Cycle) => {
    setCycles((prev) => (prev.some((x) => x.id === next.id) ? prev.map((x) => (x.id === next.id ? next : x)) : [next, ...prev]));
    if (next.status !== "draft")
      setSheets((prev) => {
        const synced = syncSheets(next, prev.filter((s) => s.cycleId === next.id), history);
        return [...prev.filter((s) => s.cycleId !== next.id), ...synced];
      });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{tr("Salary review")}</h1>
        {c && (
          <>
            <select className={`${inputCls} w-auto font-semibold`} value={c.id} onChange={(e) => go({ ciclo: e.target.value })} aria-label={tr("Ciclo")}>
              {sorted.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <Pill s={c.status} />
          </>
        )}
        <GhostButton onClick={() => setCreating(true)} className="ml-auto inline-flex items-center gap-1.5 border border-line">
          <Plus className="h-3.5 w-3.5" /> {tr("Nuovo ciclo")}
        </GhostButton>
      </div>

      {!c ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessun ciclo: creane uno dai dati caricati in Compensation.")}</div>
      ) : (
        <>
          <CycleKpis c={c} sheets={cycleSheets} />
          <div className="flex flex-wrap gap-1 border-b border-line">
            {(
              [
                ["panoramica", "Panoramica"],
                ["budget", "Budget"],
                ["schede", "Schede manager"],
                ["approvazioni", "Approvazioni"],
                ["chiusura", "Lettere e paghe"],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button key={k} type="button" onClick={() => go({ tab: k })} className={`-mb-px border-b-2 px-3 py-2 text-[12.5px] font-semibold ${tab === k ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"}`}>
                {tr(label)}
                {k === "approvazioni" && cycleSheets.some((s) => s.status === "submitted") && (
                  <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[11px] text-amber-800">{cycleSheets.filter((s) => s.status === "submitted").length}</span>
                )}
              </button>
            ))}
          </div>
          {tab === "panoramica" && <OverviewTab c={c} sheets={cycleSheets} users={users} open={(id) => go({ tab: "schede", scheda: id })} />}
          {tab === "budget" && <BudgetTab key={c.id} c={c} save={saveCycle} users={users} notify={notify} />}
          {tab === "schede" && <SheetsTab c={c} sheets={cycleSheets} users={users} setSheets={setSheets} notify={notify} selected={search.get("scheda") ?? ""} select={(id) => go({ scheda: id })} />}
          {tab === "approvazioni" && <ApprovalsTab c={c} sheets={cycleSheets} users={users} setSheets={setSheets} notify={notify} />}
          {tab === "chiusura" && (
            <CloseTab
              c={c}
              sheets={cycleSheets}
              users={users}
              close={() => {
                const date = new Date().toISOString().slice(0, 10);
                const raises: History[] = cycleSheets.flatMap((s) =>
                  s.rows.filter((r) => s.proposals[r.id]?.status === "approved" && (s.proposals[r.id]?.pct ?? 0) > 0).map((r) => ({ id: r.id, pct: s.proposals[r.id].pct!, date, amount: amount(r.ral, s.proposals[r.id].pct), cycleId: c.id })),
                );
                setHistory((prev) => [...prev.filter((h) => !raises.some((x) => x.id === h.id)), ...raises]);
                saveCycle({ ...c, status: "closed", closedAt: date });
                notify(tr("Ciclo chiuso: {0} aumenti registrati nello storico", [raises.length]));
              }}
            />
          )}
        </>
      )}

      {creating && (
        <NewCycleModal
          analyses={analyses.map((a) => ({ id: a.id, name: a.name }))}
          onClose={() => setCreating(false)}
          onCreate={(name, analysisId) => {
            const doc = analyses.find((a) => a.id === analysisId);
            const employees = CompensationAnalysis.fromSnapshot(doc?.snapshot)?.employees ?? [];
            const cycle = newCycle(`sr${Date.now().toString(36)}`, name, analysisId, perimeterFrom(employees, users));
            saveCycle(cycle);
            setCreating(false);
            go({ ciclo: cycle.id, tab: "budget" });
            notify(cycle.people.length ? tr("Ciclo creato: {0} persone nel perimetro", [cycle.people.length]) : tr("Nessuna persona dei dati caricati corrisponde agli utenti Spark"));
          }}
        />
      )}
    </div>
  );
}

function Kpi({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className="card px-4 py-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-1 text-[20px] font-bold tabular-nums ${warn ? "text-red-600" : ""}`}>{value}</p>
      {sub && <p className="text-[12px] text-muted">{sub}</p>}
    </div>
  );
}

function CycleKpis({ c, sheets }: { c: Cycle; sheets: Sheet[] }) {
  const allocated = Object.values(c.allocations).reduce((s, a) => s + a.direct, 0);
  const proposed = sheets.reduce((s, x) => s + spent(x.rows, x.proposals), 0);
  return (
    <div className="grid gap-3 sm:grid-cols-5">
      <Kpi label={tr("Monte salari")} value={eur(payroll(c.people))} sub={tr("{0} persone in ciclo", [c.people.length])} />
      <Kpi label={tr("Pool")} value={eur(pool(c))} sub={c.poolMode === "percent" ? pctTxt(c.poolPct) : tr("Importo assoluto")} />
      <Kpi label={tr("Allocato ai manager")} value={eur(allocated)} />
      <Kpi label={tr("Proposto")} value={eur(proposed)} />
      <Kpi label={tr("Residuo")} value={eur(allocated - proposed)} warn={allocated - proposed < 0} />
    </div>
  );
}

function SheetKpis({ s }: { s: Sheet }) {
  const used = spent(s.rows, s.proposals);
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Kpi label={tr("Budget scheda")} value={eur(s.budget)} sub={tr("{0} riporti diretti", [s.rows.length])} />
      <Kpi label={tr("Proposto")} value={eur(used)} />
      <Kpi label={tr("Residuo")} value={eur(s.budget - used)} warn={s.budget - used < 0} />
    </div>
  );
}

function Card({ title, help, children, actions }: { title: string; help?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="card space-y-3 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[14px] font-bold">{title}</h2>
        {actions && <div className="ml-auto flex flex-wrap gap-2">{actions}</div>}
      </div>
      {help && <p className="-mt-1 text-[12px] text-muted">{help}</p>}
      {children}
    </section>
  );
}

const Lbl = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block">
    <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-muted">{label}</span>
    {children}
  </label>
);

function BudgetTab({ c, save, users, notify }: { c: Cycle; save: (c: Cycle) => void; users: { id: string; firstName: string; lastName: string; email: string; role?: string }[]; notify: (m: string) => void }) {
  const [matrix, setMatrix] = useState(c.matrix);
  const [perfBands, setPerfBands] = useState<number[]>(c.rules.perfBands ?? DEFAULT_PERF_BANDS);
  const bandsOk = validPerfBands(perfBands);
  const ranges = perfRanges(bandsOk ? perfBands : undefined);
  const matrixChanged = JSON.stringify(matrix) !== JSON.stringify(c.matrix) || JSON.stringify(perfBands) !== JSON.stringify(c.rules.perfBands ?? DEFAULT_PERF_BANDS);
  const [bands, setBands] = useState(c.bands);
  const ro = c.status === "closed";
  const set = (p: Partial<Cycle>) => save({ ...c, ...p });
  const roles = [...new Set(c.people.map((p) => p.role).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));
  const name = (id: string) => {
    const u = users.find((x) => x.id === id);
    const role = c.people.find((p) => p.id === id)?.role || u?.role || "";
    return u ? { n: `${u.firstName} ${u.lastName}`, e: u.email, r: role } : { n: id, e: "", r: role };
  };
  const monte = (m: string) => {
    const tree = new Set<string>();
    const walk = (id: string) => c.people.filter((p) => p.managerId === id && !tree.has(p.id)).forEach((p) => (tree.add(p.id), walk(p.id)));
    walk(m);
    return c.people.filter((p) => tree.has(p.id)).reduce((s, p) => s + p.ral, 0);
  };
  const managers = Object.keys(c.allocations).sort((a, b) => monte(b) - monte(a));

  const derive = () => {
    // one band per role the first time, then min / mid / max from the RALs (P10 / median / P90)
    let next = bands;
    if (!next.some((b) => b.id !== GENERIC_BAND)) next = [...next, ...roles.map((r, i) => ({ id: `b${Date.now().toString(36)}${i}`, name: r, min: 0, mid: 0, max: 0, roles: [r] }))];
    next = next.map((b) => {
      const rals = c.people.filter((p) => (b.id === GENERIC_BAND ? !next.some((x) => x.id !== GENERIC_BAND && x.roles.includes(p.role)) : b.roles.includes(p.role))).map((p) => p.ral);
      const d = deriveBand(rals);
      return d ? { ...b, ...d } : b;
    });
    setBands(next);
    save({ ...c, bands: next });
    notify(tr("Bande ricalcolate da P10, mediana e P90 delle RAL"));
  };

  return (
    <div className="space-y-4">
      <Card
        title={tr("Pool complessivo")}
        help={tr("Ogni perimetro riceve la stessa percentuale del proprio monte salari, oppure un importo fisso.")}
        actions={
          !ro && (
            <>
              <GhostButton className="inline-flex items-center gap-1.5 border border-line" onClick={() => { set({ allocations: cascade(c, Object.fromEntries(Object.entries(c.allocations).filter(([, a]) => !a.auto))) }); notify(tr("Cascata ricalcolata")); }}>
                <RefreshCw className="h-3.5 w-3.5" /> {tr("Ricalcola tutta la cascata")}
              </GhostButton>
              <GhostButton className="border border-line" onClick={derive}>
                {tr("Deriva bande dalla distribuzione")}
              </GhostButton>
              {c.status === "draft" && (
                <PrimaryButton onClick={() => { save({ ...c, status: "open" }); notify(tr("Ciclo aperto: i manager vedono le loro schede")); }}>{tr("Apri ciclo ai manager")}</PrimaryButton>
              )}
            </>
          )
        }
      >
        <div className="grid gap-3 sm:grid-cols-4">
          <Lbl label={tr("Nome ciclo")}>
            <input disabled={ro} className={inputCls} value={c.name} onChange={(e) => set({ name: e.target.value })} />
          </Lbl>
          <Lbl label={tr("Cascata")}>
            <select disabled={ro} className={inputCls} value={c.cascade} onChange={(e) => { const next = { ...c, cascade: e.target.value as Cycle["cascade"] }; save({ ...next, allocations: cascade(next) }); }}>
              <option value="flat">{tr("Piatta: ogni manager riceve il budget da HR")}</option>
              <option value="hierarchical">{tr("Gerarchica: HR assegna i responsabili di primo livello")}</option>
            </select>
          </Lbl>
          <Lbl label={tr("Modalità pool")}>
            <select disabled={ro} className={inputCls} value={c.poolMode} onChange={(e) => set({ poolMode: e.target.value as Cycle["poolMode"] })}>
              <option value="percent">{tr("Percentuale del monte salari")}</option>
              <option value="absolute">{tr("Importo assoluto")}</option>
            </select>
          </Lbl>
          {c.poolMode === "percent" ? (
            <Lbl label={tr("Percentuale")}>
              <input disabled={ro} type="number" step={0.1} min={0} className={inputCls} value={c.poolPct} onChange={(e) => set({ poolPct: Math.max(0, Number(e.target.value) || 0) })} />
            </Lbl>
          ) : (
            <Lbl label={tr("Importo")}>
              <input disabled={ro} type="number" min={0} className={inputCls} value={c.poolAmount} onChange={(e) => set({ poolAmount: Math.max(0, Number(e.target.value) || 0) })} />
            </Lbl>
          )}
        </div>
      </Card>

      <Card title={tr("Regole")}>
        <div className="grid gap-3 sm:grid-cols-4">
          <Lbl label={tr("Tetto % per persona")}>
            <input disabled={ro} type="number" step={0.5} min={0} className={inputCls} value={c.rules.cap} onChange={(e) => set({ rules: { ...c.rules, cap: Math.max(0, Number(e.target.value) || 0) } })} />
          </Lbl>
          <Lbl label={tr("Soglia scostamento (punti %)")}>
            <input disabled={ro} type="number" step={0.5} min={0} className={inputCls} value={c.rules.threshold} onChange={(e) => set({ rules: { ...c.rules, threshold: Math.max(0, Number(e.target.value) || 0) } })} />
          </Lbl>
          <Lbl label={tr("Neoassunti sotto i mesi")}>
            <input disabled={ro} type="number" min={0} className={inputCls} value={c.rules.newHireMonths} onChange={(e) => set({ rules: { ...c.rules, newHireMonths: Math.max(0, Number(e.target.value) || 0) } })} />
          </Lbl>
          <Lbl label={tr("Se si sfora il budget")}>
            <select disabled={ro} className={inputCls} value={c.rules.overBudget} onChange={(e) => set({ rules: { ...c.rules, overBudget: e.target.value as "alert" | "block" } })}>
              <option value="alert">{tr("Alert, la proposta resta")}</option>
              <option value="block">{tr("Blocco")}</option>
            </select>
          </Lbl>
        </div>
        <p className="text-[12px] text-muted">{tr("I neoassunti restano nella scheda con suggerito 0%: un aumento richiede la motivazione.")}</p>
      </Card>

      <Card
        title={tr("Merit matrix")}
        help={bandsOk ? tr("Senza valutazione la matrice usa solo la posizione in banda. Fuori soglia: motivazione obbligatoria.") : tr("Le soglie delle fasce devono essere decrescenti, tra 1 e 100.")}
        actions={!ro && <PrimaryButton disabled={!matrixChanged || !bandsOk} onClick={() => { save({ ...c, matrix, rules: { ...c.rules, perfBands } }); notify(tr("Matrice salvata")); }}>{tr("Salva matrice")}</PrimaryButton>}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
                <th className="py-2">{tr("Performance")}</th>
                {BAND_POSITIONS.map((b) => (
                  <th key={b} className="px-2 py-2 text-center">
                    {tr(b)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERF_ROWS.map((row, i) => (
                <tr key={row} className="border-b border-line last:border-0">
                  <td className="py-2">
                    <p className="flex items-center gap-1.5 font-semibold">
                      <span className="h-2 w-2 rounded-full" style={{ background: TIER_COLOR[i] }} />
                      {tr(PERF_SHORT[i])}
                    </p>
                    {ranges[i] && (
                      <p className="mt-1 flex items-center gap-1 text-[11.5px] text-muted">
                        {i < 3 ? (
                          <>
                            {tr("da")}
                            <input
                              disabled={ro}
                              type="number"
                              min={1}
                              max={100}
                              aria-label={tr("Soglia {0}", [tr(PERF_SHORT[i])])}
                              className={`${inputCls} !w-[58px] !px-1.5 !py-0.5 text-right tabular-nums ${bandsOk ? "" : "border-red-300"}`}
                              value={perfBands[i] ?? ""}
                              onChange={(e) => setPerfBands(perfBands.map((x, k) => (k === i ? Math.round(Number(e.target.value) || 0) : x)))}
                            />
                            {tr("a {0}", [ranges[i]![1]])}
                          </>
                        ) : (
                          tr("da 0 a {0}", [ranges[i]![1]])
                        )}
                      </p>
                    )}
                  </td>
                  {matrix[i].map((v, j) => (
                    <td key={j} className="px-2 py-1.5 text-center">
                      <span className="relative inline-block w-[84px]">
                        <input
                          disabled={ro}
                          type="number"
                          step={0.5}
                          min={0}
                          aria-label={`${tr(row)} · ${tr(BAND_POSITIONS[j])}`}
                          className={`${inputCls} pr-6 text-right tabular-nums`}
                          value={v}
                          onChange={(e) => setMatrix(matrix.map((r, a) => (a === i ? r.map((x, b) => (b === j ? Math.max(0, Number(e.target.value) || 0) : x)) : r)))}
                        />
                        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-muted">%</span>
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={tr("Allocazione per manager")} help={c.cascade === "hierarchical" ? tr("HR assegna il primo livello. Chi ha manager sotto di sé divide il budget e può trattenere una quota per le persone dirette.") : tr("Ogni manager riceve il budget sui propri riporti diretti.")}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
                <th className="py-2">{tr("Manager")}</th>
                <th className="px-3 py-2 text-right">{tr("Monte")}</th>
                <th className="px-3 py-2">{tr("Budget")}</th>
                <th className="px-3 py-2">{tr("Quota diretti")}</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {managers.map((m) => {
                const a = c.allocations[m];
                const who = name(m);
                const edit = (p: Partial<typeof a>) => save({ ...c, allocations: { ...c.allocations, [m]: { ...a, ...p, auto: false } } });
                return (
                  <tr key={m} className="border-b border-line last:border-0">
                    <td className="py-2">
                      <p className="font-semibold">{who.n}</p>
                      <p className="text-[12px]">{who.r || "—"}</p>
                      <p className="text-[11px] text-muted">{who.e}</p>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{eur(monte(m))}</td>
                    <td className="px-3 py-2">
                      <input disabled={ro || c.cascade === "flat"} type="number" min={0} className={`${inputCls} w-[120px] text-right tabular-nums`} value={a.budget} onChange={(e) => edit({ budget: Math.max(0, Number(e.target.value) || 0), ...(c.cascade === "flat" && { direct: Math.max(0, Number(e.target.value) || 0) }) })} />
                    </td>
                    <td className="px-3 py-2">
                      <input disabled={ro} type="number" min={0} className={`${inputCls} w-[120px] text-right tabular-nums`} value={a.direct} onChange={(e) => edit({ direct: Math.max(0, Number(e.target.value) || 0), ...(c.cascade === "flat" && { budget: Math.max(0, Number(e.target.value) || 0) }) })} />
                    </td>
                    <td className="py-2">{a.auto && <span className="rounded-full bg-[#eef1f5] px-2 py-[2px] text-[11px] font-semibold text-muted">auto</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!managers.length && <p className="py-6 text-center text-[12.5px] text-muted">{tr("Nessun manager nel perimetro: assegna i responsabili agli utenti.")}</p>}
        </div>
      </Card>

      <Card title={tr("Bande retributive")} actions={!ro && <PrimaryButton disabled={JSON.stringify(bands) === JSON.stringify(c.bands)} onClick={() => { save({ ...c, bands }); notify(tr("Bande salvate")); }}>{tr("Salva bande")}</PrimaryButton>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
                <th className="py-2">{tr("Banda")}</th>
                <th className="px-2 py-2">{tr("Min")}</th>
                <th className="px-2 py-2">{tr("Mid")}</th>
                <th className="px-2 py-2">{tr("Max")}</th>
                <th className="px-2 py-2">{tr("Ruoli")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {bands.map((b) => {
                const setB = (p: Partial<Band>) => setBands(bands.map((x) => (x.id === b.id ? { ...x, ...p } : x)));
                return (
                  <tr key={b.id} className="border-b border-line last:border-0 align-top">
                    <td className="py-1.5 pr-2">
                      <input disabled={ro || b.id === GENERIC_BAND} className={inputCls} value={b.id === GENERIC_BAND ? tr("Banda generica") : b.name} onChange={(e) => setB({ name: e.target.value })} />
                    </td>
                    {(["min", "mid", "max"] as const).map((k) => (
                      <td key={k} className="px-2 py-1.5">
                        <input disabled={ro} type="number" min={0} className={`${inputCls} w-[110px] text-right tabular-nums`} value={b[k]} onChange={(e) => setB({ [k]: Math.max(0, Number(e.target.value) || 0) })} />
                      </td>
                    ))}
                    <td className="min-w-[220px] px-2 py-1.5">
                      {b.id === GENERIC_BAND ? (
                        <span className="text-[12px] text-muted">{tr("Chi non ha una banda del proprio ruolo")}</span>
                      ) : (
                        <MultiSelect options={roles.map((r) => ({ value: r, label: r }))} value={b.roles} onChange={(v) => setB({ roles: v })} placeholder={tr("Ruoli")} searchPlaceholder={tr("Cerca ruolo…")} maxChips={3} />
                      )}
                    </td>
                    <td className="py-1.5">
                      {b.id !== GENERIC_BAND && !ro && (
                        <Tooltip label={tr("Elimina")}>
                          <button type="button" aria-label={tr("Elimina")} onClick={() => setBands(bands.filter((x) => x.id !== b.id))} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-red-50 hover:text-red-600">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!ro && (
          <button type="button" onClick={() => setBands([...bands, { id: `b${Date.now().toString(36)}`, name: "", min: 0, mid: 0, max: 0, roles: [] }])} className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-brand hover:underline">
            <Plus className="h-3.5 w-3.5" /> {tr("Nuova banda")}
          </button>
        )}
      </Card>
    </div>
  );
}

/** Panoramica: where the pool goes (Sankey), pay for performance, budget per manager; Excel of the proposals. */
function OverviewTab({ c, sheets, users, open }: { c: Cycle; sheets: Sheet[]; users: { id: string; firstName: string; lastName: string; email: string }[]; open: (sheetId: string) => void }) {
  const name = useCallback(
    (id: string) => {
      const u = users.find((x) => x.id === id);
      return u ? `${u.firstName} ${u.lastName}` : id;
    },
    [users],
  );
  if (c.status === "draft") return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Il ciclo non è ancora aperto: le schede dei manager si creano all'apertura.")}</div>;
  const excel = (): ExcelSheet[] => [
    {
      name: tr("Proposte"),
      columns: [
        { header: tr("Manager") },
        { header: tr("Dipendente") },
        { header: tr("Ruolo") },
        { header: tr("RAL"), kind: "money" },
        { header: tr("Performance"), kind: "number" },
        { header: tr("Fascia di performance") },
        { header: tr("Compa-ratio"), kind: "percent" },
        { header: tr("Suggerito"), kind: "percent" },
        { header: tr("% proposta"), kind: "percent" },
        { header: tr("Importo"), kind: "money" },
        { header: tr("Una tantum"), kind: "money" },
        { header: tr("Stato") },
        { header: tr("Motivazione") },
      ],
      rows: sheets.flatMap((s) =>
        s.rows.map((r) => {
          const p = s.proposals[r.id];
          return [name(s.managerId), r.name, r.role, r.ral, r.perf, tr(PERF_SHORT[perfRow(r.perf, s.rules.perfBands)]), r.compa, r.suggested, p?.pct ?? null, amount(r.ral, p?.pct), p?.oneOff ?? null, tr(STATUS[p?.status ?? "draft"]?.label ?? ""), p?.reason ?? ""];
        }),
      ),
    },
    {
      name: tr("Manager"),
      columns: [{ header: tr("Manager") }, { header: tr("Persone"), kind: "number" }, { header: tr("Budget"), kind: "money" }, { header: tr("Proposto"), kind: "money" }, { header: tr("Residuo"), kind: "money" }, { header: tr("Stato") }],
      rows: sheets.map((s) => {
        const used = spent(s.rows, s.proposals);
        return [name(s.managerId), s.rows.length, s.budget, used, s.budget - used, tr(STATUS[s.status]?.label ?? "")];
      }),
    },
  ];
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <ExportButton name={`salary-review-${c.name}`} sheets={excel} disabled={!sheets.length} />
      </div>
      <BudgetSankey c={c} sheets={sheets} name={name} />
      <div className="grid gap-4 lg:grid-cols-2">
        <PayForPerformance sheets={sheets} />
        <ManagerBudgets sheets={sheets} name={name} onOpen={open} />
      </div>
    </div>
  );
}

function SheetsTab({
  c,
  sheets,
  users,
  setSheets,
  notify,
  selected: sel,
  select: setSel,
}: {
  c: Cycle;
  sheets: Sheet[];
  users: { id: string; firstName: string; lastName: string }[];
  setSheets: (fn: (p: Sheet[]) => Sheet[]) => void;
  notify: (m: string) => void;
  selected: string;
  select: (id: string) => void;
}) {
  if (c.status === "draft") return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Le schede si creano quando apri il ciclo ai manager.")}</div>;
  const name = (id: string) => {
    const u = users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}` : id;
  };
  const list = [...sheets].sort((a, b) => name(a.managerId).localeCompare(name(b.managerId), "it"));
  const s = list.find((x) => x.id === sel) ?? list[0];
  if (!s) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Nessuna scheda")}</div>;
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Scheda manager")}</span>
        <select className={`${inputCls} w-auto`} value={s.id} onChange={(e) => setSel(e.target.value)}>
          {list.map((x) => (
            <option key={x.id} value={x.id}>
              {name(x.managerId)} · {tr(STATUS[x.status].label)}
            </option>
          ))}
        </select>
      </label>
      <SheetEditor key={s.id} sheet={s} manage save={(next) => setSheets((prev) => prev.map((x) => (x.id === next.id ? next : x)))} notify={notify} />
    </div>
  );
}

/** One manager's sheet: direct reports with suggested raise, guide, proposal, one-off, reason; submit. */
function SheetEditor({ sheet, manage, save, notify }: { sheet: Sheet; manage: boolean; save: (s: Sheet) => void; notify: (m: string) => void }) {
  const [props, setProps] = useState<Record<string, Proposal>>(sheet.proposals);
  const editable = sheet.cycleStatus === "open" && (sheet.status === "draft" || sheet.status === "rejected");
  const used = spent(sheet.rows, props);
  const check = budgetCheck(sheet.budget, used, sheet.rules);
  const setP = (id: string, p: Partial<Proposal>) => setProps((x) => ({ ...x, [id]: { ...x[id], ...p } }));
  const issues = Object.fromEntries(sheet.rows.map((r) => [r.id, proposalIssues(r, props[r.id], sheet.rules)]));
  const changed = JSON.stringify(props) !== JSON.stringify(sheet.proposals);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const openIdx = sheet.rows.findIndex((r) => r.id === openRow);

  const persist = (status?: Sheet["status"]) => {
    const proposals = status === "submitted" ? Object.fromEntries(Object.entries(props).map(([k, v]) => [k, { ...v, status: "submitted" as const }])) : props;
    save({ ...sheet, proposals, ...(status && { status, submittedAt: new Date().toISOString().slice(0, 10) }) });
  };
  const submit = () => {
    const missing = Object.values(issues).filter((x) => x.needsReason).length;
    const over = Object.values(issues).filter((x) => x.overCap).length;
    if (missing) return notify(tr("Motivazione obbligatoria per {0} proposte fuori linea guida", [missing]));
    if (over) return notify(tr("{0} proposte superano il tetto del {1}%", [over, sheet.rules.cap]));
    if (check.blocking) return notify(tr("Budget superato di {0}: riduci le proposte", [eur(-check.residual)]));
    persist("submitted");
    notify(tr("Scheda inviata in approvazione"));
  };

  return (
    <div className="space-y-3">
      {!manage && <SheetKpis s={{ ...sheet, proposals: props }} />}
      <div className={`card flex flex-wrap items-center gap-4 px-4 py-3 ${check.over ? "ring-1 ring-red-200" : ""}`}>
        <span className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Budget scheda")}</span>
        <span className="text-[16px] font-bold tabular-nums">{eur(sheet.budget)}</span>
        <span className={`text-[13px] font-semibold ${check.over ? "text-red-600" : "text-muted"}`}>{tr("Residuo: {0}", [eur(check.residual)])}</span>
        {check.over && (
          <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-red-600">
            <TriangleAlert className="h-3.5 w-3.5" /> {sheet.rules.overBudget === "block" ? tr("Budget superato: la scheda non si può inviare") : tr("Budget superato")}
          </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          <Pill s={sheet.status} />
          {editable && (
            <>
              <GhostButton disabled={!changed} onClick={() => { persist(); notify(tr("Bozza salvata")); }}>{tr("Salva bozza")}</GhostButton>
              <PrimaryButton onClick={submit} className="inline-flex items-center gap-1.5">
                <Send className="h-3.5 w-3.5" /> {tr("Invia in approvazione")}
              </PrimaryButton>
            </>
          )}
        </span>
      </div>
      {sheet.status === "rejected" && sheet.note && <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] text-red-800">{tr("Rifiutata da HR: {0}", [sheet.note])}</p>}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1180px] text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[10.5px] font-bold uppercase tracking-wide text-muted">
              <th className="px-3 py-2.5">{tr("Dipendente")}</th>
              <th className="px-2 py-2.5 text-right">{tr("RAL")}</th>
              <th className="px-2 py-2.5 text-right">{tr("Performance")}</th>
              <th className="px-2 py-2.5">{tr("Banda")}</th>
              <th className="px-2 py-2.5 text-right">{tr("Compa")}</th>
              <th className="px-2 py-2.5">{tr("Ultimo aumento")}</th>
              <th className="px-2 py-2.5 text-right">{tr("Suggerito")}</th>
              <th className="px-2 py-2.5">{tr("% proposta")}</th>
              <th className="px-2 py-2.5">{tr("Una tantum")}</th>
              <th className="px-2 py-2.5 text-right">{tr("Importo")}</th>
              <th className="px-2 py-2.5">{tr("Motivazione")}</th>
              <th className="px-3 py-2.5">{tr("Stato")}</th>
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((r) => {
              const p = props[r.id];
              const g = guide(r.suggested, sheet.rules.threshold);
              const is = issues[r.id];
              return (
                <Fragment key={r.id}>
                  <tr className="border-b border-line align-top last:border-0">
                    <td className="px-3 py-2">
                      <p className="font-semibold">
                        <button type="button" onClick={() => setOpenRow(r.id)} className="text-left font-semibold text-ink underline decoration-line decoration-dotted underline-offset-4 hover:text-brand hover:decoration-brand">
                          {r.name}
                        </button>
                        {r.newHire && <span className="ml-1.5 rounded-full bg-[#f1ecfb] px-1.5 py-[1px] text-[10.5px] font-semibold text-[#6a3fc1]">{tr("Neoassunto")}</span>}
                      </p>
                      <p className="text-[11.5px] text-muted">{tr("Guida {0}–{1}", [pctTxt(g.lo), pctTxt(g.hi)])}</p>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{eur(r.ral)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ background: TIER_COLOR[perfRow(r.perf, sheet.rules.perfBands)] }} />
                        {r.perf == null ? "—" : num(r.perf, 0)}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <p>{r.band === "Banda generica" ? tr("Banda generica") : r.band}</p>
                      <p className="text-[11px] text-muted">{r.position == null ? tr("banda non definita") : tr(BAND_POSITIONS[r.position])}</p>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.compa == null ? "—" : `${num(r.compa, 0)}%`}</td>
                    <td className="px-2 py-2 text-muted">{r.lastRaise ? `${pctTxt(r.lastRaise.pct)} · ${r.lastRaise.date.split("-").reverse().join("/")}` : "—"}</td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">{pctTxt(r.suggested)}</td>
                    <td className="px-2 py-2">
                      <input
                        disabled={!editable}
                        type="number"
                        step={0.1}
                        min={0}
                        className={`${inputCls} w-[80px] !py-1 text-right tabular-nums ${is.overCap ? "border-red-300" : is.outOfGuide ? "border-amber-300" : ""}`}
                        value={p?.pct ?? ""}
                        onChange={(e) => setP(r.id, { pct: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input disabled={!editable} type="number" min={0} className={`${inputCls} w-[92px] !py-1 text-right tabular-nums`} value={p?.oneOff ?? ""} onChange={(e) => setP(r.id, { oneOff: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })} />
                    </td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">{eur(amount(r.ral, p?.pct))}</td>
                    <td className="px-2 py-2">
                      <textarea disabled={!editable} rows={1} className={`${inputCls} min-w-[180px] !py-1 resize-y ${is.needsReason ? "border-red-300" : ""}`} value={p?.reason ?? ""} onChange={(e) => setP(r.id, { reason: e.target.value })} />
                    </td>
                    <td className="px-3 py-2">
                      <Pill s={p?.status ?? "draft"} />
                      {p?.note && <p className="mt-1 text-[11px] text-muted">{p.note}</p>}
                    </td>
                  </tr>
                  {(is.outOfGuide || is.overCap || (r.newHire && (p?.pct ?? 0) > 0)) && (
                    <tr className="border-b border-line">
                      <td colSpan={12} className="px-3 pb-2 text-[11.5px] font-semibold">
                        {is.overCap ? (
                          <span className="text-red-600">{tr("Sopra il tetto del {0}% per persona.", [sheet.rules.cap])}</span>
                        ) : is.outOfGuide ? (
                          <span className="text-amber-700">{tr("Proposta fuori dalla linea guida ({0}–{1}, suggerito {2}).", [pctTxt(g.lo), pctTxt(g.hi), pctTxt(r.suggested)])} {tr("Motivazione obbligatoria.")}</span>
                        ) : (
                          <span className="text-amber-700">{tr("Neoassunto: motivazione obbligatoria.")}</span>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {!sheet.rows.length && <p className="py-8 text-center text-[12.5px] text-muted">{tr("Nessun riporto diretto in questo ciclo")}</p>}
      </div>
      {openIdx >= 0 && (
        <PersonReviewPanel
          row={sheet.rows[openIdx]!}
          proposal={props[sheet.rows[openIdx]!.id]}
          rules={sheet.rules}
          editable={editable}
          residual={check.residual}
          setP={(p) => setP(sheet.rows[openIdx]!.id, p)}
          onClose={() => setOpenRow(null)}
          onPrev={openIdx > 0 ? () => setOpenRow(sheet.rows[openIdx - 1]!.id) : undefined}
          onNext={openIdx < sheet.rows.length - 1 ? () => setOpenRow(sheet.rows[openIdx + 1]!.id) : undefined}
        />
      )}
      {!editable && sheet.status !== "draft" && (
        <p className="flex items-center gap-1.5 text-[12px] text-muted">
          <Lock className="h-3.5 w-3.5" /> {sheet.status === "submitted" ? tr("Inviata: in attesa della revisione di HR.") : sheet.cycleStatus === "closed" ? tr("Ciclo chiuso: sola lettura.") : tr("Approvata.")}
        </p>
      )}
    </div>
  );
}

function ApprovalsTab({ c, sheets, users, setSheets, notify }: { c: Cycle; sheets: Sheet[]; users: { id: string; firstName: string; lastName: string }[]; setSheets: (fn: (p: Sheet[]) => Sheet[]) => void; notify: (m: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Sheet | null>(null);
  const [note, setNote] = useState("");
  const pending = sheets.filter((s) => s.status === "submitted");
  const name = (id: string) => {
    const u = users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}` : id;
  };
  const put = (s: Sheet) => setSheets((prev) => prev.map((x) => (x.id === s.id ? s : x)));
  const decideAll = (s: Sheet, status: "approved" | "rejected", n?: string) => {
    const proposals = Object.fromEntries(Object.entries(s.proposals).map(([k, v]) => [k, v.status === "rejected" && status === "approved" ? v : { ...v, status: status === "approved" ? ("approved" as const) : ("draft" as const) }]));
    put({ ...s, status, proposals, ...(n ? { note: n } : {}) });
    notify(status === "approved" ? tr("Scheda di {0} approvata", [name(s.managerId)]) : tr("Scheda di {0} rimandata al manager", [name(s.managerId)]));
  };
  const decideOne = (s: Sheet, id: string, status: "approved" | "rejected") => put({ ...s, proposals: { ...s.proposals, [id]: { ...s.proposals[id], status } } });
  if (c.status === "draft") return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Il ciclo non è ancora aperto.")}</div>;
  if (!pending.length) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Nessuna scheda inviata in attesa di revisione.")}</div>;
  return (
    <div className="space-y-3">
      {pending.map((s) => {
        const used = spent(s.rows, s.proposals);
        const outGuide = s.rows.filter((r) => proposalIssues(r, s.proposals[r.id], s.rules).outOfGuide).length;
        const isOpen = open === s.id;
        return (
          <section key={s.id} className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-4 px-4 py-3">
              <button type="button" onClick={() => setOpen(isOpen ? null : s.id)} className="inline-flex items-center gap-2 text-left font-semibold">
                <ChevronDown className={`h-3.5 w-3.5 text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} />
                {name(s.managerId)}
              </button>
              <span className="text-[12.5px] text-muted">{tr("Budget {0} · proposto {1} · residuo {2}", [eur(s.budget), eur(used), eur(s.budget - used)])}</span>
              {outGuide > 0 && <span className="text-[12px] font-semibold text-amber-700">{tr("{0} fuori linea guida", [outGuide])}</span>}
              <span className="ml-auto flex gap-2">
                <GhostButton onClick={() => { setRejecting(s); setNote(""); }} className="inline-flex items-center gap-1.5 border border-line">
                  <X className="h-3.5 w-3.5" /> {tr("Rifiuta")}
                </GhostButton>
                <PrimaryButton onClick={() => decideAll(s, "approved")} className="inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5" /> {tr("Approva scheda")}
                </PrimaryButton>
              </span>
            </div>
            {isOpen && (
              <table className="w-full border-t border-line text-[12.5px]">
                <tbody>
                  {s.rows.map((r) => {
                    const p = s.proposals[r.id];
                    const g = guide(r.suggested, s.rules.threshold);
                    return (
                      <tr key={r.id} className="border-b border-line last:border-0">
                        <td className="px-4 py-2 font-semibold">{r.name}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{eur(r.ral)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{p?.pct == null ? "—" : pctTxt(p.pct)}</td>
                        <td className="px-2 py-2 text-[11.5px] text-muted">{tr("guida {0}–{1}", [pctTxt(g.lo), pctTxt(g.hi)])}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{eur(amount(r.ral, p?.pct) + (p?.oneOff ?? 0))}</td>
                        <td className="max-w-[260px] px-2 py-2 text-[12px] text-muted">{p?.reason}</td>
                        <td className="whitespace-nowrap px-4 py-2 text-right">
                          <Pill s={p?.status ?? "draft"} />
                          <Tooltip label={tr("Approva proposta")}>
                            <button type="button" aria-label={tr("Approva proposta")} onClick={() => decideOne(s, r.id, "approved")} className="ml-1 inline-grid h-7 w-7 place-items-center rounded-md align-middle text-muted hover:bg-emerald-50 hover:text-emerald-700">
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </Tooltip>
                          <Tooltip label={tr("Rifiuta proposta")}>
                            <button type="button" aria-label={tr("Rifiuta proposta")} onClick={() => decideOne(s, r.id, "rejected")} className="inline-grid h-7 w-7 place-items-center rounded-md align-middle text-muted hover:bg-red-50 hover:text-red-600">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </Tooltip>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        );
      })}
      {rejecting && (
        <Modal
          title={tr("Rifiutare la scheda di {0}?", [name(rejecting.managerId)])}
          onClose={() => setRejecting(null)}
          footer={
            <>
              <GhostButton onClick={() => setRejecting(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton disabled={!note.trim()} onClick={() => { decideAll(rejecting, "rejected", note.trim()); setRejecting(null); }}>{tr("Rifiuta")}</PrimaryButton>
            </>
          }
        >
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Nota per il manager")}</span>
            <textarea rows={3} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </Modal>
      )}
    </div>
  );
}

function CloseTab({ c, sheets, users, close }: { c: Cycle; sheets: Sheet[]; users: { id: string; firstName: string; lastName: string }[]; close: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const approved = sheets.flatMap((s) => s.rows.filter((r) => s.proposals[r.id]?.status === "approved").map((r) => ({ r, p: s.proposals[r.id], managerId: s.managerId })));
  const pending = sheets.filter((s) => s.status === "submitted" || s.status === "draft" || s.status === "rejected").length;
  const name = (id: string) => {
    const u = users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}` : id;
  };
  const csv = () => {
    const cell = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [["Dipendente", "Email", "RAL", "% aumento", "Importo", "Nuova RAL", "Una tantum", "Manager", "Motivazione"].join(",")];
    for (const { r, p, managerId } of approved) {
      const a = amount(r.ral, p.pct);
      lines.push([r.name, r.email, r.ral, p.pct ?? 0, a, r.ral + a, p.oneOff ?? 0, name(managerId), p.reason].map(cell).join(","));
    }
    const url = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `salary-review-${c.name.toLowerCase().replace(/[^\w]+/g, "-")}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="space-y-4">
      <Card title={tr("Lettere e paghe")} help={tr("Firma digitale ed export paghe completo arriveranno dopo. Intanto puoi esportare le proposte approvate in CSV.")}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[13px]">{tr("{0} proposte approvate · {1} di aumenti", [approved.length, eur(approved.reduce((s, x) => s + amount(x.r.ral, x.p.pct), 0))])}</span>
          <GhostButton disabled={!approved.length} onClick={csv} className="ml-auto inline-flex items-center gap-1.5 border border-line">
            <Download className="h-3.5 w-3.5" /> {tr("Esporta CSV")}
          </GhostButton>
          {c.status === "open" && <PrimaryButton onClick={() => setConfirm(true)}>{tr("Chiudi ciclo")}</PrimaryButton>}
        </div>
        {c.status === "closed" && <p className="text-[12.5px] text-muted">{tr("Ciclo chiuso il {0}: tutto in sola lettura.", [(c.closedAt ?? "").split("-").reverse().join("/")])}</p>}
      </Card>
      {confirm && (
        <Modal
          title={tr("Chiudere {0}?", [c.name])}
          onClose={() => setConfirm(false)}
          footer={
            <>
              <GhostButton onClick={() => setConfirm(false)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton onClick={() => { close(); setConfirm(false); }}>{tr("Chiudi ciclo")}</PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">
            {pending ? tr("{0} schede non sono approvate: le loro proposte non entrano nello storico.", [pending]) + " " : ""}
            {tr("Il ciclo diventa di sola lettura e gli aumenti approvati diventano l'ultimo aumento di ogni persona.")}
          </p>
        </Modal>
      )}
    </div>
  );
}

function NewCycleModal({ analyses, onClose, onCreate }: { analyses: { id: string; name: string }[]; onClose: () => void; onCreate: (name: string, analysisId: string) => void }) {
  const [name, setName] = useState(tr("Salary review {0}", [new Date().getFullYear()]));
  const [analysisId, setAnalysisId] = useState(analyses[0]?.id ?? "");
  return (
    <Modal
      title={tr("Nuovo ciclo")}
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton disabled={!name.trim() || !analysisId} onClick={() => onCreate(name.trim(), analysisId)}>{tr("Crea ciclo")}</PrimaryButton>
        </>
      }
    >
      <div className="space-y-3">
        <Lbl label={tr("Nome ciclo")}>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </Lbl>
        <Lbl label={tr("Dati retributivi")}>
          {analyses.length ? (
            <select className={inputCls} value={analysisId} onChange={(e) => setAnalysisId(e.target.value)}>
              {analyses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-[12.5px] text-muted">{tr("Carica prima i dati in Compensation → Caricamento dati.")}</p>
          )}
        </Lbl>
        <p className="text-[12px] text-muted">{tr("Le persone dei dati vengono abbinate agli utenti Spark per nome e cognome: il responsabile di ciascuna definisce le schede.")}</p>
      </div>
    </Modal>
  );
}
