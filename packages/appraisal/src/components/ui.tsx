"use client";

import Link from "next/link";
import { tr } from "@spark/core";
import type { AppraisalStatus, Direction, FormStatus } from "../lib/appraisal";
import { directionLabel } from "../lib/appraisal";

/** Small label + control block (label and hint already translated). */
export function Block({ label, hint, children, className = "" }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{label}</p>
      {children}
      {hint && <p className="mt-1 text-[11.5px] text-muted">{hint}</p>}
    </div>
  );
}

const DIR_TONE: Record<Direction, string> = {
  top_down: "bg-[#e8f1fd] text-[#1673e6]",
  bottom_up: "bg-[#fdeee8] text-[#c2541f]",
  peer: "bg-[#eaf6f0] text-[#167a52]",
  self: "bg-[#f1ecfb] text-[#6a3fc1]",
};

export function DirectionPill({ direction, children }: { direction: Direction; children?: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[2px] text-[11px] font-semibold ${DIR_TONE[direction]}`}>
      {tr(directionLabel(direction))}
      {children}
    </span>
  );
}

const STATUS: Record<AppraisalStatus | FormStatus, { label: string; cls: string }> = {
  bozza: { label: "Bozza", cls: "bg-[#eef1f5] text-[#5b6476]" },
  attiva: { label: "In corso", cls: "bg-[#e8f1fd] text-[#1673e6]" },
  chiusa: { label: "Chiusa", cls: "bg-emerald-50 text-emerald-700" },
  da_iniziare: { label: "Da iniziare", cls: "bg-[#eef1f5] text-[#5b6476]" },
  in_corso: { label: "In corso", cls: "bg-amber-50 text-amber-700" },
  completata: { label: "Completata", cls: "bg-emerald-50 text-emerald-700" },
};

export function StatusPill({ status }: { status: AppraisalStatus | FormStatus }) {
  const s = STATUS[status];
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-[2px] text-[11px] font-semibold ${s.cls}`}>{tr(s.label)}</span>;
}

export function ProgressBar({ pct }: { pct: number }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eef1f5]">
      <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-brand"}`} style={{ width: `${Math.max(pct, pct ? 3 : 0)}%` }} />
    </div>
  );
}

/** Tabs of the Valutazioni pages that work on one appraisal. */
export function AppraisalTabs({ id, current }: { id: string; current: "avanzamento" | "report" | "calibrazione" | "skill-matrix" }) {
  const tabs = [
    { key: "avanzamento", label: "Avanzamento", href: `/valutazioni/avanzamento?id=${id}` },
    { key: "report", label: "Report individuale", href: `/valutazioni/report?id=${id}` },
    { key: "calibrazione", label: "Calibrazione", href: `/valutazioni/calibrazione?id=${id}` },
    { key: "skill-matrix", label: "Skill matrix", href: `/valutazioni/skill-matrix?id=${id}` },
  ];
  return (
    <div className="flex flex-wrap gap-1 border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={`-mb-px border-b-2 px-3 py-2 text-[12.5px] font-semibold ${t.key === current ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"}`}
        >
          {tr(t.label)}
        </Link>
      ))}
    </div>
  );
}

/** Index 0-100 as text. */
export const idx = (v?: number) => (v == null ? "—" : String(Math.round(v)));
/** Mean score 1…max as text. */
export const sc = (v?: number) => (v == null ? "—" : v.toLocaleString("it-IT", { maximumFractionDigits: 1, minimumFractionDigits: 1 }));
