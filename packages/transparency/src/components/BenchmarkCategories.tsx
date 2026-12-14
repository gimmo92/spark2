"use client";

import { Badge, Tooltip, tr } from "@spark/core";
import { SalaryMath } from "../lib/analysis/SalaryMath";
import type { BenchmarkScope } from "../lib/benchmark";
import { INPS_QUALIFICHE, inpsAverage, inpsQualifica } from "../lib/inps";
import { INPS_YEAR } from "../lib/inpsData";
import type { Employee } from "../lib/models/Employee";
import { eur, gap } from "./format";

/** Categories with fewer people are not compared (too few to say anything). */
const MIN_PEOPLE = 3;

/** Per INPS qualifica: full-time people, company mean total pay, INPS average, deviation; small categories apart. */
export function categoryRows(people: Employee[], scope: BenchmarkScope) {
  const groups = new Map<string, number[]>();
  let partTime = 0;
  let unknown = 0;
  for (const p of people) {
    const q = inpsQualifica(p.qualification ?? undefined) ?? inpsQualifica(p.category ?? undefined);
    if (!q) {
      unknown++;
      continue;
    }
    if ((p.partTimePct ?? 100) < 100) {
      partTime++;
      continue;
    }
    if (p.totalSalary > 0) groups.set(q, [...(groups.get(q) ?? []), p.totalSalary]);
  }
  const rows = INPS_QUALIFICHE.map((q) => {
    const pays = groups.get(q) ?? [];
    const ref = inpsAverage(q, scope);
    const avg = pays.length ? SalaryMath.mean(pays) : null;
    return { q, n: pays.length, avg, ref, diff: avg && ref ? ((avg - ref.value) / ref.value) * 100 : null };
  }).filter((r) => r.n > 0);
  return { shown: rows.filter((r) => r.n >= MIN_PEOPLE), hidden: rows.filter((r) => r.n < MIN_PEOPLE), partTime, unknown };
}

/**
 * Tab "Categorie" of Benchmarks: the company's average total annual pay per INPS qualifica (operai,
 * impiegati, quadri, dirigenti, apprendisti), full-time people only, against the INPS average of the
 * same qualifica in the company's area (official data, no AI, no credits). A category comparison,
 * not a role comparison.
 */
export function BenchmarkCategories({ people, scope }: { people: Employee[]; scope: BenchmarkScope }) {
  const { shown, hidden, partTime, unknown } = categoryRows(people, scope);
  const where = shown.find((r) => r.ref)?.ref?.where;

  if (!shown.length)
    return (
      <div className="card px-5 py-10 text-center text-[12.5px] text-muted">
        {unknown === people.length ? tr("Nei dati caricati manca la qualifica (operaio, impiegato, quadro, dirigente).") : tr("Nessuna categoria con almeno {0} persone a tempo pieno.", [MIN_PEOPLE])}
      </div>
    );

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5 text-[11.5px] text-muted">
        <Tooltip label={tr("Retribuzione media annua dei dipendenti privati a tempo pieno tutto l'anno (Osservatorio INPS, {0}); comprende variabile e mensilità aggiuntive.", [INPS_YEAR])}>
          <span className="inline-flex items-center gap-1.5">
            <Badge tone="navy">INPS</Badge>
            {tr("Media per qualifica · {0} · {1}", [tr(where ?? "Italia"), INPS_YEAR])}
          </span>
        </Tooltip>
        <span className="ml-auto">{tr("Confronto per categoria: retribuzione totale annua, solo tempo pieno")}</span>
      </div>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
            <th className="px-4 py-2.5">{tr("Qualifica")}</th>
            <th className="px-3 py-2.5 text-right">{tr("Persone")}</th>
            <th className="px-3 py-2.5 text-right">{tr("Media azienda")}</th>
            <th className="px-3 py-2.5 text-right">{tr("Media INPS")}</th>
            <th className="px-4 py-2.5 text-right">{tr("Scostamento")}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.q} className="border-b border-line last:border-0">
              <td className="px-4 py-2.5 font-semibold">{tr(r.q)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{r.n}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{eur(r.avg)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-muted">{eur(r.ref?.value)}</td>
              <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${r.diff == null ? "text-muted" : r.diff < -5 ? "text-red-600" : r.diff > 5 ? "text-emerald-700" : ""}`}>{gap(r.diff)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(hidden.length > 0 || partTime > 0 || unknown > 0) && (
        <div className="border-t border-line px-4 py-2 text-[11.5px] text-muted">
          {[
            hidden.length > 0 && tr("Non mostrate (meno di {0} persone): {1}", [MIN_PEOPLE, hidden.map((r) => `${tr(r.q)} (${r.n})`).join(", ")]),
            partTime > 0 && tr("{0} persone part-time escluse", [partTime]),
            unknown > 0 && tr("{0} persone senza qualifica", [unknown]),
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
      )}
    </div>
  );
}
