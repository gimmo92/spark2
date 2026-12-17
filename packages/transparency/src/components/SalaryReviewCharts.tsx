"use client";

import { useMemo, useState } from "react";
import { tr } from "@spark/core";
import { budgetFlows, raiseByTier, spent, type Cycle, type FlowMode, type FlowNode, type Sheet } from "../lib/salaryReview";
import { eur, kEur, num } from "./format";

/** Colours of the Sankey's right column and of the performance rows. */
export const TIER_COLOR = ["#1f9d6b", "#6cc59a", "#f2b84b", "#e0663f", "#a7b0bf"];
const KIND_COLOR: Record<FlowNode["kind"], string> = {
  pool: "#1673e6",
  manager: "#5b8fd9",
  unallocated: "#cfd6e2",
  tier: "#a7b0bf",
  oneoff: "#8b6bd6",
  residual: "#d5dbe5",
};
const nodeColor = (n: FlowNode) => (n.kind === "tier" ? TIER_COLOR[Number(n.id.slice(2))] : KIND_COLOR[n.kind]);
const nodeLabel = (n: FlowNode) => (n.count ? tr("Altri manager ({0})", [n.count]) : n.kind === "manager" ? n.label : tr(n.label));

const W = 960;
const NODE_W = 12;
const GAP = 10;
const X = [8, 390, 760];

