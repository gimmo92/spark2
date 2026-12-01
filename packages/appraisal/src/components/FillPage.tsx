"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Check, ChevronRight, Lock } from "lucide-react";
import { GhostButton, PrimaryButton, fullName, inputCls, tr, useSparkConfig } from "@spark/core";
import { directionLabel, itDate, today, waitingFor, type Appraisal, type AppraisalForm, type Section } from "../lib/appraisal";
import { useAppraisal } from "../store";
import { DirectionPill, StatusPill } from "./ui";

/** Route entry: /valutazioni/compila (my forms) or /valutazioni/compila?scheda=… (one form). */
export function FillPage() {
  const formId = useSearchParams().get("scheda");
  const { appraisals, forms, hydrated, me } = useAppraisal();
  if (!hydrated) return <div className="card h-40 animate-pulse" />;
  if (formId) {
    const f = forms.find((x) => x.id === formId);
    const a = f && appraisals.find((x) => x.id === f.appraisalId);
    if (!f || !a) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Scheda non trovata")}</div>;
    return <FormEditor key={f.id} a={a} f={f} />;
  }
  const mine = forms.filter((f) => me && f.reviewerId === me.id && appraisals.some((a) => a.id === f.appraisalId && a.status !== "bozza"));
  return <MyForms forms={mine} appraisals={appraisals} />;
}

