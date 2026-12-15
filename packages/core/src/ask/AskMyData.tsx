"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Bookmark, FileSpreadsheet, Loader2, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useCore, useOrg, useSparkConfig } from "../shell/SparkProvider";
import { useCollection, useData } from "../data/DataProvider";
import { fullName, type User } from "../people/data";
import type { Doc } from "../config";
import { localeTag, tr } from "../i18n/i18n";
import { DashboardTabs } from "../shell/PageTabs";
import { Field, GhostButton, Modal, PrimaryButton, Tooltip, inputCls } from "../ui/ui";
import { checkQuery, maskNames, runQuery, tableShape, unmask, unmaskQuery, type AskFilter, type AskQuery, type AskResult, type AskSource, type AskTable, type AskType, type AskValue, type AskView } from "./model";
import { askSources, askTables } from "./sources";
import { downloadExcel, type ExcelCell, type ExcelKind, type ExcelSheet } from "../export/excel";

interface Turn {
  /** Also the id of the view, when saved. */
  id: string;
  question: string;
  /** As sent to the model (names masked), to continue the conversation. */
  masked: string;
  raw?: AskQuery;
  query?: AskQuery;
  table?: AskTable;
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
/** Rows of a saved view before "Mostra tutti". */
const VIEW_ROWS = 6;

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

const KIND: Partial<Record<AskType, ExcelKind>> = { numero: "decimal", importo: "money", percentuale: "percent", data: "date" };

/** Value of a result cell in Excel: numbers and dates as such, months and yes / no as shown. */
function excelCell(v: AskValue, type: AskType): ExcelCell {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "boolean") return v ? tr("Sì") : tr("No");
  if (typeof v === "string" && /^\d{4}-\d{2}$/.test(v)) return show(v, type);
  return v;
}

/** Excel of an answer: every row of the result (columns as shown), then the question and the filters used. */
function answerSheets(title: string, question: string, query: AskQuery, table: AskTable, result: AskResult): ExcelSheet[] {
  const kindOf = (t: AskType, v: AskValue[]) => (v.some((x) => typeof x === "string" && /^\d{4}-\d{2}$/.test(x)) ? "text" : (KIND[t] ?? "text"));
  const kinds = result.columns.map((c, i) => kindOf(c.type, result.rows.map((r) => r[i])));
  return [
    {
      name: tr("Risultato"),
      columns: result.columns.map((c, i) => ({ header: tr(c.label), kind: kinds[i], width: kinds[i] === "text" ? 28 : undefined })),
      rows: result.rows.map((r) => r.map((v, i) => excelCell(v, result.columns[i].type))),
    },
    {
      name: tr("Domanda"),
      columns: [{ header: tr("Voce"), width: 22 }, { header: tr("Valore"), width: 60 }],
      rows: [
        [tr("Domanda"), question],
        [tr("Titolo"), title],
        [tr("Dati"), tr(table.label)],
        ...query.filtri.map((f) => [tr("Filtro"), filterText(f, table)]),
        [tr("Record trovati"), result.matched],
      ],
    },
  ];
}

/** Icon "Esporta Excel" of an answer or a saved view. */
function ExportAnswer({ title, question, query, table, result }: { title: string; question: string; query: AskQuery; table: AskTable; result: AskResult }) {
  const [busy, setBusy] = useState(false);
  return (
    <Tooltip label="Esporta Excel">
      <button
        type="button"
        disabled={busy}
        aria-label={tr("Esporta Excel")}
        onClick={async () => {
          setBusy(true);
          try {
            await downloadExcel(title || tr("Chiedimi qualcosa"), answerSheets(title, question, query, table, result));
          } finally {
            setBusy(false);
          }
        }}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
      </button>
    </Tooltip>
  );
}

type Answer = Omit<Turn, "id" | "question">;

/**
 * One question: the model gets the tables' shape and the question with people's names masked (`names`
 * collects them, so follow-ups use the same [P1]…) and returns a query run here on the records.
 */
