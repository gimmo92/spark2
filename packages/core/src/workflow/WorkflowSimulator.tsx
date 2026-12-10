"use client";

import { useMemo, useState } from "react";
import { Mail, RotateCcw, Send, Zap } from "lucide-react";
import { tr } from "../i18n/i18n";
import { GhostButton, Modal, PrimaryButton, inputCls } from "../ui/ui";
import { MultiSelect } from "../ui/MultiSelect";
import { fullName } from "../people/data";
import { completeStep, computeFields, findStep, formFields, isTask, startRun, tick, type EngineCtx, type FieldValue, type Move, type WfEmail, type WfEffect, type WorkflowDef } from "./model";
import { useWorkflows } from "./store";
import { FieldInput, formEmpty, fromFormValue, type FormValue } from "./fields";
import { KindIcon } from "./ui";

type Log = { kind: "email"; e: WfEmail } | { kind: "effect"; e: WfEffect };

/**
 * "Prova il workflow": the draft runs in the browser with the company's people, nothing is saved and
 * no email is sent. Each task is done as its first assignee; emails and calls are listed instead.
 */
export function WorkflowSimulator({ def, onClose }: { def: WorkflowDef; onClose: () => void }) {
  const { users, me, nameOf } = useWorkflows();
  const people = useMemo(() => users.filter((u) => u.status !== "disattivato").sort((a, b) => fullName(a).localeCompare(fullName(b))), [users]);
  const [subject, setSubject] = useState<string[]>([]);
  const [move, setMove] = useState<Move | null>(null);
  const [log, setLog] = useState<Log[]>([]);
  const [values, setValues] = useState<Record<string, FormValue>>({});
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [now, setNow] = useState(() => new Date().toISOString());

  const ctx = (at = now): EngineCtx => ({ users, hr: me ? [me.id] : [], now: at, orgName: undefined });
  const apply = (m: Move) => {
    setMove(m);
    setLog((l) => [...l, ...m.emails.map((e) => ({ kind: "email" as const, e })), ...m.effects.map((e) => ({ kind: "effect" as const, e }))]);
    setValues({});
    setNote("");
    setTried(false);
  };
  const begin = () => {
    const by = me?.id ?? people[0]?.id ?? "";
    setLog([]);
    apply(startRun({ ...def, steps: def.steps }, by, def.aboutPerson ? subject[0] : undefined, ctx(), "prova"));
  };

  const run = move?.run;
  const step = run?.current ? findStep(run.steps, run.current.stepId) : undefined;
  const actor = run?.current?.assignees.find((a) => !(run.current?.done ?? []).includes(a));
  const fields = run && step ? formFields(run, step) : [];
  const out: Record<string, FieldValue> = {};
  for (const f of fields) {
    const v = fromFormValue(f, values[f.id]);
    if (v !== undefined && f.type !== "calcolato") out[f.id] = v;
  }
  const computed = run ? computeFields(run.steps, { ...run.values, ...out }) : {};
  const missing = fields.filter((f) => f.required && f.type !== "si_no" && f.type !== "calcolato" && formEmpty(f, values[f.id] ?? (run?.values[f.id] as FormValue)));

  const act = (decision?: "approvato" | "respinto") => {
    if (!run || !actor) return;
    setTried(true);
    if (missing.length) return;
    try {
      apply(completeStep(run, actor, { values: out, decision, note }, ctx()));
    } catch {
      /* wrong state: nothing to do in a test */
    }
  };
  const skipWait = () => {
    if (!run?.current?.until) return;
    const at = run.current.until;
    setNow(at);
    const t = tick(run, ctx(at));
    if (t) apply(t);
  };

  return (
    <Modal title="Prova il workflow" onClose={onClose} width="max-w-3xl">
      {!run ? (
        <div className="space-y-3">
          <p className="text-[12.5px] text-muted">{tr("Nessuna email viene inviata e nulla viene salvato. Ogni attività si svolge al posto di chi la riceve.")}</p>
          {def.aboutPerson && (
            <div>
              <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Per chi")}</p>
              <MultiSelect options={people.map((u) => ({ value: u.id, label: fullName(u), hint: u.role }))} value={subject} onChange={(v) => setSubject(v.slice(-1))} multiple={false} placeholder="Scegli la persona" />
            </div>
          )}
          <div className="flex justify-end">
            <PrimaryButton disabled={!def.steps.length || (def.aboutPerson && !subject.length)} onClick={begin}>
              {tr("Avvia la prova")}
            </PrimaryButton>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-[1fr_260px]">
          <div className="space-y-3">
            {run.status !== "in_corso" ? (
              <div className="rounded-xl border border-line bg-canvas px-4 py-3 text-[13px] font-semibold">{tr(run.status === "completato" ? "Workflow completato" : run.status === "respinto" ? "Workflow respinto" : "Workflow annullato")}</div>
            ) : step && run.current?.until ? (
              <div className="flex items-center gap-3 rounded-xl border border-line px-4 py-3">
                <KindIcon kind={step.kind} />
                <p className="flex-1 text-[13px]">
                  <span className="font-semibold">{step.title}</span> · {tr("fino al {0}", [new Date(run.current.until).toLocaleDateString()])}
                </p>
                <GhostButton onClick={skipWait}>{tr("Salta l'attesa")}</GhostButton>
              </div>
            ) : step && isTask(step) ? (
              <div className="rounded-xl border border-brand/40 p-3.5 ring-3 ring-brand/10">
                <div className="mb-2.5 flex items-center gap-2.5">
                  <KindIcon kind={step.kind} />
                  <div>
                    <p className="text-[13px] font-bold">{step.title}</p>
                    <p className="text-[12px] text-muted">{tr("Lo svolge: {0}", [run.current!.assignees.map(nameOf).join(", ")])}</p>
                  </div>
                </div>
                {step.kind === "modulo" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {fields.map((f) => (
                      <FieldInput key={f.id} f={f} value={values[f.id] ?? (run.values[f.id] as FormValue)} computed={computed[f.id]} error={tried && missing.includes(f)} onChange={(v) => setValues((p) => ({ ...p, [f.id]: v }))} />
                    ))}
                  </div>
                )}
                {step.kind !== "modulo" && <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={tr("Nota (facoltativa)")} className={inputCls} />}
                <div className="mt-3 flex justify-end gap-2">
                  {step.kind === "approvazione" ? (
                    <>
                      <button type="button" onClick={() => act("respinto")} className="rounded-lg border border-red-200 bg-white px-4 py-2 text-[12.5px] font-bold text-red-600 hover:bg-red-50">
                        {tr("Respingi")}
                      </button>
                      <PrimaryButton onClick={() => act("approvato")}>{tr("Approva")}</PrimaryButton>
                    </>
                  ) : (
                    <PrimaryButton onClick={() => act()}>{step.kind === "modulo" ? tr("Invia") : tr("Segna come fatto")}</PrimaryButton>
                  )}
                </div>
              </div>
            ) : null}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setMove(null);
                  setLog([]);
                  setNow(new Date().toISOString());
                }}
                className="flex items-center gap-1.5 text-[12px] font-semibold text-muted hover:text-brand"
              >
                <RotateCcw className="h-3.5 w-3.5" /> {tr("Ricomincia")}
              </button>
            </div>
          </div>
          <div className="space-y-3 text-[12px]">
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Percorso")}</p>
              <ol className="space-y-1.5">
                {run.history.map((h, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <KindIcon kind={h.kind === "annullato" ? "avvio" : h.kind} size="sm" />
                    <span className="min-w-0 truncate">
                      <span className="font-semibold">{h.kind === "avvio" ? tr(h.title) : h.title}</span>
                      {h.decision && h.decision !== "fatto" && <span className={h.decision === "respinto" ? "text-red-600" : "text-emerald-700"}> · {tr(h.decision === "approvato" ? "Approvato" : "Respinto")}</span>}
                      {h.branch && <span className="text-muted"> · {tr(h.branch === "si" ? "Sì" : "No")}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Email e invii")}</p>
              {log.length ? (
                <ul className="max-h-[280px] space-y-1.5 overflow-y-auto">
                  {log.map((l, i) => (
                    <li key={i} className="rounded-lg bg-canvas px-2 py-1.5">
                      {l.kind === "email" ? (
                        <>
                          <p className="flex items-center gap-1 font-semibold">
                            <Mail className="h-3 w-3 text-muted" /> {l.e.to.map(nameOf).join(", ") || "—"}
                          </p>
                          <p className="text-muted">{l.e.subject}</p>
                        </>
                      ) : (
                        <p className="flex items-center gap-1 font-semibold">
                          {l.e.kind === "webhook" ? <Send className="h-3 w-3 text-muted" /> : <Zap className="h-3 w-3 text-muted" />}
                          {l.e.kind === "webhook" ? l.e.url : `${l.e.module} · ${l.e.action}`}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted">{tr("Nessuna email")}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