function MyForms({ forms, appraisals }: { forms: AppraisalForm[]; appraisals: Appraisal[] }) {
  const { users, forms: all } = useAppraisal();
  const name = (id: string) => {
    const u = users.find((x) => x.id === id);
    return u ? fullName(u) : id;
  };
  const groups = appraisals.filter((a) => forms.some((f) => f.appraisalId === a.id)).sort((x, y) => y.startDate.localeCompare(x.startDate));
  return (
    <div className="space-y-4">
      <h1 className="text-[18px] font-bold">{tr("Valutazioni da compilare")}</h1>
      {groups.length === 0 && <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessuna valutazione da compilare")}</div>}
      {groups.map((a) => {
        const list = forms.filter((f) => f.appraisalId === a.id).sort((x, y) => Number(x.status === "completata") - Number(y.status === "completata") || name(x.evaluateeId).localeCompare(name(y.evaluateeId), "it"));
        const done = list.filter((f) => f.status === "completata").length;
        return (
          <section key={a.id} className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
              <p className="text-[13.5px] font-bold">{a.title}</p>
              <span className="text-[12px] text-muted">
                {tr("entro il {0}", [itDate(a.endDate)])} · {tr("{0} su {1} completate", [done, list.length])}
              </span>
              {a.status === "chiusa" && <StatusPill status="chiusa" />}
            </div>
            <ul>
              {list.map((f) => (
                <li key={f.id} className="border-b border-line last:border-0">
                  <Link href={`/valutazioni/compila?scheda=${encodeURIComponent(f.id)}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-canvas/60">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold">{f.direction === "self" ? tr("La tua autovalutazione") : name(f.evaluateeId)}</span>
                    </span>
                    <DirectionPill direction={f.direction} />
                    {f.status !== "completata" && waitingFor(a, all, f) ? (
                      <span className="inline-flex whitespace-nowrap rounded-full bg-[#eef1f5] px-2 py-[2px] text-[11px] font-semibold text-muted">{tr("In attesa")}</span>
                    ) : (
                      <StatusPill status={f.status} />
                    )}
                    <ChevronRight className="h-4 w-4 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function FormEditor({ a, f }: { a: Appraisal; f: AppraisalForm }) {
  const router = useRouter();
  const { users, updateForm, notify, me, forms } = useAppraisal();
  const waiting = waitingFor(a, forms, f);
  const [scores, setScores] = useState(f.scores);
  const [comments, setComments] = useState(f.comments);
  const [answers, setAnswers] = useState(f.answers);
  const [tried, setTried] = useState(false);
  const person = users.find((u) => u.id === f.evaluateeId);
  const locked = f.status === "completata" || a.status !== "attiva" || f.reviewerId !== me?.id || !!waiting;
  const sections = a.sections.filter((s) => s.directions.includes(f.direction));

  const missing: string[] = [];
  for (const b of a.behaviours) {
    if (!scores[b.id]) missing.push(b.id);
    else if (a.commentsRequired && !comments[b.id]?.trim()) missing.push(b.id);
  }
  for (const s of sections) if (s.kind !== "text" && !(answers[s.id] ?? "").split("|")[0].trim()) missing.push(s.id);

  const save = (submit: boolean) => {
    if (submit && missing.length) {
      setTried(true);
      notify(tr("Completa i campi evidenziati"));
      return;
    }
    updateForm(f.id, { scores, comments, answers, status: submit ? "completata" : "in_corso", ...(submit && { completedAt: today() }) });
    notify(submit ? tr("Valutazione inviata") : tr("Bozza salvata"));
    router.push("/valutazioni/compila");
  };

  return (
    <div className="mx-auto max-w-[860px] space-y-4 pb-16">
      <Link href="/valutazioni/compila" className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> {tr("Valutazioni da compilare")}
      </Link>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[18px] font-bold">{f.direction === "self" ? tr("La tua autovalutazione") : person ? fullName(person) : ""}</h1>
          <p className="text-[12.5px] text-muted">
            {[person?.role, a.title, tr("entro il {0}", [itDate(a.endDate)])].filter(Boolean).join(" · ")}
          </p>
        </div>
        <DirectionPill direction={f.direction} />
        {a.anonymous[f.direction] && <span className="text-[12px] text-muted">{tr("Valutazione anonima")}</span>}
        <StatusPill status={f.status} />
      </div>
      {locked && (
        <p className="flex items-center gap-2 rounded-xl bg-canvas px-3 py-2 text-[12.5px] text-muted">
          <Lock className="h-3.5 w-3.5" />{" "}
          {f.status === "completata"
            ? tr("Inviata: per modificarla chiedi a HR di riaprirla.")
            : waiting
              ? tr("Si apre quando è completata la valutazione {0}.", [tr(directionLabel(waiting))])
              : tr("Valutazione non modificabile.")}
        </p>
      )}

      <section className="card space-y-1 p-5">
        <h2 className="mb-2 text-[14px] font-bold">{tr("Competenze")}</h2>
        {a.behaviours.map((b) => {
          const bad = tried && missing.includes(b.id);
          return (
            <div key={b.id} className={`rounded-xl px-3 py-3 ${bad ? "bg-red-50/60 ring-1 ring-red-200" : ""}`}>
              <p className="text-[13.5px] font-semibold">{b.name}</p>
              {b.description && <p className="text-[12px] text-muted">{b.description}</p>}
              <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={b.name}>
                {a.scale.map((label, i) => {
                  const v = i + 1;
                  const on = scores[b.id] === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={locked}
                      onClick={() => setScores((s) => ({ ...s, [b.id]: v }))}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-semibold transition-colors disabled:cursor-default ${
                        on ? "border-brand bg-brand text-white" : "border-[#dfe3ea] bg-white text-muted hover:border-brand hover:text-ink"
                      }`}
                    >
                      <span className="tabular-nums">{v}</span>
                      {label}
                    </button>
                  );
                })}
              </div>
              {scores[b.id] && b.levels?.[scores[b.id] - 1] && <p className="mt-1.5 text-[12px] italic text-muted">{b.levels[scores[b.id] - 1]}</p>}
              <textarea
                rows={1}
                disabled={locked}
                className={`${inputCls} mt-2 resize-y`}
                placeholder={a.commentsRequired ? tr("Commento (obbligatorio)") : tr("Commento (facoltativo)")}
                value={comments[b.id] ?? ""}
                onChange={(e) => setComments((c) => ({ ...c, [b.id]: e.target.value }))}
              />
            </div>
          );
        })}
      </section>

      {sections.length > 0 && (
        <section className="card space-y-4 p-5">
          {sections.map((s) => (
            <SectionInput key={s.id} s={s} value={answers[s.id] ?? ""} bad={tried && missing.includes(s.id)} disabled={locked} onChange={(v) => setAnswers((x) => ({ ...x, [s.id]: v }))} />
          ))}
        </section>
      )}

      {!locked && (
        <div className="flex justify-end gap-2">
          <GhostButton onClick={() => save(false)}>{tr("Salva bozza")}</GhostButton>
          <PrimaryButton onClick={() => save(true)} className="inline-flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5" /> {tr("Invia valutazione")}
          </PrimaryButton>
        </div>
      )}
      <p className="text-[11.5px] text-muted">{tr("Tipologia: {0}", [tr(directionLabel(f.direction))])}</p>
    </div>
  );
}

