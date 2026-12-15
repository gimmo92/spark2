"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { EyeOff } from "lucide-react";
import { ExportButton, Tooltip, inputCls, localeTag, tr, type ExcelSheet } from "@spark/core";
import { MIN_GROUP, SCALE, type GroupResult, type QuestionResult, type Results, type Score } from "../lib/climate";
import { useClimate, useResults } from "../store";
import { Tile, fmtDate, pct, td, th } from "./parts";

const dec = (n: number) => n.toLocaleString(localeTag(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;
const h2 = "mb-2 text-[11px] font-bold uppercase tracking-wide text-muted";
/** Background of a heatmap cell, by share of favourable answers. */
const heat = (f: number) => (f >= 70 ? "bg-emerald-100 text-emerald-900" : f >= 55 ? "bg-emerald-50 text-emerald-800" : f >= 40 ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700");

/** Risposte: the results of the closed surveys. */
export function ClimateResults() {
  const { state, failed } = useClimate();
  const asked = useSearchParams().get("id");
  const router = useRouter();
  const closed = state?.closed;
  const id = closed?.find((s) => s.id === asked)?.id ?? closed?.[0]?.id;
  const { results, failed: noResults } = useResults(id);
  if (failed || (state && !closed)) return <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Analisi di clima non disponibile")}</div>;
  if (!closed) return <div className="card h-40 animate-pulse" />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{tr("Risultati del clima")}</h1>
        {closed.length > 0 && (
          <select className={`${inputCls} ml-auto !w-auto`} aria-label={tr("Analisi")} value={id} onChange={(e) => router.replace(`/clima/risposte?id=${encodeURIComponent(e.target.value)}`)}>
            {closed.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        )}
        {results && !noResults && <ExportButton name={`${tr("Clima")} ${results.survey.title}`} sheets={() => climateSheets(results)} className={closed.length ? "" : "ml-auto"} />}
      </div>
      {!closed.length ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("I risultati si vedono quando un'analisi è chiusa")}</div>
      ) : noResults ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Risultati non disponibili")}</div>
      ) : !results ? (
        <div className="card h-40 animate-pulse" />
      ) : (
        <Report key={id} r={results} />
      )}
    </div>
  );
}

