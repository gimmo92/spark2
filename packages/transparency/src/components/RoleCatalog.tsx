"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Lock, Search, Unlock } from "lucide-react";
import { Tooltip, tr, useData } from "@spark/core";
import type { BenchmarkSearch } from "../lib/benchmark";
import { JOB_FAMILIES, STD_TRACKS } from "../lib/leveling";
import { CATALOG_ROLES, demoCompanies } from "../lib/roleCatalog";
import { eur } from "./format";

const selectCls = "rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-brand";
const key = (s: string) => s.trim().toLowerCase();
const PAGE = 100;

type Sort = "family" | "az" | "livello";
type Status = "" | "sbloccati" | "bloccati";
const STATUS: [Status, string][] = [
  ["", "Tutti"],
  ["bloccati", "Da sbloccare"],
  ["sbloccati", "Sbloccati"],
];
const SORTS: [Sort, string][] = [
  ["family", "Ordina per family"],
  ["az", "Ordina A–Z"],
  ["livello", "Ordina per livello"],
];
const LEVEL_ORDER: string[] = STD_TRACKS.flatMap((t) => [...t.levels]);

/**
 * Catalogo ruoli (Benchmarks, free plan; owner 2026-12-16): 1118 roles of the Italian market, one per
 * row, with family and the standard level estimated from the title. Filters: text, family, track
 * (Support / Professional / Manager / Executive), level, status; sort. A locked role shows a blurred
 * range and "Sblocca" (the role search with the title filled in: 1 credit); a role already searched
 * shows its range and opens its page. No figures exist for a locked role: the placeholder is not data.
 */
