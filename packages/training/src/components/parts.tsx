"use client";

import { Tooltip, localeTag, tr } from "@spark/core";
import type { ComplianceStatus } from "../lib/training";

export const fmtDate = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(localeTag(), { day: "2-digit", month: "2-digit", year: "numeric" }) : "—");
export const eur = (n: number) => `${Math.round(n).toLocaleString(localeTag())} €`;
export const num = (n: number) => Math.round(n).toLocaleString(localeTag());

export function Tile({ label, value, sub, tone }: { label: string; value: string | number; sub?: string; tone?: "red" | "amber" | "green" }) {
  const color = tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-600" : tone === "green" ? "text-emerald-600" : "";
  return (
    <div className="card px-3 py-2">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(label)}</p>
      <p className={`text-[18px] font-semibold tabular-nums ${color}`}>{value}</p>
      {sub && <p className="text-[11.5px] text-muted">{sub}</p>}
    </div>
  );
}

export function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip label={tr(label)}>
      <button
        type="button"
        aria-label={tr(label)}
        onClick={onClick}
        disabled={disabled}
        className={`grid h-8 w-8 place-items-center rounded-md text-muted disabled:opacity-30 ${danger ? "hover:bg-red-50 hover:text-red-600" : "hover:bg-brand-soft hover:text-brand"}`}
      >
        {children}
      </button>
    </Tooltip>
  );
}

const STATUS_CLS: Record<string, string> = {
  valido: "bg-emerald-50 text-emerald-700",
  "in scadenza": "bg-amber-50 text-amber-700",
  scaduto: "bg-red-50 text-red-600",
  mancante: "bg-[#eef1f5] text-[#5b6476]",
  pianificata: "bg-brand-soft text-brand",
  completata: "bg-emerald-50 text-emerald-700",
  annullata: "bg-[#eef1f5] text-[#5b6476]",
  "da pianificare": "bg-amber-50 text-amber-700",
  pianificato: "bg-brand-soft text-brand",
  svolto: "bg-emerald-50 text-emerald-700",
  bozza: "bg-[#eef1f5] text-[#5b6476]",
  approvato: "bg-emerald-50 text-emerald-700",
};

const STATUS_LABEL: Record<string, string> = {
  valido: "Valido",
  "in scadenza": "In scadenza",
  scaduto: "Scaduto",
  mancante: "Mancante",
  pianificata: "Pianificata",
  completata: "Completata",
  annullata: "Annullata",
  "da pianificare": "Da pianificare",
  pianificato: "Pianificato",
  svolto: "Svolto",
  bozza: "Bozza",
  approvato: "Approvato",
};

export function Pill({ status, children }: { status: ComplianceStatus | string; children?: React.ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-[2px] text-[11.5px] font-semibold ${STATUS_CLS[status] ?? STATUS_CLS.mancante}`}>{children ?? tr(STATUS_LABEL[status] ?? status)}</span>;
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex rounded-lg bg-white p-1 shadow-[0_1px_2px_rgb(16_24_40/0.06)]" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold ${value === o.value ? "bg-brand text-white" : "text-muted hover:text-ink"}`}
        >
          {tr(o.label)}
        </button>
      ))}
    </div>
  );
}

export const th = "px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-muted";
export const td = "px-3 py-2.5";
