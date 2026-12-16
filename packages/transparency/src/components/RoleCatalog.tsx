"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Lock, Search, Unlock } from "lucide-react";
import { Badge, Tooltip, tr } from "@spark/core";
import type { BenchmarkSearch } from "../lib/benchmark";
import { JOB_FAMILIES } from "../lib/leveling";
import { CATALOG_ROLES } from "../lib/roleCatalog";
import { eur } from "./format";

const selectCls = "rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-brand";
const key = (s: string) => s.trim().toLowerCase();

/**
 * Catalogo ruoli (Benchmarks, free plan; owner 2026-12-16): 1118 roles of the Italian market by job
 * family. A locked role shows a blurred range and "Sblocca" (opens the role search with the title
 * filled in: 1 credit, like "Usa crediti gratis"); a role already searched shows its range and opens
 * its page. No figures exist for a locked role: the placeholder is not data.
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
  const [q, setQ] = useState("");
  const [family, setFamily] = useState("");
  const [onlyUnlocked, setOnlyUnlocked] = useState(false);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const unlocked = useMemo(() => new Map(searched.map((s) => [key(s.role), s])), [searched]);

  const needle = key(q);
  const rows = CATALOG_ROLES.filter((r) => (!family || r.family === family) && (!needle || key(r.role).includes(needle)) && (!onlyUnlocked || unlocked.has(key(r.role))));
  const groups = JOB_FAMILIES.map((f) => ({ family: f, roles: rows.filter((r) => r.family === f) })).filter((g) => g.roles.length);
  const unlockedCount = CATALOG_ROLES.filter((r) => unlocked.has(key(r.role))).length;
  // while searching, every family is open
  const isOpen = (f: string) => !!needle || !closed.has(f);
  const toggle = (f: string) =>
    setClosed((c) => {
      const n = new Set(c);
      if (n.has(f)) n.delete(f);
      else n.add(f);
      return n;
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr("Cerca ruolo")}
            aria-label={tr("Cerca ruolo")}
            className="w-56 rounded-lg border border-[#dfe3ea] bg-white py-1.5 pl-8 pr-2 text-[12.5px] outline-none focus:border-brand"
          />
        </label>
        <select aria-label={tr("Family")} value={family} onChange={(e) => setFamily(e.target.value)} className={selectCls}>
          <option value="">{tr("Tutte le family")}</option>
          {JOB_FAMILIES.map((f) => (
            <option key={f} value={f}>
              {tr(f)}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-[12.5px] font-semibold text-muted">
          <input type="checkbox" checked={onlyUnlocked} onChange={(e) => setOnlyUnlocked(e.target.checked)} />
          {tr("Solo sbloccati")}
        </label>
        <span className="ml-auto text-[12px] text-muted tabular-nums">
          {tr("{0} ruoli · {1} sbloccati", [CATALOG_ROLES.length.toLocaleString("it-IT"), unlockedCount])}
        </span>
      </div>

      {groups.map((g) => {
        const open = isOpen(g.family);
        const done = g.roles.filter((r) => unlocked.has(key(r.role))).length;
        return (
          <div key={g.family} className="card overflow-hidden">
            <button type="button" onClick={() => toggle(g.family)} className="flex w-full items-center gap-2 px-4 py-2.5 text-left hover:bg-[#f8fafd]">
              {open ? <ChevronDown className="h-4 w-4 text-muted" /> : <ChevronRight className="h-4 w-4 text-muted" />}
              <span className="text-[13px] font-semibold">{tr(g.family)}</span>
              <span className="text-[12px] text-muted tabular-nums">{tr("{0} ruoli", [g.roles.length])}</span>
              {done > 0 && <Badge tone="green">{tr("{0} sbloccati", [done])}</Badge>}
            </button>
            {open && (
              <div className="grid border-t border-line sm:grid-cols-2">
                {g.roles.map((r) => {
                  const s = unlocked.get(key(r.role));
                  return (
                    <div key={r.role} className="flex items-center gap-2 border-b border-line px-4 py-1.5 text-[12.5px] sm:odd:border-r">
                      {s ? (
                        <Link href={href(s)} className="min-w-0 flex-1 truncate font-semibold hover:text-brand">
                          {r.role}
                        </Link>
                      ) : (
                        <span className="min-w-0 flex-1 truncate">{r.role}</span>
                      )}
                      {s ? (
                        <Tooltip label={tr("Q1 · mediana · Q3")}>
                          <span className="tabular-nums text-muted">
                            {eur(s.stats.q1)} · <span className="font-semibold text-ink">{eur(s.stats.median)}</span> · {eur(s.stats.q3)}
                          </span>
                        </Tooltip>
                      ) : (
                        <>
                          <span aria-hidden className="select-none tabular-nums text-muted blur-[4px]">
                            00.000 € · 00.000 € · 00.000 €
                          </span>
                          {onUnlock && (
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
                          )}
                        </>
                      )}
                      {s && <Unlock aria-hidden className="h-3 w-3 shrink-0 text-emerald-600" />}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {!groups.length && <div className="card px-4 py-8 text-center text-[12.5px] text-muted">{tr("Nessun ruolo con questi filtri.")}</div>}
    </div>
  );
}
