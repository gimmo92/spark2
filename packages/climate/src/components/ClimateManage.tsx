"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, BarChart3, CalendarClock, Eye, Mail, Pencil, Plus, Square, Trash2 } from "lucide-react";
import { Field, GhostButton, Modal, MultiSelect, PrimaryButton, inputCls, tr, useCore, useOrg } from "@spark/core";
import type { SurveyRow } from "../lib/api";
import { KIND_LABEL, MIN_GROUP, QUESTION_KINDS, audienceOf, surveyErrors, today, uid, type Question, type QuestionKind, type Survey, type SurveyStatus } from "../lib/climate";
import { LIBRARY, TEMPLATES, newSurvey } from "../lib/library";
import { useClimate } from "../store";
import { SurveyForm } from "./ClimateFill";
import { IconBtn, fmtDate, pct, td, th } from "./parts";

const STATUS: Record<SurveyStatus, [label: string, cls: string]> = {
  bozza: ["Bozza", "bg-[#eef1f5] text-[#5b6476]"],
  aperta: ["Aperta", "bg-emerald-50 text-emerald-700"],
  chiusa: ["Chiusa", "bg-brand-soft text-brand"],
};

type Confirm = { title: string; text: string; label: string; body: Record<string, unknown>; done: string };

/** Crea analisi: the surveys, with who answered so far, and their editor. */
export function ClimateManage() {
  const { state, failed, busy, send } = useClimate();
  const { notify } = useCore();
  const [editing, setEditing] = useState<Survey | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [extending, setExtending] = useState<{ id: string; endDate: string } | null>(null);

  if (failed || (state && !state.surveys)) return <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Analisi di clima non disponibile")}</div>;
  if (!state?.surveys) return <div className="card h-40 animate-pulse" />;

  if (editing)
    return (
      <SurveyEditor
        survey={editing}
        busy={busy}
        onBack={() => setEditing(null)}
        onSave={async (s) => {
          if (!(await send({ save: s }, "Bozza salvata"))) return;
          setEditing(null);
        }}
        onOpen={async (s) => {
          if (!(await send({ save: s }))) return;
          if (await send({ open: s.id }, "Analisi aperta")) setEditing(null);
        }}
      />
    );

  const act = async (body: Record<string, unknown>, done: string) => {
    const r = await send(body, body.notify ? undefined : done);
    if (r && body.notify) notify(r.failed ? tr("{0} email inviate, {1} non riuscite", [r.sent ?? 0, r.failed]) : tr("{0} email inviate", [r.sent ?? 0]));
  };
  const actions = (s: SurveyRow) => {
    const del = (
      <IconBtn label="Elimina" danger disabled={busy} onClick={() => setConfirm({ title: tr("Eliminare {0}?", [s.title || tr("Senza titolo")]), text: "Si perdono anche tutte le risposte.", label: "Elimina", body: { remove: s.id }, done: "Eliminato" })}>
        <Trash2 className="h-3.5 w-3.5" />
      </IconBtn>
    );
    if (s.status === "bozza")
      return (
        <>
          <IconBtn label="Modifica" onClick={() => setEditing(s)}>
            <Pencil className="h-3.5 w-3.5" />
          </IconBtn>
          {del}
        </>
      );
    if (s.status === "aperta")
      return (
        <>
          <IconBtn
            label="Invia email a chi non ha risposto"
            disabled={busy}
            onClick={() => setConfirm({ title: "Inviare l'email?", text: tr("Parte subito a {0} persone che non hanno ancora risposto.", [Math.max(0, s.invited - s.answers)]), label: "Invia", body: { notify: s.id }, done: "" })}
          >
            <Mail className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label="Cambia la data di chiusura" onClick={() => setExtending({ id: s.id, endDate: s.endDate })}>
            <CalendarClock className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn
            label="Chiudi l'analisi"
            disabled={busy}
            onClick={() => setConfirm({ title: "Chiudere l'analisi?", text: "I risultati diventano visibili. Per proteggere l'anonimato non si può riaprire.", label: "Chiudi l'analisi", body: { close: s.id }, done: "Analisi chiusa" })}
          >
            <Square className="h-3.5 w-3.5" />
          </IconBtn>
          {del}
        </>
      );
    return (
      <>
        <Link href={`/clima/risposte?id=${encodeURIComponent(s.id)}`} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] font-semibold text-brand hover:underline">
          <BarChart3 className="h-3.5 w-3.5" /> {tr("Risultati")}
        </Link>
        {del}
      </>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{tr("Analisi di clima")}</h1>
        <PrimaryButton onClick={() => setChoosing(true)} className="ml-auto flex items-center gap-1.5">
          <Plus className="h-3.5 w-3.5" strokeWidth={3} /> {tr("Nuova analisi")}
        </PrimaryButton>
      </div>
      {!state.surveys.length ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">
          {tr("Nessuna analisi di clima")}
          <button type="button" disabled={busy} onClick={() => act({ sample: true }, "Dati di esempio caricati")} className="mx-auto mt-3 block text-[12.5px] font-semibold text-brand hover:underline">
            {tr("Carica dati di esempio")}
          </button>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="border-b border-line">
                <th className={`${th} pl-4`}>{tr("Analisi")}</th>
                <th className={th}>{tr("Stato")}</th>
                <th className={th}>{tr("Dal")}</th>
                <th className={th}>{tr("Al")}</th>
                <th className={th}>{tr("Partecipazione")}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {state.surveys.map((s) => (
                <tr key={s.id} className="border-b border-line last:border-0">
                  <td className={`${td} pl-4`}>
                    <span className="block font-semibold">{s.title || tr("Senza titolo")}</span>
                    <span className="text-[12px] text-muted">{tr("{0} domande", [s.questions.length])}</span>
                  </td>
                  <td className={td}>
                    <span className={`rounded-full px-2 py-[2px] text-[11.5px] font-semibold ${STATUS[s.status][1]}`}>{tr(STATUS[s.status][0])}</span>
                  </td>
                  <td className={`${td} text-muted`}>{fmtDate(s.startDate)}</td>
                  <td className={`${td} text-muted`}>{fmtDate(s.endDate)}</td>
                  <td className={`${td} tabular-nums`}>{s.status === "bozza" ? "—" : `${s.answers}/${s.invited} · ${pct(s.invited ? Math.min(100, (s.answers / s.invited) * 100) : 0)}`}</td>
                  <td className={td}>
                    <span className="flex items-center justify-end gap-0.5">{actions(s)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {choosing && (
        <Modal title="Nuova analisi" onClose={() => setChoosing(false)}>
          <ul className="space-y-2">
            {TEMPLATES.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => {
                    setChoosing(false);
                    setEditing(newSurvey(t));
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-line px-4 py-3 text-left text-[13px] font-semibold hover:border-brand hover:text-brand"
                >
                  {tr(t.name)}
                  {t.id !== "vuota" && <span className="text-[12px] font-normal text-muted">{tr("{0} domande", [t.questions().length])}</span>}
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
      {confirm && (
        <Modal
          title={confirm.title}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <GhostButton onClick={() => setConfirm(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  void act(confirm.body, confirm.done);
                  setConfirm(null);
                }}
              >
                {tr(confirm.label)}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{tr(confirm.text)}</p>
        </Modal>
      )}
      {extending && (
        <Modal
          title="Cambia la data di chiusura"
          onClose={() => setExtending(null)}
          footer={
            <>
              <GhostButton onClick={() => setExtending(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                disabled={extending.endDate < today()}
                onClick={() => {
                  void act({ extend: extending.id, endDate: extending.endDate }, "Data aggiornata");
                  setExtending(null);
                }}
              >
                {tr("Salva")}
              </PrimaryButton>
            </>
          }
        >
          <Field label="Data di chiusura">
            <input type="date" className={inputCls} min={today()} value={extending.endDate} onChange={(e) => setExtending({ ...extending, endDate: e.target.value })} />
          </Field>
        </Modal>
      )}
    </div>
  );
}

function SurveyEditor({ survey, busy, onBack, onSave, onOpen }: { survey: Survey; busy: boolean; onBack: () => void; onSave: (s: Survey) => void; onOpen: (s: Survey) => void }) {
  const { users } = useCore();
  const { teamNames, companies } = useOrg();
  const [s, setS] = useState<Survey>(survey);
  const [tried, setTried] = useState(false);
  const [preview, setPreview] = useState(false);
  const [opening, setOpening] = useState(false);
  const [library, setLibrary] = useState(false);
  const set = (p: Partial<Survey>) => setS((x) => ({ ...x, ...p }));
  const setQ = (id: string, p: Partial<Question>) => set({ questions: s.questions.map((q) => (q.id === id ? { ...q, ...p } : q)) });
  const move = (i: number, by: number) => {
    const list = [...s.questions];
    const [q] = list.splice(i, 1);
    list.splice(i + by, 0, q!);
    set({ questions: list });
  };
  const invited = audienceOf(s, users).length;
  const errors = surveyErrors(s, invited);
  const dimensions = [...new Set([...LIBRARY.map((l) => l.dimension), ...s.questions.map((q) => q.dimension ?? "")])].filter(Boolean);
  const add = (q: Partial<Question>) => set({ questions: [...s.questions, { id: uid("q"), kind: "scala", text: "", ...q }] });
  const used = new Set(s.questions.map((q) => q.text));
  const offered = LIBRARY.map((l) => ({ ...l, questions: l.questions.filter((t) => !used.has(t)) })).filter((l) => l.questions.length);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onBack} aria-label={tr("Torna alle analisi")} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white hover:text-ink">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-[18px] font-bold">{s.title || tr("Nuova analisi")}</h1>
        <GhostButton onClick={() => setPreview(true)} className="flex items-center gap-1.5">
          <Eye className="h-3.5 w-3.5" /> {tr("Anteprima")}
        </GhostButton>
        <GhostButton disabled={busy} onClick={() => onSave(s)}>
          {tr("Salva bozza")}
        </GhostButton>
        <PrimaryButton
          disabled={busy}
          onClick={() => {
            setTried(true);
            if (!errors.length) setOpening(true);
          }}
        >
          {tr("Apri l'analisi")}
        </PrimaryButton>
      </div>
      {tried && errors.length > 0 && (
        <ul className="rounded-lg bg-red-50 px-4 py-2.5 text-[12.5px] font-semibold text-red-600">
          {errors.map((e) => (
            <li key={e}>{tr(e)}</li>
          ))}
        </ul>
      )}

      <section className="card grid gap-3 px-4 py-3.5 md:grid-cols-2">
        <Field label="Titolo">
          <input className={inputCls} value={s.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label="Data di chiusura">
          <input type="date" className={inputCls} min={today()} value={s.endDate} onChange={(e) => set({ endDate: e.target.value })} />
        </Field>
        <div className="md:col-span-2">
          <Field label="Messaggio iniziale (facoltativo)">
            <textarea className={inputCls} rows={2} value={s.intro ?? ""} onChange={(e) => set({ intro: e.target.value })} />
          </Field>
        </div>
        <Field label="A chi">
          <select className={inputCls} value={s.audience.kind} onChange={(e) => set({ audience: { kind: e.target.value as Survey["audience"]["kind"], values: [] } })}>
            <option value="tutti">{tr("Tutta l'azienda")}</option>
            <option value="societa">{tr("Alcune società")}</option>
            <option value="team">{tr("Alcuni team")}</option>
          </select>
        </Field>
        {s.audience.kind === "tutti" ? (
          <span />
        ) : (
          <div>
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr(s.audience.kind === "team" ? "Team" : "Società")}</span>
            <MultiSelect
              options={(s.audience.kind === "team" ? teamNames : companies).map((x) => ({ value: x, label: x }))}
              value={s.audience.values}
              onChange={(values) => set({ audience: { ...s.audience, values } })}
            />
          </div>
        )}
        <p className={`text-[12.5px] md:col-span-2 ${invited < MIN_GROUP ? "font-semibold text-red-600" : "text-muted"}`}>{tr("{0} persone invitate", [invited])}</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("{0} domande", [s.questions.length])}</h2>
        {s.questions.map((q, i) => (
          <div key={q.id} className="card px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className="w-6 shrink-0 text-right text-[12.5px] tabular-nums text-muted">{i + 1}.</span>
              <input className={inputCls} value={q.text} onChange={(e) => setQ(q.id, { text: e.target.value })} placeholder={tr("Testo della domanda")} aria-label={tr("Testo della domanda")} />
              <IconBtn label="Sposta su" disabled={i === 0} onClick={() => move(i, -1)}>
                <ArrowUp className="h-3.5 w-3.5" />
              </IconBtn>
              <IconBtn label="Sposta giù" disabled={i === s.questions.length - 1} onClick={() => move(i, 1)}>
                <ArrowDown className="h-3.5 w-3.5" />
              </IconBtn>
              <IconBtn label="Elimina" danger onClick={() => set({ questions: s.questions.filter((x) => x.id !== q.id) })}>
                <Trash2 className="h-3.5 w-3.5" />
              </IconBtn>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 pl-8">
              <select
                className={`${inputCls} !w-auto`}
                aria-label={tr("Tipo di risposta")}
                value={q.kind}
                onChange={(e) => {
                  const kind = e.target.value as QuestionKind;
                  setQ(q.id, { kind, dimension: kind === "scala" ? (q.dimension ?? LIBRARY[0]!.dimension) : undefined, options: kind === "scelta" ? (q.options ?? ["", ""]) : undefined });
                }}
              >
                {QUESTION_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {tr(KIND_LABEL[k])}
                  </option>
                ))}
              </select>
              {q.kind === "scala" && (
                <>
                  <input className={`${inputCls} !w-56`} list="climate-dimensions" value={q.dimension ?? ""} onChange={(e) => setQ(q.id, { dimension: e.target.value })} placeholder={tr("Area")} aria-label={tr("Area")} />
                </>
              )}
              {q.kind !== "testo" && (
                <label className="flex items-center gap-1.5 text-[12.5px] text-muted">
                  <input type="checkbox" checked={!!q.optional} onChange={(e) => setQ(q.id, { optional: e.target.checked || undefined })} /> {tr("Facoltativa")}
                </label>
              )}
            </div>
            {q.kind === "scelta" && (
              <div className="mt-2 space-y-1.5 pl-8">
                {(q.options ?? []).map((o, k) => (
                  <div key={k} className="flex items-center gap-1">
                    <input className={`${inputCls} max-w-sm`} value={o} placeholder={tr("Opzione {0}", [k + 1])} aria-label={tr("Opzione {0}", [k + 1])} onChange={(e) => setQ(q.id, { options: q.options!.map((x, n) => (n === k ? e.target.value : x)) })} />
                    <IconBtn label="Elimina" danger disabled={q.options!.length <= 2} onClick={() => setQ(q.id, { options: q.options!.filter((_, n) => n !== k) })}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconBtn>
                  </div>
                ))}
                <button type="button" onClick={() => setQ(q.id, { options: [...(q.options ?? []), ""] })} className="text-[12.5px] font-semibold text-brand hover:underline">
                  {tr("Aggiungi opzione")}
                </button>
              </div>
            )}
          </div>
        ))}
        <datalist id="climate-dimensions">
          {dimensions.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
        <div className="flex gap-4 text-[12.5px] font-semibold text-brand">
          <button type="button" onClick={() => add({ dimension: LIBRARY[0]!.dimension })} className="inline-flex items-center gap-1 hover:underline">
            <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi domanda")}
          </button>
          {offered.length > 0 && (
            <button type="button" onClick={() => setLibrary(true)} className="hover:underline">
              {tr("Scegli dalla libreria")}
            </button>
          )}
        </div>
      </section>

      {library && (
        <Modal title="Libreria di domande" width="max-w-2xl" onClose={() => setLibrary(false)}>
          <div className="space-y-3">
            {offered.map((l) => (
              <div key={l.dimension}>
                <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted">{l.dimension}</p>
                {l.questions.map((text) => (
                  <button key={text} type="button" onClick={() => add({ text, dimension: l.dimension })} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-canvas">
                    <Plus className="h-3.5 w-3.5 text-brand" /> {text}
                  </button>
                ))}
              </div>
            ))}
            {!offered.length && <p className="text-[13px] text-muted">{tr("Hai già aggiunto tutte le domande")}</p>}
          </div>
        </Modal>
      )}
      {preview && (
        <Modal title="Anteprima" width="max-w-3xl" onClose={() => setPreview(false)}>
          <SurveyForm survey={s} />
        </Modal>
      )}
      {opening && (
        <Modal
          title="Aprire l'analisi?"
          onClose={() => setOpening(false)}
          footer={
            <>
              <GhostButton onClick={() => setOpening(false)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  setOpening(false);
                  onOpen(s);
                }}
              >
                {tr("Apri l'analisi")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{tr("{0} persone potranno rispondere fino al {1}. Domande e destinatari non si potranno più cambiare. Nessuna email parte da sola.", [invited, fmtDate(s.endDate)])}</p>
        </Modal>
      )}
    </div>
  );
}
