"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowUp, Loader2, Sparkles, X } from "lucide-react";
import { useCore, useOrg, useSparkConfig } from "../shell/SparkProvider";
import { useData } from "../data/DataProvider";
import { fullName } from "../people/data";
import { localeTag, tr } from "../i18n/i18n";
import { Tooltip } from "../ui/ui";
import { checkQuery, maskNames, runQuery, tableShape, unmask, unmaskQuery, type AskFilter, type AskQuery, type AskResult, type AskTable, type AskType, type AskValue } from "./model";
import { askSources, askTables } from "./sources";

interface Turn {
  id: number;
  question: string;
  /** As sent to the model (names masked), to continue the conversation. */
  masked: string;
  raw?: AskQuery;
  query?: AskQuery;
  table?: string;
  filters?: string[];
  result?: AskResult;
  /** What the model says when the data can't answer, or the error. */
  message?: string;
}

const ERRORS: Record<string, string> = {
  ai_config: "Servizio non configurato.",
  config: "Servizio non configurato.",
  rate: "Troppe domande in poco tempo: riprova tra qualche minuto.",
  forbidden: "Non hai il permesso di interrogare i dati.",
};
const HISTORY = 3;
const ROWS = 12;

const OP_TEXT: Record<AskFilter["op"], string> = {
  uguale: "=",
  diverso: "≠",
  contiene: "contiene",
  maggiore: ">",
  maggiore_uguale: "≥",
  minore: "<",
  minore_uguale: "≤",
  vuoto: "vuoto",
  non_vuoto: "compilato",
};
const filterText = (f: AskFilter, t: AskTable) =>
  [tr(t.columns.find((c) => c.key === f.campo)?.label ?? f.campo), tr(OP_TEXT[f.op]), f.op === "vuoto" || f.op === "non_vuoto" ? "" : f.valori.join(", ")].filter(Boolean).join(" ");