async function askOnce(
  question: string,
  ctx: { sources: AskSource[]; data: Record<string, Doc[]>; users: User[] },
  names: string[],
  history: { question: string; query?: AskQuery }[] = [],
): Promise<Answer> {
  let masked = "";
  try {
    const tables = await askTables(ctx.sources, { data: ctx.data, users: ctx.users, today: new Date().toISOString().slice(0, 10) });
    const people = new Set(ctx.users.map(fullName));
    for (const t of tables) for (const c of t.columns) if (c.type === "persona") for (const r of t.rows) if (r[c.key]) people.add(String(r[c.key]));
    masked = maskNames(question, [...people], names);
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: masked, lang: localeTag().slice(0, 2), tables: tables.map(tableShape), history }),
    });
    const body = (await res.json().catch(() => ({}))) as { messaggio?: string | null; query?: AskQuery | null; error?: string };
    if (!res.ok) return { masked, message: tr(ERRORS[body.error ?? ""] ?? "Non sono riuscito a rispondere: riprova.") };
    if (!body.query) return { masked, message: body.messaggio ? unmask(body.messaggio, names) : tr("Non ho trovato dati per rispondere a questa domanda.") };
    const table = checkQuery(body.query, tables);
    if (!table) return { masked, message: tr("Non sono riuscito a rispondere: prova a riformulare la domanda.") };
    const query = unmaskQuery(body.query, names);
    return { masked, raw: body.query, query, table, result: runQuery(query, table) };
  } catch {
    return { masked, message: tr("Non sono riuscito a rispondere: riprova.") };
  }
}

/**
 * Views added with AI to a dashboard page (`board`, e.g. "assetto"): "Aggiungi vista" asks a question,
 * the answer is kept on the page as a card (collection `askViews` with `board`, personal like the saved views).
 */
