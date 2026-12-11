"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, ChevronRight, ShieldCheck } from "lucide-react";
import { PrimaryButton, inputCls, tr, useSparkConfig } from "@spark/core";
import type { MySurvey } from "../lib/api";
import { SCALE, cleanValues, type Question, type Value } from "../lib/climate";
import { useClimate } from "../store";
import { fmtDate } from "./parts";

/** Da compilare: the surveys the user is invited to. */
export function ClimateFill() {
  const { state, failed, busy, send } = useClimate();
  const [open, setOpen] = useState<string | null>(null);
  if (failed) return <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Analisi di clima non disponibile")}</div>;
  if (!state) return <div className="card h-40 animate-pulse" />;
  const survey = state.mine.find((s) => s.id === open && !s.done);
  if (survey)
    return (
      <SurveyForm
        survey={survey}
        busy={busy}
        onSubmit={async (values) => {
          if (await send({ answer: { id: survey.id, values } }, "Grazie, la tua risposta è stata inviata")) setOpen(null);
        }}
      />
    );
  return (
    <div className="space-y-4">
      <h1 className="text-[18px] font-bold">{tr("Analisi di clima")}</h1>
      {!state.mine.length ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessuna analisi da compilare")}</div>
      ) : (
        <ul className="card divide-y divide-line">
          {state.mine.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold">{s.title}</span>
                <span className="text-[12px] text-muted">{tr("Scadenza {0}", [fmtDate(s.endDate)])}</span>
              </span>
              {s.done ? (
                <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-emerald-700">
                  <Check className="h-3.5 w-3.5" /> {tr("Risposta inviata")}
                </span>
              ) : (
                <PrimaryButton onClick={() => setOpen(s.id)}>{tr("Rispondi")}</PrimaryButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The questionnaire (also the preview of a draft: without `onSubmit`). */
export function SurveyForm({ survey, busy, onSubmit }: { survey: Pick<MySurvey, "title" | "intro" | "questions">; busy?: boolean; onSubmit?: (values: Record<string, Value>) => void }) {
  const [values, setValues] = useState<Record<string, Value>>({});
  const [tried, setTried] = useState(false);
  const missing = (q: Question) => tried && !cleanValues({ questions: [q] }, values);
  const set = (id: string, v: Value) => setValues((x) => ({ ...x, [id]: v }));
  const submit = () => {
    setTried(true);
    const clean = cleanValues(survey, values);
    if (clean) onSubmit?.(clean);
  };
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-[18px] font-bold">{survey.title}</h1>
      {survey.intro && <p className="whitespace-pre-line text-[13px]">{survey.intro}</p>}
      <p className="flex items-center gap-2 rounded-lg bg-brand-soft px-3 py-2 text-[12.5px] text-brand">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        {tr("Le risposte sono anonime: si vedono solo i risultati di gruppi con almeno 5 risposte. Nei testi liberi non scrivere nomi.")}
      </p>
      {survey.questions.map((q, i) => (
        <fieldset key={q.id} className={`card px-4 py-3 ${missing(q) ? "ring-1 ring-red-400" : ""}`}>
          <legend className="sr-only">{q.text}</legend>
          <p className="mb-2 text-[13.5px] font-semibold">
            {i + 1}. {q.text}
            {(q.optional || q.kind === "testo") && <span className="ml-1.5 text-[12px] font-normal text-muted">{tr("(facoltativa)")}</span>}
          </p>
          <Input q={q} value={values[q.id]} onChange={(v) => set(q.id, v)} />
        </fieldset>
      ))}
      {onSubmit && (
        <div className="flex items-center justify-end gap-3 pb-6">
          {tried && !cleanValues(survey, values) && <span className="text-[12.5px] font-semibold text-red-600">{tr("Rispondi alle domande evidenziate")}</span>}
          <PrimaryButton onClick={submit} disabled={busy}>
            {tr("Invia la risposta")}
          </PrimaryButton>
        </div>
      )}
    </div>
  );
}

function Input({ q, value, onChange }: { q: Question; value?: Value; onChange: (v: Value) => void }) {
  if (q.kind === "testo") return <textarea className={inputCls} rows={3} maxLength={2000} aria-label={q.text} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
  const pick = (v: Value, label: string, className: string) => (
    <button
      key={String(v)}
      type="button"
      role="radio"
      aria-checked={value === v}
      onClick={() => onChange(v)}
      className={`rounded-lg border text-[12.5px] transition-colors ${className} ${value === v ? "border-brand bg-brand font-semibold text-white" : "border-line hover:border-brand hover:text-brand"}`}
    >
      {label}
    </button>
  );
  if (q.kind === "scelta")
    return (
      <div role="radiogroup" aria-label={q.text} className="flex flex-wrap gap-2">
        {(q.options ?? []).map((o) => pick(o, o, "px-3 py-1.5"))}
      </div>
    );
  if (q.kind === "enps")
    return (
      <div role="radiogroup" aria-label={q.text}>
        <div className="grid grid-cols-11 gap-1">{Array.from({ length: 11 }, (_, n) => pick(n, String(n), "py-1.5"))}</div>
        <div className="mt-1 flex justify-between text-[11.5px] text-muted">
          <span>{tr("Per niente")}</span>
          <span>{tr("Moltissimo")}</span>
        </div>
      </div>
    );
  return (
    <div role="radiogroup" aria-label={q.text} className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
      {SCALE.map((label, i) => pick(i + 1, tr(label), "px-1.5 py-2 leading-tight"))}
    </div>
  );
}

/** Profilo: surveys waiting for the user. */
export function MyClimateTasks() {
  const { modules } = useSparkConfig();
  return modules.some((m) => m.id === "climate") ? <TasksCard /> : null;
}

function TasksCard() {
  const { state } = useClimate();
  const open = state?.mine.filter((s) => !s.done) ?? [];
  if (!open.length) return null;
  return (
    <div className="card overflow-hidden">
      <p className="border-b border-line px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Analisi di clima da compilare")}</p>
      <ul className="divide-y divide-line">
        {open.map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{s.title}</span>
              <span className="text-[12px] text-muted">{tr("Scadenza {0}", [fmtDate(s.endDate)])}</span>
            </span>
            <Link href="/clima/compila" className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-[12px] font-semibold hover:border-brand hover:text-brand">
              {tr("Rispondi")} <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