/** Sankey of the pool: pool → managers → raises by performance, one-off, residual. Proposals or the matrix's guide. */
export function BudgetSankey({ c, sheets, name }: { c: Cycle; sheets: Sheet[]; name: (id: string) => string }) {
  const [mode, setMode] = useState<FlowMode>("proposals");
  const [hover, setHover] = useState<string | null>(null);
  const flows = useMemo(() => budgetFlows(c, sheets, name, mode), [c, sheets, name, mode]);

  const layout = useMemo(() => {
    const value = (id: string) => {
      const inn = flows.links.filter((l) => l.target === id).reduce((s, l) => s + l.value, 0);
      const out = flows.links.filter((l) => l.source === id).reduce((s, l) => s + l.value, 0);
      return Math.max(inn, out);
    };
    const cols = [0, 1, 2].map((col) => flows.nodes.filter((n) => n.col === col));
    const height = Math.max(260, Math.max(...cols.map((x) => x.length)) * 38);
    const k = Math.min(...cols.filter((x) => x.length).map((x) => (height - (x.length - 1) * GAP) / Math.max(1, x.reduce((s, n) => s + value(n.id), 0))));
    const pos = new Map<string, { x: number; y: number; h: number; v: number }>();
    for (const col of cols) {
      const total = col.reduce((s, n) => s + value(n.id) * k, 0) + (col.length - 1) * GAP;
      let y = (height - total) / 2;
      for (const n of col) {
        const h = Math.max(2, value(n.id) * k);
        pos.set(n.id, { x: X[n.col], y, h, v: value(n.id) });
        y += h + GAP;
      }
    }
    // links ordered by the other end's position, so bands don't cross inside a node
    const outY = new Map<string, number>();
    const inY = new Map<string, number>();
    const order = (id: string) => pos.get(id)?.y ?? 0;
    const links = [...flows.links]
      .sort((a, b) => order(a.source) - order(b.source) || order(a.target) - order(b.target))
      .map((l) => {
        const s = pos.get(l.source)!;
        const t = pos.get(l.target)!;
        const w = l.value * k;
        const sy = s.y + (outY.get(l.source) ?? 0);
        outY.set(l.source, (outY.get(l.source) ?? 0) + w);
        return { l, s, t, w, sy };
      })
      .sort((a, b) => order(a.l.target) - order(b.l.target) || order(a.l.source) - order(b.l.source))
      .map((x) => {
        const ty = x.t.y + (inY.get(x.l.target) ?? 0);
        inY.set(x.l.target, (inY.get(x.l.target) ?? 0) + x.w);
        const x0 = x.s.x + NODE_W;
        const x1 = x.t.x;
        const m = (x0 + x1) / 2;
        const d = `M${x0},${x.sy} C${m},${x.sy} ${m},${ty} ${x1},${ty} L${x1},${ty + x.w} C${m},${ty + x.w} ${m},${x.sy + x.w} ${x0},${x.sy + x.w} Z`;
        return { ...x, d, key: `${x.l.source}>${x.l.target}` };
      });
    return { pos, links, height };
  }, [flows]);

  const byId = new Map(flows.nodes.map((n) => [n.id, n]));
  const hovered = layout.links.find((x) => x.key === hover);
  const touches = (key: string) => !hover || key === hover || (hover.startsWith("n:") && key.split(">").includes(hover.slice(2)));

  return (
    <section className="card space-y-3 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[14px] font-bold">{tr("Dove va il budget")}</h2>
        <div className="ml-auto inline-flex rounded-lg border border-line p-0.5 text-[12px] font-semibold">
          {(
            [
              ["proposals", "Proposte dei manager"],
              ["guide", "Linea guida della matrice"],
            ] as [FlowMode, string][]
          ).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setMode(k)} className={`rounded-md px-2.5 py-1 ${mode === k ? "bg-brand text-white" : "text-muted hover:text-ink"}`}>
              {tr(label)}
            </button>
          ))}
        </div>
      </div>
      {!flows.links.length ? (
        <p className="py-10 text-center text-[12.5px] text-muted">{tr("Nessun budget assegnato ai manager")}</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${layout.height}`} className="w-full" role="img" aria-label={tr("Dove va il budget")} onMouseLeave={() => setHover(null)}>
            {layout.links.map((x) => {
              return (
                <path
                  key={x.key}
                  d={x.d}
                  fill={nodeColor(byId.get(x.l.target)!)}
                  fillOpacity={touches(x.key) ? (hover ? 0.55 : 0.32) : 0.08}
                  onMouseEnter={() => setHover(x.key)}
                  className="cursor-default transition-[fill-opacity] duration-150"
                />
              );
            })}
            {flows.nodes.map((n) => {
              const p = layout.pos.get(n.id)!;
              return (
                <g key={n.id} onMouseEnter={() => setHover(`n:${n.id}`)}>
                  <rect x={p.x} y={p.y} width={NODE_W} height={p.h} rx={2} fill={nodeColor(n)} />
                  <text
                    x={p.x + NODE_W + 6}
                    y={p.y + p.h / 2}
                    dominantBaseline="middle"
                    className="fill-ink text-[12px] font-semibold"
                    stroke="white"
                    strokeWidth={4}
                    paintOrder="stroke"
                  >
                    {nodeLabel(n)}
                    <tspan className="fill-muted font-normal" dx={6}>
                      {kEur(p.v)}
                    </tspan>
                  </text>
                </g>
              );
            })}
          </svg>
          <p className="h-4 text-[12px] text-muted">
            {hovered
              ? `${nodeLabel(byId.get(hovered.l.source)!)} → ${nodeLabel(byId.get(hovered.l.target)!)}: ${eur(hovered.l.value)}`
              : hover?.startsWith("n:") && byId.get(hover.slice(2))
                ? `${nodeLabel(byId.get(hover.slice(2))!)}: ${eur(layout.pos.get(hover.slice(2))!.v)}`
                : ""}
          </p>
        </>
      )}
    </section>
  );
}

/** Pay for performance: mean proposed raise vs the matrix's suggestion, per performance row. */
export function PayForPerformance({ sheets }: { sheets: Sheet[] }) {
  const tiers = raiseByTier(sheets).filter((t) => t.people);
  const max = Math.max(1, ...tiers.flatMap((t) => [t.proposed ?? 0, t.suggested ?? 0]));
  return (
    <section className="card space-y-3 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[14px] font-bold">{tr("Aumento medio per performance")}</h2>
        <span className="ml-auto flex items-center gap-3 text-[11.5px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm bg-brand" /> {tr("Proposto")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm border border-dashed border-[#8a94a6]" /> {tr("Suggerito")}
          </span>
        </span>
      </div>
      <div className="space-y-2.5">
        {tiers.map((t) => (
          <div key={t.tier} className="grid grid-cols-[120px_1fr_96px] items-center gap-3 text-[12.5px]">
            <div>
              <p className="flex items-center gap-1.5 font-semibold">
                <span className="h-2 w-2 rounded-full" style={{ background: TIER_COLOR[t.tier] }} />
                {tr(t.label)}
              </p>
              <p className="text-[11px] text-muted">{tr("{0} persone · {1} proposte", [t.people, t.withProposal])}</p>
            </div>
            <div className="space-y-1">
              <div className="h-3 rounded-sm bg-[#f1f3f7]">
                <div className="h-3 rounded-sm bg-brand transition-[width] duration-300" style={{ width: `${((t.proposed ?? 0) / max) * 100}%` }} />
              </div>
              <div className="h-2 rounded-sm">
                <div className="h-2 rounded-sm border border-dashed border-[#8a94a6]" style={{ width: `${((t.suggested ?? 0) / max) * 100}%` }} />
              </div>
            </div>
            <p className="text-right tabular-nums">
              <span className="font-bold">{t.proposed == null ? "—" : `${num(t.proposed, 1)}%`}</span>
              <span className="ml-1.5 text-[11.5px] text-muted">{t.suggested == null ? "" : `${num(t.suggested, 1)}%`}</span>
            </p>
          </div>
        ))}
        {!tiers.length && <p className="py-6 text-center text-[12.5px] text-muted">{tr("Nessuna persona nelle schede")}</p>}
      </div>
    </section>
  );
}

const SHEET_STATUS: { key: Sheet["status"]; label: string; color: string }[] = [
  { key: "approved", label: "Approvata", color: "#1f9d6b" },
  { key: "submitted", label: "Inviata", color: "#f2b84b" },
  { key: "rejected", label: "Rifiutata", color: "#e0663f" },
  { key: "draft", label: "Bozza", color: "#cfd6e2" },
];

/** Budget vs proposed per manager (click = their sheet), with the sheets' progress on top. */
export function ManagerBudgets({ sheets, name, onOpen }: { sheets: Sheet[]; name: (id: string) => string; onOpen: (sheetId: string) => void }) {
  const rows = sheets.map((s) => ({ s, used: spent(s.rows, s.proposals) })).sort((a, b) => b.s.budget - a.s.budget);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.s.budget, r.used)));
  const counts = SHEET_STATUS.map((x) => ({ ...x, n: sheets.filter((s) => s.status === x.key).length }));
  return (
    <section className="card space-y-3 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[14px] font-bold">{tr("Budget per manager")}</h2>
        <span className="ml-auto flex flex-wrap items-center gap-3 text-[11.5px] text-muted">
          {counts.map((x) => (
            <span key={x.key} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: x.color }} /> {tr(x.label)} {x.n}
            </span>
          ))}
        </span>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-[#f1f3f7]">
        {counts.map((x) => x.n > 0 && <div key={x.key} style={{ width: `${(x.n / Math.max(1, sheets.length)) * 100}%`, background: x.color }} />)}
      </div>
      <div className="divide-y divide-line">
        {rows.map(({ s, used }) => {
          const over = used > s.budget;
          const st = SHEET_STATUS.find((x) => x.key === s.status)!;
          return (
            <button key={s.id} type="button" onClick={() => onOpen(s.id)} className="grid w-full grid-cols-[170px_1fr_150px] items-center gap-3 py-2 text-left text-[12.5px] hover:bg-[#fafbfc]">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: st.color }} />
                <span className="truncate font-semibold">{name(s.managerId)}</span>
              </span>
              <span className="relative h-3 rounded-sm bg-[#f1f3f7]">
                <span className="absolute inset-y-0 left-0 rounded-sm bg-[#d9e6f8]" style={{ width: `${(s.budget / max) * 100}%` }} />
                <span className={`absolute inset-y-0 left-0 rounded-sm ${over ? "bg-red-500" : "bg-brand"}`} style={{ width: `${(Math.min(used, max) / max) * 100}%` }} />
                <span className="absolute -inset-y-0.5 w-0.5 bg-ink/60" style={{ left: `${(s.budget / max) * 100}%` }} />
              </span>
              <span className="text-right tabular-nums">
                <span className={`font-bold ${over ? "text-red-600" : ""}`}>{kEur(used)}</span>
                <span className="text-muted"> / {kEur(s.budget)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