export function AskBoard({ board }: { board: string }) {
  const config = useSparkConfig();
  const org = useOrg();
  const { users, hydrated } = useCore();
  const { data, viewer } = useData();
  const [views, setViews] = useCollection<AskView>("askViews");
  const owner = viewer?.userId ?? viewer?.email ?? "local";
  const mine = useMemo(() => views.filter((v) => v.owner === owner && v.board === board).sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [views, owner, board]);
  const sources = useMemo(() => askSources(config, org), [config, org]);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<(Answer & { question: string }) | null>(null);
  const names = useRef<string[]>([]);
  const close = () => {
    setOpen(false);
    setText("");
    setAnswer(null);
    names.current = [];
  };
  const ask = async () => {
    const question = text.trim();
    if (!question || busy || !hydrated) return;
    setBusy(true);
    try {
      setAnswer({ question, ...(await askOnce(question, { sources, data, users }, names.current)) });
    } finally {
      setBusy(false);
    }
  };
  const add = () => {
    if (!answer?.query) return;
    setViews((prev) => [
      ...prev,
      { id: `av-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, owner, board, name: answer.query!.titolo, question: answer.question, query: answer.query!, createdAt: new Date().toISOString() },
    ]);
    close();
  };
  return (
    <>
      {mine.length > 0 && <SavedViews views={mine} sources={sources} setViews={setViews} title="Viste aggiunte" />}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand/50 py-3 text-[12.5px] font-bold text-brand transition-colors hover:bg-brand-soft"
      >
        <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi vista")}
      </button>
      {open && (
        <Modal
          title="Aggiungi vista"
          onClose={close}
          width="max-w-2xl"
          footer={
            <>
              <GhostButton onClick={close}>{tr("Annulla")}</GhostButton>
              <PrimaryButton onClick={add} disabled={!answer?.query}>
                {tr("Aggiungi alla pagina")}
              </PrimaryButton>
            </>
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask();
            }}
            className="flex items-center gap-2"
          >
            <input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              placeholder={tr("Cosa vuoi vedere? es. persone per società e team")}
              aria-label={tr("Cosa vuoi vedere?")}
              className={inputCls}
            />
            <PrimaryButton type="submit" disabled={!text.trim() || busy || !hydrated}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : tr("Crea")}
            </PrimaryButton>
          </form>
          {busy && <div className="mt-3 h-10 w-1/2 animate-pulse rounded-lg bg-canvas" />}
          {!busy && answer && (
            <div className="mt-3 rounded-xl border border-line p-3">
              {answer.message && <p className="text-[13px]">{answer.message}</p>}
              {answer.query && answer.result && (
                <>
                  <h3 className="mb-2 text-[13.5px] font-semibold">{answer.query.titolo}</h3>
                  <Result result={answer.result} max={VIEW_ROWS} />
                  <Chips query={answer.query} table={answer.table!} />
                </>
              )}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

/** Ask my data (tab of the dashboard): questions in natural language on the records the user may read, and the views saved. */
export function AskMyDataPage() {
  const config = useSparkConfig();
  const org = useOrg();
  const { users, hydrated } = useCore();
  const { data, viewer } = useData();
  const [views, setViews] = useCollection<AskView>("askViews");
  const owner = viewer?.userId ?? viewer?.email ?? "local";
  // views added to other dashboard pages (`board`) stay there
  const mine = useMemo(() => views.filter((v) => v.owner === owner && !v.board).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [views, owner]);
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
    const id = `av-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const done = (t: Omit<Turn, "id" | "question">) => {
      // cleared while waiting: the answer is dropped
      if (session.current === started) setTurns((prev) => [{ id, question, ...t }, ...prev]);
    };
    try {
      const history = turns
        .filter((t) => t.raw)
        .slice(0, HISTORY)
        .reverse()
        .map((t) => ({ question: t.masked, query: t.raw }));
      done(await askOnce(question, { sources, data, users }, names.current, history));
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

  const active = turns.length > 0 || !!busy;
  const saved = (id: string) => mine.some((v) => v.id === id);
  const toggle = (t: Turn) =>
    setViews((prev) =>
      prev.some((v) => v.id === t.id)
        ? prev.filter((v) => v.id !== t.id)
        : [...prev, { id: t.id, owner, name: t.query!.titolo, question: t.question, query: t.query!, createdAt: new Date().toISOString() }],
    );

  return (
    <div className="space-y-4">
      <DashboardTabs />
      <section className={`mx-auto w-full max-w-[760px] ${active ? "pt-2" : mine.length ? "py-12" : "flex min-h-[55vh] flex-col justify-center"}`} aria-label={tr("Chiedimi qualcosa")}>
        {!active && (
          <h2 className="mb-5 flex items-center justify-center gap-2 text-[22px] font-bold">
            <Sparkles className="h-5 w-5 text-brand" />
            {tr("Chiedimi qualcosa")}
          </h2>
        )}
        <div className="flex items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(text);
            }}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-[#dfe3ea] bg-white py-2 pl-4 pr-2 shadow-sm transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-3 focus-within:ring-brand/15"
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              placeholder={tr("Chiedi qualcosa sui tuoi dati…")}
              aria-label={tr("Chiedi qualcosa sui tuoi dati…")}
              className="min-w-0 flex-1 bg-transparent py-1.5 text-[14px] outline-none placeholder:text-faint"
            />
            <Tooltip label="Invia">
              <button type="submit" disabled={!text.trim() || !!busy || !hydrated} aria-label={tr("Invia")} className="btn-gradient grid h-9 w-9 place-items-center rounded-xl text-white disabled:opacity-40">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
              </button>
            </Tooltip>
          </form>
          {active && (
            <IconButton label="Cancella la conversazione" onClick={clear}>
              <X className="h-4 w-4" />
            </IconButton>
          )}
        </div>
        {!active && examples.length > 0 && (
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {examples.map((e) => (
              <button key={e.text} type="button" onClick={() => void ask(tr(e.text))} className="rounded-full border border-line bg-white px-2.5 py-1 text-[12px] text-muted transition-colors hover:border-brand hover:text-brand">
                {tr(e.text)}
              </button>
            ))}
          </div>
        )}
        <div aria-live="polite">
          {busy && (
            <div className="card mt-3 p-4">
              <p className="text-[12px] text-muted">{busy}</p>
              <div className="mt-2 h-8 w-1/2 animate-pulse rounded-lg bg-canvas" />
            </div>
          )}
          {turns.map((t) => (
            <div key={t.id} className="card mt-3 p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] text-muted">{t.question}</p>
                  {t.message && <p className="mt-1 text-[13px]">{t.message}</p>}
                  {t.query && t.result && <h3 className="mt-0.5 text-[13.5px] font-semibold">{t.query.titolo}</h3>}
                </div>
                {t.query && t.result && <ExportAnswer title={t.query.titolo} question={t.question} query={t.query} table={t.table!} result={t.result} />}
                {t.query && t.result && (
                  <Tooltip label={saved(t.id) ? "Togli dalle viste salvate" : "Salva tra le viste"}>
                    <button
                      type="button"
                      onClick={() => toggle(t)}
                      className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold transition-colors ${
                        saved(t.id) ? "border-brand/30 bg-brand-soft text-brand" : "border-line text-ink hover:border-brand hover:text-brand"
                      }`}
                    >
                      <Bookmark className={`h-3.5 w-3.5 ${saved(t.id) ? "fill-brand" : ""}`} />
                      {saved(t.id) ? tr("Vista salvata") : tr("Salva vista")}
                    </button>
                  </Tooltip>
                )}
              </div>
              {t.query && t.result && (
                <div className="mt-2">
                  <Result result={t.result} />
                  <Chips query={t.query} table={t.table!} />
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
      {mine.length > 0 && <SavedViews views={mine} sources={sources} setViews={setViews} />}
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip label={label}>
      <button type="button" onClick={onClick} aria-label={tr(label)} className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink">
        {children}
      </button>
    </Tooltip>
  );
}

/** Table and filters a result comes from. */
function Chips({ query, table }: { query: AskQuery; table: AskTable }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-muted">
      <span className="rounded bg-canvas px-1.5 py-0.5">{tr(table.label)}</span>
      {query.filtri.map((f, i) => (
        <span key={i} className="rounded bg-canvas px-1.5 py-0.5">
          {filterText(f, table)}
        </span>
      ))}
    </div>
  );
}

/** The user's saved views, computed on the current records (no AI call). */
function SavedViews({
  views,
  sources,
  setViews,
  title = "Viste salvate",
}: {
  views: AskView[];
  sources: AskSource[];
  setViews: (fn: (prev: AskView[]) => AskView[]) => void;
  title?: string;
}) {
  const { users, hydrated } = useCore();
  const { data } = useData();
  const [tables, setTables] = useState<AskTable[] | null>(null);
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    if (!hydrated) return;
    let live = true;
    void askTables(sources, { data, users, today: new Date().toISOString().slice(0, 10) }).then((t) => live && setTables(t));
    return () => {
      live = false;
    };
  }, [sources, data, users, hydrated]);

  const saveName = () => {
    const name = rename?.name.trim();
    if (!rename || !name) return;
    setViews((prev) => prev.map((v) => (v.id === rename.id ? { ...v, name } : v)));
    setRename(null);
  };

  return (
    <section>
      <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">{tr(title)}</h2>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {views.map((v) => {
          const table = tables && checkQuery(v.query, tables);
          const result = table ? runQuery(v.query, table) : null;
          return (
            <article key={v.id} className="card min-w-0 p-4">
              <div className="mb-2 flex items-start gap-1">
                <div className="min-w-0 flex-1">
                  <h3 className="text-[13.5px] font-semibold">{v.name}</h3>
                  <p className="truncate text-[12px] text-muted">{v.question}</p>
                </div>
                {table && result && <ExportAnswer title={v.name} question={v.question} query={v.query} table={table} result={result} />}
                <IconButton label="Rinomina vista" onClick={() => setRename({ id: v.id, name: v.name })}>
                  <Pencil className="h-3.5 w-3.5" />
                </IconButton>
                <IconButton label="Elimina vista" onClick={() => setViews((prev) => prev.filter((x) => x.id !== v.id))}>
                  <Trash2 className="h-3.5 w-3.5" />
                </IconButton>
              </div>
              {!tables ? (
                <div className="h-8 w-1/2 animate-pulse rounded-lg bg-canvas" />
              ) : table && result ? (
                <>
                  <Result result={result} max={VIEW_ROWS} />
                  <Chips query={v.query} table={table} />
                </>
              ) : (
                <p className="text-[13px] text-muted">{tr("Vista non più disponibile.")}</p>
              )}
            </article>
          );
        })}
      </div>
      {rename && (
        <Modal
          title="Rinomina vista"
          onClose={() => setRename(null)}
          footer={
            <>
              <GhostButton onClick={() => setRename(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton onClick={saveName} disabled={!rename.name.trim()}>
                {tr("Salva")}
              </PrimaryButton>
            </>
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveName();
            }}
          >
            <Field label="Nome">
              <input autoFocus value={rename.name} maxLength={120} onChange={(e) => setRename({ ...rename, name: e.target.value })} className={inputCls} />
            </Field>
          </form>
        </Modal>
      )}
    </section>
  );
}

const rightAligned = (t: AskType) => t === "numero" || t === "importo" || t === "percentuale";

function Result({ result, max: cap = ROWS }: { result: AskResult; max?: number }) {
  const [all, setAll] = useState(false);
  if (result.view === "numero") return <p className="text-[26px] font-extrabold leading-tight tabular-nums">{show(result.rows[0][0], result.columns[0].type)}</p>;
  if (!result.matched) return <p className="text-[13px] text-muted">{tr("Nessun risultato")}</p>;
  if (result.view === "linea") return <LineChart result={result} />;

  const rows = all ? result.rows : result.rows.slice(0, cap);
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
