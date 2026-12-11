"use client";

import { Tooltip, localeTag, tr } from "@spark/core";
import { HEALTH_LABEL, type Health, type KeyResult } from "../lib/okr";

export const fmtDate = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(localeTag(), { day: "2-digit", month: "2-digit", year: "numeric" }) : "—");
export const pct = (n: number) => `${Math.round(n)}%`;
export const cycleLabel = (c: string) => (c.includes("-Q") ? tr("{0}° trimestre {1}", [c.split("-Q")[1]!, c.slice(0, 4)]) : tr("Anno {0}", [c]));

export function krValue(k: Pick<KeyResult, "kind">, n: number) {
  if (k.kind === "si_no") return n ? tr("Sì") : tr("No");
  const v = n.toLocaleString(localeTag(), { maximumFractionDigits: 2 });
  return k.kind === "percentuale" ? `${v}%` : k.kind === "importo" ? `${v} €` : v;
}

const PILL: Record<Health, string> = { completato: "bg-emerald-50 text-emerald-700", in_linea: "bg-brand-soft text-brand", a_rischio: "bg-amber-50 text-amber-700", in_ritardo: "bg-red-50 text-red-600" };
const BAR: Record<Health, string> = { completato: "bg-emerald-500", in_linea: "bg-brand", a_rischio: "bg-amber-500", in_ritardo: "bg-red-500" };

export function HealthPill({ health }: { health: Health }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-[2px] text-[11.5px] font-semibold ${PILL[health]}`}>{tr(HEALTH_LABEL[health])}</span>;
}

/** Progress bar; `expected` = where it should be today (a tick). */
export function Progress({ value, health = "in_linea", expected, className = "" }: { value: number; health?: Health; expected?: number; className?: string }) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <span className="relative h-1.5 min-w-0 flex-1 rounded-full bg-[#e8ecf2]">
        <span className={`absolute inset-y-0 left-0 rounded-full ${BAR[health]}`} style={{ width: `${Math.min(100, value)}%` }} />
        {expected != null && expected > 0 && expected < 100 && <span className="absolute -inset-y-1 w-[2px] rounded bg-ink/50" style={{ left: `${expected}%` }} />}
      </span>
      <span className="w-10 shrink-0 text-right text-[12.5px] font-semibold tabular-nums">{pct(value)}</span>
    </span>
  );
}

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