function Report({ r }: { r: Results }) {
  const [by, setBy] = useState<"teams" | "companies" | "roles">("teams");
  const part = r.invited ? Math.min(100, (r.answers / r.invited) * 100) : 0;
  const kpis = (
    <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
      <Tile label="Partecipazione" value={`${pct(part)} · ${r.answers}/${r.invited}`} />
      {r.overall && <Tile label="Risposte favorevoli" value={pct(r.overall.favorable)} />}
      {r.overall && <Tile label="Media (1-5)" value={dec(r.overall.mean)} />}
      {r.enps != null && <Tile label="eNPS" value={signed(r.enps)} tone={r.enps < 0 ? "red" : r.enps >= 20 ? "green" : undefined} />}
    </div>
  );
  if (r.hidden)
    return (
      <>
        {kpis}
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-[13px] text-muted">
          <EyeOff className="h-4 w-4" /> {tr("Meno di {0} risposte: per proteggere l'anonimato i risultati non si mostrano", [MIN_GROUP])}
        </div>
      </>
    );
  const dims = [...r.dimensions].sort((a, b) => b.score.favorable - a.score.favorable);
  // results computed before roles existed have none
  const groups = by === "teams" ? r.teams : by === "companies" ? r.companies : (r.roles ?? []);
  const hidden = by === "teams" ? r.hiddenTeams : by === "companies" ? r.hiddenCompanies : (r.hiddenRoles ?? 0);
  const texts = r.questions.filter((q) => q.kind === "testo");
  const closedQs = r.questions.filter((q) => q.kind !== "testo");
  return (
    <>
      {kpis}
      {dims.length > 0 && (
        <section className="card px-4 py-3">
          <h2 className={h2}>{tr("Risposte favorevoli per area")}</h2>
          <div className="space-y-2">
            {dims.map((d) => {
              const delta = d.before && Math.round(d.score.favorable - d.before.favorable);
              return (
                <div key={d.name} className="flex items-center gap-3 text-[13px]">
                  <span className="w-48 shrink-0 truncate">{d.name}</span>
                  <Bar value={d.score.favorable} />
                  <span className="w-10 shrink-0 text-right font-semibold tabular-nums">{pct(d.score.favorable)}</span>
                  <span className="w-12 shrink-0 text-right tabular-nums text-muted">{dec(d.score.mean)}</span>
                  {r.previous && (
                    <Tooltip label={tr("Punti rispetto a {0}", [r.previous])}>
                      <span className={`w-12 shrink-0 text-right text-[12.5px] font-semibold tabular-nums ${delta == null || !delta ? "text-muted" : delta > 0 ? "text-emerald-600" : "text-red-600"}`}>{delta == null ? "—" : signed(delta)}</span>
                    </Tooltip>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {dims.length > 0 && (
        <section className="card overflow-hidden">
          <div className="flex items-center gap-3 px-4 pt-3">
            <h2 className={`${h2} flex-1`}>{tr("Confronto tra gruppi")}</h2>
            <select className={`${inputCls} !w-auto`} aria-label={tr("Confronto tra gruppi")} value={by} onChange={(e) => setBy(e.target.value as typeof by)}>
              <option value="teams">{tr("Per team")}</option>
              <option value="companies">{tr("Per società")}</option>
              <option value="roles">{tr("Per ruolo")}</option>
            </select>
          </div>
          <Heatmap groups={groups} dims={dims.map((d) => d.name)} />
          {hidden > 0 && (
            <p className="flex items-center gap-1.5 border-t border-line px-4 py-2 text-[12px] text-muted">
              <EyeOff className="h-3.5 w-3.5" /> {tr("Gruppi nascosti per proteggere l'anonimato: {0}", [hidden])}
            </p>
          )}
        </section>
      )}

      {closedQs.length > 0 && (
        <section className="card px-4 py-3">
          <h2 className={h2}>{tr("Domande")}</h2>
          <ul className="divide-y divide-line">
            {closedQs.map((q) => (
              <QuestionRow key={q.id} q={q} />
            ))}
          </ul>
        </section>
      )}

      {texts.map((q) => (
        <section key={q.id} className="card px-4 py-3">
          <h2 className="mb-2 text-[13px] font-semibold">{q.text}</h2>
          {!q.texts ? (
            <p className="text-[13px] text-muted">{q.n ? tr("Meno di {0} risposte", [MIN_GROUP]) : tr("Nessuna risposta")}</p>
          ) : (
            <ul className="max-h-72 divide-y divide-line overflow-y-auto">
              {q.texts.map((t, i) => (
                <li key={i} className="whitespace-pre-line py-1.5 text-[13px]">
                  {t}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}

/**
 * Excel: what the results page shows of a closed survey and nothing more (results come from the server
 * already filtered: groups under MIN_GROUP hidden, never who answered). With too few answers only the
 * participation goes out.
 */
function climateSheets(r: Results): ExcelSheet[] {
  const part = r.invited ? Math.min(100, (r.answers / r.invited) * 100) : 0;
  const round = (n: number) => Math.round(n * 10) / 10;
  const summary: ExcelSheet = {
    name: tr("Riepilogo"),
    columns: [{ header: tr("Indicatore"), width: 30 }, { header: tr("Valore"), width: 36 }],
    rows: [
      [tr("Analisi"), r.survey.title],
      ...(r.survey.startDate ? [[tr("Dal"), fmtDate(r.survey.startDate)]] : []),
      [tr("Al"), fmtDate(r.survey.endDate)],
      [tr("Invitati"), r.invited],
      [tr("Risposte"), r.answers],
      [tr("Partecipazione (%)"), round(part)],
      ...(r.hidden ? [[tr("Risultati"), tr("Meno di {0} risposte: per proteggere l'anonimato i risultati non si mostrano", [MIN_GROUP])]] : []),
      ...(r.overall ? [[tr("Risposte favorevoli (%)"), round(r.overall.favorable)], [tr("Media (1-5)"), round(r.overall.mean)]] : []),
      ...(r.enps != null ? [["eNPS", r.enps]] : []),
      ...(r.previous && !r.hidden ? [[tr("Confronto con"), r.previous]] : []),
    ],
  };
  if (r.hidden) return [summary];

  const dims = [...r.dimensions].sort((a, b) => b.score.favorable - a.score.favorable);
  const sheets: ExcelSheet[] = [summary];
  if (dims.length) {
    sheets.push({
      name: tr("Aree"),
      columns: [
        { header: tr("Area"), width: 30 },
        { header: tr("Risposte favorevoli"), kind: "percent" },
        { header: tr("Media (1-5)"), kind: "decimal" },
        ...(r.previous ? [{ header: tr("Risposte favorevoli in {0}", [r.previous]), kind: "percent" as const, width: 24 }, { header: tr("Variazione (punti)"), kind: "number" as const }] : []),
      ],
      rows: dims.map((d) => [d.name, d.score.favorable, d.score.mean, ...(r.previous ? [d.before?.favorable ?? null, d.before ? Math.round(d.score.favorable - d.before.favorable) : null] : [])]),
    });
    const groups = (name: string, first: string, gs: GroupResult[], hidden: number): ExcelSheet => ({
      name,
      columns: [{ header: first, width: 24 }, { header: tr("Risposte"), kind: "number" }, { header: tr("Totale"), kind: "percent" }, ...dims.map((d) => ({ header: d.name, kind: "percent" as const, width: 16 }))],
      rows: [
        ...gs.map((g) => [groupName(g.name), g.n, g.overall?.favorable ?? null, ...dims.map((d) => g.byDimension[d.name]?.favorable ?? null)]),
        ...(hidden ? [[tr("Gruppi nascosti per proteggere l'anonimato: {0}", [hidden])]] : []),
      ],
    });
    sheets.push(
      groups(tr("Per team"), tr("Team"), r.teams, r.hiddenTeams),
      groups(tr("Per società"), tr("Società"), r.companies, r.hiddenCompanies),
      groups(tr("Per ruolo"), tr("Ruolo"), r.roles ?? [], r.hiddenRoles ?? 0),
    );
  }

  const closedQs = r.questions.filter((q) => q.kind !== "testo");
  if (closedQs.length) {
    const share = (q: QuestionResult, i: number) => {
      const total = q.counts?.reduce((s, c) => s + c.n, 0) ?? 0;
      return q.kind === "scala" && q.counts && total ? (q.counts[i].n / total) * 100 : null;
    };
    sheets.push({
      name: tr("Domande"),
      columns: [
        { header: tr("Domanda"), width: 50 },
        { header: tr("Area"), width: 22 },
        { header: tr("Risposte favorevoli"), kind: "percent" },
        { header: tr("Media (1-5)"), kind: "decimal" },
        { header: "eNPS", kind: "number" },
        ...SCALE.map((label) => ({ header: tr(label), kind: "percent" as const, width: 16 })),
        { header: tr("Nota"), width: 22 },
      ],
      rows: closedQs.map((q) => {
        const few = !q.counts && q.enps == null;
        return [q.text, q.dimension ?? "", q.score?.favorable ?? null, q.score?.mean ?? null, q.enps ?? null, ...SCALE.map((_, i) => share(q, i)), few ? tr("Meno di {0} risposte", [MIN_GROUP]) : ""];
      }),
    });
    const choices = closedQs.filter((q) => q.kind === "scelta" && q.counts);
    if (choices.length)
      sheets.push({
        name: tr("Domande a scelta"),
        columns: [{ header: tr("Domanda"), width: 50 }, { header: tr("Opzione"), width: 30 }, { header: tr("Quota delle risposte"), kind: "percent" }],
        rows: choices.flatMap((q) => {
          const total = q.counts!.reduce((s, c) => s + c.n, 0);
          return q.counts!.map((c) => [q.text, c.label, total ? (c.n / total) * 100 : 0]);
        }),
      });
  }

  const texts = r.questions.filter((q) => q.kind === "testo");
  if (texts.length)
    sheets.push({
      name: tr("Risposte aperte"),
      columns: [{ header: tr("Domanda"), width: 50 }, { header: tr("Risposta"), width: 80 }],
      rows: texts.flatMap((q) => (q.texts ? q.texts.map((t) => [q.text, t]) : [[q.text, q.n ? tr("Meno di {0} risposte", [MIN_GROUP]) : tr("Nessuna risposta")]])),
    });
  return sheets;
}

/** A group without a name: answers given before the role was kept. */
const groupName = (name: string) => name || tr("Non indicato");

function Bar({ value }: { value: number }) {
  return (
    <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[#e8ecf2]">
      <span className="block h-full rounded-full bg-brand" style={{ width: `${value}%` }} />
    </span>
  );
}

function Heatmap({ groups, dims }: { groups: GroupResult[]; dims: string[] }) {
  if (!groups.length) return <p className="px-4 pb-4 text-[13px] text-muted">{tr("Nessun gruppo con almeno {0} risposte", [MIN_GROUP])}</p>;
  const cell = (s: Score | null | undefined, key: string) => (
    <td key={key} className="p-0.5">
      {s ? <span className={`block rounded-md py-1.5 text-center text-[12.5px] font-semibold tabular-nums ${heat(s.favorable)}`}>{pct(s.favorable)}</span> : <span className="block text-center text-muted">—</span>}
    </td>
  );
  return (
    <div className="overflow-x-auto pb-2">
      <table className="w-full min-w-[820px] table-fixed text-[13px]">
        <thead>
          <tr>
            <th className={`${th} w-36 pl-4`} />
            <th className={`${th} w-20 text-right align-bottom`}>{tr("Risposte")}</th>
            <th className="px-1 py-2 text-center align-bottom text-[11px] font-bold text-muted">{tr("Totale")}</th>
            {dims.map((d) => (
              <th key={d} className="break-words px-1 py-2 text-center align-bottom text-[11px] font-bold text-muted">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.name}>
              <td className={`${td} truncate py-1 pl-4 font-semibold`}>{groupName(g.name)}</td>
              <td className={`${td} py-1 text-right tabular-nums text-muted`}>{g.n}</td>
              {cell(g.overall, "tot")}
              {dims.map((d) => cell(g.byDimension[d], d))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SCALE_COLORS = ["bg-red-400", "bg-orange-300", "bg-[#d5dae2]", "bg-emerald-300", "bg-emerald-500"];

function QuestionRow({ q }: { q: QuestionResult }) {
  const few = !q.counts && q.enps == null;
  const total = q.counts?.reduce((s, c) => s + c.n, 0) ?? 0;
  return (
    <li className="py-2">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[13px]">{q.text}</span>
          {q.dimension && <span className="text-[11.5px] text-muted">{q.dimension}</span>}
        </span>
        {few ? (
          <span className="text-[12px] text-muted">{tr("Meno di {0} risposte", [MIN_GROUP])}</span>
        ) : q.enps != null ? (
          <span className="text-[13px] font-semibold tabular-nums">eNPS {signed(q.enps)}</span>
        ) : q.score ? (
          <>
            <span className="flex h-2.5 w-56 shrink-0 gap-px overflow-hidden rounded-full">
              {q.counts!.map((c, i) => (
                <span key={c.label} className={SCALE_COLORS[i]} style={{ width: `${total ? (c.n / total) * 100 : 0}%` }} aria-label={`${tr(c.label)}: ${c.n}`} />
              ))}
            </span>
            <span className="w-10 shrink-0 text-right text-[13px] font-semibold tabular-nums">{pct(q.score.favorable)}</span>
            <span className="w-8 shrink-0 text-right text-[12.5px] tabular-nums text-muted">{dec(q.score.mean)}</span>
          </>
        ) : null}
      </div>
      {q.kind === "scelta" && q.counts && (
        <div className="mt-1.5 space-y-1">
          {q.counts.map((c) => (
            <div key={c.label} className="flex items-center gap-3 text-[12.5px]">
              <span className="w-48 shrink-0 truncate">{c.label}</span>
              <Bar value={total ? (c.n / total) * 100 : 0} />
              <span className="w-10 shrink-0 text-right tabular-nums">{pct(total ? (c.n / total) * 100 : 0)}</span>
            </div>
          ))}
        </div>
      )}
    </li>
  );
}