function SectionInput({ s, value, onChange, bad, disabled }: { s: Section; value: string; onChange: (v: string) => void; bad: boolean; disabled: boolean }) {
  const ring = bad ? "ring-1 ring-red-200 rounded-xl p-2 bg-red-50/60" : "";
  if (s.kind === "text")
    return (
      <div>
        <p className="mb-1.5 text-[13.5px] font-semibold">{s.title}</p>
        <textarea rows={3} disabled={disabled} className={`${inputCls} resize-y`} value={value} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  // yes / no (with a comment after "|") and choices
  const [choice, comment = ""] = value.split("|");
  const opts = s.kind === "yesno" ? ["Sì", "No"] : (s.options ?? []).map((o) => o.trim()).filter(Boolean);
  return (
    <div className={ring}>
      <p className="mb-1.5 text-[13.5px] font-semibold">{s.title}</p>
      <div className="flex flex-wrap gap-1.5">
        {opts.map((o) => (
          <button
            key={o}
            type="button"
            disabled={disabled}
            aria-pressed={choice === o}
            onClick={() => onChange(s.kind === "yesno" && comment ? `${o}|${comment}` : o)}
            className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold disabled:cursor-default ${choice === o ? "border-brand bg-brand text-white" : "border-[#dfe3ea] bg-white text-muted hover:border-brand"}`}
          >
            {s.kind === "yesno" || s.potential ? tr(o) : o}
          </button>
        ))}
      </div>
      {s.kind === "yesno" && (
        <input className={`${inputCls} mt-2`} disabled={disabled} placeholder={tr("Commento (facoltativo)")} value={comment} onChange={(e) => onChange(`${choice ?? ""}|${e.target.value}`)} />
      )}
    </div>
  );
}

/** Profilo: the appraisal forms waiting for the user (module on). */
export function MyAppraisalTasks() {
  const { modules } = useSparkConfig();
  if (!modules.some((m) => m.id === "appraisal")) return null;
  return <TasksCard />;
}

function TasksCard() {
  const { appraisals, forms, users, me, hydrated } = useAppraisal();
  if (!hydrated || !me) return null;
  const open = forms.filter((f) => f.reviewerId === me.id && f.status !== "completata" && appraisals.some((a) => a.id === f.appraisalId && a.status === "attiva"));
  if (!open.length) return null;
  const byAppraisal = appraisals.filter((a) => open.some((f) => f.appraisalId === a.id));
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Valutazioni da compilare")}</p>
        <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold tabular-nums text-brand">{open.length}</span>
      </div>
      <ul>
        {byAppraisal.map((a) => {
          const list = open.filter((f) => f.appraisalId === a.id);
          const late = a.endDate < today();
          const names = list
            .map((f) => users.find((u) => u.id === f.evaluateeId))
            .filter((u) => !!u)
            .map((u) => fullName(u!));
          return (
            <li key={a.id} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5 last:border-0">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#6a3fc1]" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold">
                  {a.title} · {tr("{0} schede", [list.length])}
                </p>
                <p className="truncate text-[12px] text-muted">
                  {names.slice(0, 4).join(", ")}
                  {names.length > 4 && ` +${names.length - 4}`} · <span className={late ? "font-semibold text-red-600" : ""}>{tr("Scadenza {0}", [itDate(a.endDate)])}</span>
                </p>
              </div>
              <Link href="/valutazioni/compila" className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-[12px] font-semibold hover:border-brand hover:text-brand">
                {tr("Compila")} <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