function show(v: AskValue, type: AskType): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? tr("Sì") : tr("No");
  if (typeof v === "number") {
    if (type === "importo") return v.toLocaleString(localeTag(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
    const n = v.toLocaleString(localeTag(), { maximumFractionDigits: 1 });
    return type === "percentuale" ? `${n}%` : n;
  }
  if (type === "data" && /^\d{4}-\d{2}-\d{2}/.test(v)) return new Date(`${v.slice(0, 10)}T00:00:00`).toLocaleDateString(localeTag());
  // a month of a date grouping
  if (/^\d{4}-\d{2}$/.test(v)) return new Date(`${v}-01T00:00:00`).toLocaleDateString(localeTag(), { month: "short", year: "numeric" });
  return v;
}

/** Ask my data: questions in natural language on the records the user may read (top of the dashboard). */
export function AskMyData() {
  const config = useSparkConfig();
  return config.askMyData ? <Ask /> : null;
}

function Ask() {
  const config = useSparkConfig();
  const org = useOrg();
  const { users, hydrated } = useCore();
  const { data } = useData();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const names = useRef<string[]>([]);
  const session = useRef(0);
  const sources = useMemo(() => askSources(config, org), [config, org]);
  const examples = sources.flatMap((s) => s.examples ?? []).filter((e) => data[e.collection]?.length);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy || !hydrated) return;
    setBusy(question);
    setText("");
    const started = session.current;
    const id = new Date().getTime();
    const done = (t: Omit<Turn, "id" | "question">) => {
      // cleared while waiting: the answer is dropped
      if (session.current === started) setTurns((prev) => [{ id, question, ...t }, ...prev]);
    };
    let masked = "";
    try {
      const tables = await askTables(sources, { data, users, today: new Date().toISOString().slice(0, 10) });
      const people = new Set(users.map(fullName));
      for (const t of tables) for (const c of t.columns) if (c.type === "persona") for (const r of t.rows) if (r[c.key]) people.add(String(r[c.key]));
      masked = maskNames(question, [...people], names.current);
      const history = turns
        .filter((t) => t.raw)
        .slice(0, HISTORY)
        .reverse()
        .map((t) => ({ question: t.masked, query: t.raw }));
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: masked, lang: localeTag().slice(0, 2), tables: tables.map(tableShape), history }),
      });
      const body = (await res.json().catch(() => ({}))) as { messaggio?: string | null; query?: AskQuery | null; error?: string };
      if (!res.ok) return done({ masked, message: tr(ERRORS[body.error ?? ""] ?? "Non sono riuscito a rispondere: riprova.") });
      if (!body.query) return done({ masked, message: body.messaggio ? unmask(body.messaggio, names.current) : tr("Non ho trovato dati per rispondere a questa domanda.") });
      const table = checkQuery(body.query, tables);
      if (!table) return done({ masked, message: tr("Non sono riuscito a rispondere: prova a riformulare la domanda.") });
      const query = unmaskQuery(body.query, names.current);
      done({ masked, raw: body.query, query, table: table.label, filters: query.filtri.map((f) => filterText(f, table)), result: runQuery(query, table) });
    } catch {
      done({ masked, message: tr("Non sono riuscito a rispondere: riprova.") });
    } finally {
      if (session.current === started) setBusy(null);
    }
  };
  const clear = () => {
    session.current++;
    names.current = [];
    setTurns([]);
    setBusy(null);
  };

  return (
    <section className="card p-4" aria-label="Ask my data">
      <div className="mb-3 flex h-7 items-center gap-2">
        <Sparkles className="h-4 w-4 text-brand" />
        <h2 className="text-[14px] font-bold">Ask my data</h2>
        {(turns.length > 0 || busy) && (
          <span className="ml-auto">
            <Tooltip label="Cancella la conversazione">
              <button type="button" onClick={clear} aria-label={tr("Cancella la conversazione")} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink">
                <X className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          </span>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
        className="flex items-center gap-2 rounded-xl border border-[#dfe3ea] bg-white py-1 pl-3.5 pr-1.5 transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-3 focus-within:ring-brand/15"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          placeholder={tr("Chiedi qualcosa sui tuoi dati…")}
          aria-label={tr("Chiedi qualcosa sui tuoi dati…")}
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[13.5px] outline-none placeholder:text-faint"
        />
        <Tooltip label="Invia">
          <button type="submit" disabled={!text.trim() || !!busy || !hydrated} aria-label={tr("Invia")} className="btn-gradient grid h-8 w-8 place-items-center rounded-lg text-white disabled:opacity-40">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
          </button>
        </Tooltip>
      </form>
      {!turns.length && !busy && examples.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {examples.map((e) => (
            <button key={e.text} type="button" onClick={() => void ask(tr(e.text))} className="rounded-full border border-line px-2.5 py-1 text-[12px] text-muted transition-colors hover:border-brand hover:text-brand">
              {tr(e.text)}
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite">
        {busy && (
          <div className="mt-3 border-t border-line pt-3">
            <p className="text-[12px] text-muted">{busy}</p>
            <div className="mt-2 h-8 w-1/2 animate-pulse rounded-lg bg-canvas" />
          </div>
        )}
        {turns.map((t) => (
          <div key={t.id} className="mt-3 border-t border-line pt-3">
            <p className="text-[12px] text-muted">{t.question}</p>
            {t.message && <p className="mt-1 text-[13px]">{t.message}</p>}
            {t.query && t.result && (
              <>
                <h3 className="mb-2 mt-0.5 text-[13.5px] font-semibold">{t.query.titolo}</h3>
                <Result result={t.result} />
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-muted">
                  <span className="rounded bg-canvas px-1.5 py-0.5">{tr(t.table)}</span>
                  {t.filters?.map((f, i) => (
                    <span key={i} className="rounded bg-canvas px-1.5 py-0.5">
                      {f}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

const rightAligned = (t: AskType) => t === "numero" || t === "importo" || t === "percentuale";

function Result({ result }: { result: AskResult }) {
  const [all, setAll] = useState(false);
  if (result.view === "numero") return <p className="text-[26px] font-extrabold leading-tight tabular-nums">{show(result.rows[0][0], result.columns[0].type)}</p>;
  if (!result.matched) return <p className="text-[13px] text-muted">{tr("Nessun risultato")}</p>;
  if (result.view === "linea") return <LineChart result={result} />;

  const rows = all ? result.rows : result.rows.slice(0, ROWS);
  const more = result.rows.length > rows.length && (
    <button type="button" onClick={() => setAll(true)} className="mt-2 text-[12px] font-semibold text-brand hover:underline">
      {tr("Mostra tutti ({0})", [result.rows.length])}
    </button>
  );
  if (result.view === "barre") {
    const max = Math.max(...result.rows.map((r) => Math.abs(Number(r[1] ?? 0))), 0) || 1;
    return (
      <>
        <ul className="space-y-1.5">
          {rows.map((r, i) => (
            <li key={i} className="grid grid-cols-[minmax(0,190px)_1fr_90px] items-center gap-3 text-[12.5px]">
              <span className="truncate font-medium">{show(r[0], result.columns[0].type)}</span>
              <span className="h-2.5 overflow-hidden rounded-full bg-[#eef1f5]">
                {/* a negative figure (e.g. a gap in favour of women) is amber */}
                <span className={`block h-full rounded-full ${Number(r[1]) < 0 ? "bg-amber-400" : "bg-brand"}`} style={{ width: `${(Math.abs(Number(r[1] ?? 0)) / max) * 100}%` }} />
              </span>
              <span className="text-right font-semibold tabular-nums">{show(r[1], result.columns[1].type)}</span>
            </li>
          ))}
        </ul>
        {more}
      </>
    );
  }
  return (
    <>
      <div className="thin-scroll max-h-[380px] overflow-auto rounded-lg border border-line">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
              {result.columns.map((c, i) => (
                <th key={i} className={`px-3 py-1.5 font-bold ${rightAligned(c.type) ? "text-right" : ""}`}>
                  {tr(c.label)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-line last:border-0">
                {r.map((v, j) => (
                  <td key={j} className={`px-3 py-1.5 ${rightAligned(result.columns[j].type) ? "text-right tabular-nums" : ""}`}>
                    {show(v, result.columns[j].type)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more}
    </>
  );
}

function LineChart({ result }: { result: AskResult }) {
  const points = result.rows.filter((r) => r[0] !== null && typeof r[1] === "number").map((r) => ({ label: show(r[0], result.columns[0].type), v: r[1] as number }));
  if (!points.length) return <p className="text-[13px] text-muted">{tr("Nessun risultato")}</p>;
  const W = 640;
  const H = 130;
  const min = Math.min(0, ...points.map((p) => p.v));
  const max = Math.max(...points.map((p) => p.v), min + 1);
  const x = (i: number) => (points.length === 1 ? W / 2 : 24 + (i / (points.length - 1)) * (W - 48));
  const y = (v: number) => 24 + (1 - (v - min) / (max - min)) * (H - 48);
  const every = Math.ceil(points.length / 8);
  const value = (v: number) => show(v, result.columns[1].type);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[720px]" role="img" aria-label={points.map((p) => `${p.label}: ${value(p.v)}`).join(", ")}>
      <polyline points={points.map((p, i) => `${x(i)},${y(p.v)}`).join(" ")} fill="none" stroke="var(--color-brand, #1673e6)" strokeWidth="2" strokeLinejoin="round" />
      {points.map((p, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(p.v)} r="3.5" className="fill-brand">
            <title>{`${p.label}: ${value(p.v)}`}</title>
          </circle>
          {i % every === 0 && (
            <>
              <text x={x(i)} y={y(p.v) - 9} textAnchor="middle" className="fill-ink text-[11px] font-semibold">
                {value(p.v)}
              </text>
              <text x={x(i)} y={H - 4} textAnchor="middle" className="fill-muted text-[10.5px]">
                {p.label}
              </text>
            </>
          )}
        </g>
      ))}
    </svg>
  );
}
