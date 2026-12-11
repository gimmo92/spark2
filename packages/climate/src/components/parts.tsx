"use client";

import { Tooltip, localeTag, tr } from "@spark/core";

export const fmtDate = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(localeTag(), { day: "2-digit", month: "2-digit", year: "numeric" }) : "—");
export const pct = (n: number) => `${Math.round(n)}%`;

export function Tile({ label, value, tone }: { label: string; value: string | number; tone?: "red" | "amber" | "green" }) {
  const color = tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-600" : tone === "green" ? "text-emerald-600" : "";
  return (
    <div className="card px-3 py-2">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(label)}</p>
      <p className={`text-[18px] font-semibold tabular-nums ${color}`}>{value}</p>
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

export const th = "px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-muted";
export const td = "px-3 py-2.5";