export function RoleCatalog({
  searched,
  href,
  onUnlock,
  creditsLeft,
}: {
  searched: BenchmarkSearch[];
  href: (s: BenchmarkSearch) => string;
  onUnlock?: (role: string) => void;
  /** Credits left (undefined = unlimited or unknown). */
  creditsLeft?: number;
}) {
  // illustrative company counts: Spark staff only (sales demos), never customers (owner 2026-12-16)
  const staff = !!useData().viewer?.staff;
  const [q, setQ] = useState("");
  const [family, setFamily] = useState("");
  const [track, setTrack] = useState("");
  const [level, setLevel] = useState("");
  const [status, setStatus] = useState<Status>("");
  const [sort, setSort] = useState<Sort>("family");
  const [shown, setShown] = useState(PAGE);
  const unlocked = useMemo(() => new Map(searched.map((s) => [key(s.role), s])), [searched]);
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setShown(PAGE);
  };

  const needle = key(q);
  const rows = useMemo(() => {
    const list = CATALOG_ROLES.filter(
      (r) =>
        (!family || r.family === family) &&
        (!track || r.level.startsWith(track)) &&
        (!level || r.level === level) &&
        (!needle || key(r.role).includes(needle)) &&
        (!status || (status === "sbloccati") === unlocked.has(key(r.role))),
    );
    if (sort === "az") return [...list].sort((a, b) => a.role.localeCompare(b.role, "it"));
    if (sort === "livello") return [...list].sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level) || a.role.localeCompare(b.role, "it"));
    return list;
  }, [family, track, level, needle, status, sort, unlocked]);
  const unlockedCount = CATALOG_ROLES.filter((r) => unlocked.has(key(r.role))).length;
  const levels: readonly string[] = track ? STD_TRACKS.find((t) => t.id === track)!.levels : LEVEL_ORDER;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            value={q}
            onChange={(e) => reset(setQ)(e.target.value)}
            placeholder={tr("Cerca ruolo")}
            aria-label={tr("Cerca ruolo")}
            className="w-52 rounded-lg border border-[#dfe3ea] bg-white py-1.5 pl-8 pr-2 text-[12.5px] outline-none focus:border-brand"
          />
        </label>
        <select aria-label={tr("Family")} value={family} onChange={(e) => reset(setFamily)(e.target.value)} className={selectCls}>
          <option value="">{tr("Tutte le family")}</option>
          {JOB_FAMILIES.map((f) => (
            <option key={f} value={f}>
              {tr(f)}
            </option>
          ))}
        </select>
        <select
          aria-label={tr("Fascia")}
          value={track}
          onChange={(e) => {
            reset(setTrack)(e.target.value);
            setLevel("");
          }}
          className={selectCls}
        >
          <option value="">{tr("Tutte le fasce")}</option>
          {STD_TRACKS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <select aria-label={tr("Livello standard")} value={level} onChange={(e) => reset(setLevel)(e.target.value)} className={selectCls}>
          <option value="">{tr("Tutti i livelli")}</option>
          {levels.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
        <select aria-label={tr("Stato")} value={status} onChange={(e) => reset(setStatus)(e.target.value as Status)} className={selectCls}>
          {STATUS.map(([id, label]) => (
            <option key={id} value={id}>
              {tr(label)}
            </option>
          ))}
        </select>
        <select aria-label={tr("Ordina")} value={sort} onChange={(e) => reset(setSort)(e.target.value as Sort)} className={selectCls}>
          {SORTS.map(([id, label]) => (
            <option key={id} value={id}>
              {tr(label)}
            </option>
          ))}
        </select>
        <span className="ml-auto text-[12px] text-muted tabular-nums">
          {tr("{0} di {1} ruoli · {2} sbloccati", [rows.length.toLocaleString("it-IT"), CATALOG_ROLES.length.toLocaleString("it-IT"), unlockedCount])}
        </span>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
              <th className="px-3 py-2.5 pl-4">{tr("Ruolo")}</th>
              <th className="px-3 py-2.5">{tr("Family")}</th>
              <th className="px-3 py-2.5">
                <Tooltip label={tr("Livello standard stimato dal titolo del ruolo")}>
                  <span>{tr("Livello")}</span>
                </Tooltip>
              </th>
              {staff && (
                <th className="px-3 py-2.5 text-right">
                  <Tooltip label={tr("Numero illustrativo per le demo, visibile solo allo staff Spark: non è un dato e i clienti non lo vedono.")}>
                    <span>{tr("Aziende (demo)")}</span>
                  </Tooltip>
                </th>
              )}
              <th className="px-3 py-2.5 text-right">{tr("Mercato (Q1 · mediana · Q3)")}</th>
              <th className="w-[110px] px-3 py-2.5 pr-4" />
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((r) => {
              const s = unlocked.get(key(r.role));
              return (
                <tr key={r.role} className="border-b border-line text-[12.5px] last:border-0 hover:bg-[#f8fafd]">
                  <td className="px-3 py-1.5 pl-4">
                    {s ? (
                      <Link href={href(s)} className="font-semibold hover:text-brand">
                        {r.role}
                      </Link>
                    ) : (
                      <span className="font-semibold">{r.role}</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-muted">{tr(r.family)}</td>
                  <td className="px-3 py-1.5 text-muted tabular-nums">{r.level}</td>
                  {staff && <td className="px-3 py-1.5 text-right text-amber-800 tabular-nums">{demoCompanies(r.role, r.level)}</td>}
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {s ? (
                      <span>
                        {eur(s.stats.q1)} · <span className="font-semibold">{eur(s.stats.median)}</span> · {eur(s.stats.q3)}
                      </span>
                    ) : (
                      <span aria-hidden className="select-none text-muted blur-[4px]">
                        00.000 € · 00.000 € · 00.000 €
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1 pr-4 text-right">
                    {s ? (
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-emerald-700">
                        <Unlock className="h-3 w-3" /> {tr("Sbloccato")}
                      </span>
                    ) : (
                      onUnlock && (
                        <Tooltip label={creditsLeft === 0 ? tr("Crediti esauriti: guadagnane inserendo i dati di un ruolo") : tr("Sblocca con 1 credito")}>
                          <button
                            type="button"
                            onClick={() => onUnlock(r.role)}
                            aria-label={tr("Sblocca {0}", [r.role])}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-bold text-brand hover:bg-brand-soft"
                          >
                            <Lock className="h-3 w-3" /> {tr("Sblocca")}
                          </button>
                        </Tooltip>
                      )
                    )}
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={staff ? 6 : 5} className="px-4 py-8 text-center text-[12.5px] text-muted">
                  {tr("Nessun ruolo con questi filtri.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length > shown && (
        <div className="text-center">
          <button type="button" onClick={() => setShown((n) => n + PAGE)} className="rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-brand hover:bg-brand-soft">
            {tr("Mostra altri {0}", [Math.min(PAGE, rows.length - shown)])}
          </button>
        </div>
      )}
    </div>
  );
}
