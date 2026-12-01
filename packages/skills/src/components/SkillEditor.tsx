"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Plus, RotateCcw, Trash2 } from "lucide-react";
import { GhostButton, PrimaryButton, Switch, Tooltip, fullName, inputCls, tr } from "@spark/core";
import { KIND_LABEL, defaultBehaviours, newSkill, type Assignment, type AssignmentKind, type Skill } from "../lib/skills";
import { useSkills } from "../store";

/** Route entry: /competenze/modifica (new) or /competenze/modifica?id=… */
export function SkillEditorPage() {
  const id = useSearchParams().get("id");
  const { skills, settings, hydrated, canManage } = useSkills();
  if (!hydrated) return <div className="card h-40 animate-pulse" />;
  if (!canManage) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Non hai accesso a questa pagina")}</div>;
  const existing = id ? skills.find((s) => s.id === id) : undefined;
  if (id && !existing) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Competenza non trovata")}</div>;
  // the scale may have changed since the skill was saved: one behaviour per current level
  const fit = (s: Skill): Skill => ({ ...s, behaviours: settings.levels.map((_, i) => s.behaviours[i] ?? "") });
  return <Editor key={id ?? "new"} initial={existing ? fit(existing) : newSkill(settings)} isNew={!existing} />;
}

function Editor({ initial, isNew }: { initial: Skill; isNew: boolean }) {
  const router = useRouter();
  const { settings, users, roles, teams, saveSkill, notify } = useSkills();
  const [s, setS] = useState<Skill>(initial);
  const [tried, setTried] = useState(false);
  const set = (p: Partial<Skill>) => setS((x) => ({ ...x, ...p }));
  const max = settings.levels.length;
  const active = users.filter((u) => u.status === "attivo");
  const targets: Record<AssignmentKind, { value: string; label: string }[]> = {
    ruolo: roles.map((r) => ({ value: r, label: r })),
    team: teams.map((t) => ({ value: t, label: t })),
    utente: active.map((u) => ({ value: u.id, label: fullName(u) })),
  };
  const setAssignment = (i: number, p: Partial<Assignment>) => set({ assignments: s.assignments.map((a, j) => (j === i ? { ...a, ...p } : a)) });
  const error = !s.name.trim() ? tr("Inserisci il nome") : !s.transversal && s.assignments.some((a) => !a.target) ? tr("Completa le assegnazioni") : null;

  const save = () => {
    setTried(true);
    if (error) return notify(error);
    saveSkill({ ...s, name: s.name.trim(), behaviours: s.behaviours.map((b) => b.trim()) });
    notify(isNew ? tr("Competenza creata") : tr("Competenza salvata"));
    router.push("/competenze");
  };

  return (
    <div className="mx-auto max-w-[900px] space-y-4 pb-16">
      <Link href="/competenze" className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> {tr("Libreria competenze")}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{isNew ? tr("Nuova competenza") : s.name || tr("Competenza")}</h1>
        <div className="ml-auto flex gap-2">
          <GhostButton onClick={() => router.push("/competenze")}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={save}>{tr("Salva")}</PrimaryButton>
        </div>
      </div>

      <section className="card grid gap-4 p-5 sm:grid-cols-[1fr_220px]">
        <Field label={tr("Nome")} error={tried && !s.name.trim() ? tr("Inserisci il nome") : undefined}>
          <input className={inputCls} value={s.name} placeholder={tr("es. Negoziazione")} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label={tr("Categoria")}>
          <select className={inputCls} value={s.category} onChange={(e) => set({ category: e.target.value })}>
            {[...new Set([...settings.categories, s.category].filter(Boolean))].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("Descrizione")} className="sm:col-span-2">
          <textarea rows={2} className={`${inputCls} resize-y`} value={s.description ?? ""} onChange={(e) => set({ description: e.target.value })} />
        </Field>
      </section>

      <section className="card space-y-3 p-5">
        <div className="flex items-center gap-3">
          <h2 className="text-[14px] font-bold">{tr("Comportamenti attesi per livello")}</h2>
          <button type="button" onClick={() => set({ behaviours: defaultBehaviours(settings, s.name) })} className="ml-auto inline-flex items-center gap-1.5 text-[12px] font-semibold text-brand hover:underline">
            <RotateCcw className="h-3.5 w-3.5" /> {tr("Usa i comportamenti di default")}
          </button>
        </div>
        {settings.levels.map((label, i) => (
          <div key={i} className="grid items-start gap-3 sm:grid-cols-[150px_1fr]">
            <div className="flex items-center gap-2 pt-2">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-[11.5px] font-bold text-brand">{i + 1}</span>
              <span className="text-[13px] font-semibold">{label}</span>
            </div>
            <textarea rows={2} className={`${inputCls} resize-y`} value={s.behaviours[i] ?? ""} onChange={(e) => set({ behaviours: s.behaviours.map((b, j) => (j === i ? e.target.value : b)) })} />
          </div>
        ))}
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="text-[14px] font-bold">{tr("A chi si applica")}</h2>
        <label className="flex items-center gap-3">
          <Switch checked={s.transversal} onChange={(v) => set({ transversal: v })} label={tr("Trasversale")} />
          <span className="text-[13px] font-semibold">{tr("Trasversale: vale per tutte le persone")}</span>
        </label>
        {s.transversal ? (
          <LevelPicker label={tr("Livello atteso per tutti")} value={s.transversalLevel ?? 1} max={max} levels={settings.levels} onChange={(transversalLevel) => set({ transversalLevel })} />
        ) : (
          <div className="space-y-2">
            {s.assignments.map((a, i) => (
              <div key={i} className="grid items-center gap-2 rounded-xl border border-line p-2.5 sm:grid-cols-[130px_1fr_230px_auto]">
                <select className={inputCls} value={a.kind} onChange={(e) => setAssignment(i, { kind: e.target.value as AssignmentKind, target: "" })}>
                  {(Object.keys(KIND_LABEL) as AssignmentKind[]).map((k) => (
                    <option key={k} value={k}>
                      {tr(KIND_LABEL[k])}
                    </option>
                  ))}
                </select>
                <select className={`${inputCls} ${tried && !a.target ? "border-red-300" : ""}`} value={a.target} onChange={(e) => setAssignment(i, { target: e.target.value })}>
                  <option value="">{tr("Scegli…")}</option>
                  {targets[a.kind].map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <LevelPicker value={a.level} max={max} levels={settings.levels} onChange={(level) => setAssignment(i, { level })} compact />
                <Tooltip label={tr("Rimuovi")}>
                  <button type="button" aria-label={tr("Rimuovi")} onClick={() => set({ assignments: s.assignments.filter((_, j) => j !== i) })} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-red-50 hover:text-red-600">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>
              </div>
            ))}
            <button
              type="button"
              onClick={() => set({ assignments: [...s.assignments, { kind: "ruolo", target: "", level: Math.ceil(max / 2) }] })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-brand/50 px-3 py-2 text-[12.5px] font-bold text-brand hover:bg-brand-soft"
            >
              <Plus className="h-3.5 w-3.5" /> {tr("Assegna a ruolo, team o persona")}
            </button>
            <p className="text-[12px] text-muted">{tr("Se una persona rientra in più assegnazioni vale la sua, poi quella del ruolo, poi quella del team.")}</p>
          </div>
        )}
      </section>
    </div>
  );
}

function Field({ label, error, className = "", children }: { label: string; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{label}</p>
      {children}
      {error && <p className="mt-1 text-[11.5px] font-semibold text-red-600">{error}</p>}
    </div>
  );
}

/** Expected level 1…max as buttons with the level name. */
export function LevelPicker({ label, value, max, levels, onChange, compact }: { label?: string; value: number; max: number; levels: string[]; onChange: (v: number) => void; compact?: boolean }) {
  return (
    <div>
      {label && <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{label}</p>}
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label={label ?? tr("Livello atteso")}>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
          <Tooltip key={n} label={levels[n - 1] ?? String(n)}>
            <button
              type="button"
              role="radio"
              aria-checked={value === n}
              onClick={() => onChange(n)}
              className={`grid h-8 w-8 place-items-center rounded-lg border text-[12.5px] font-bold tabular-nums ${value === n ? "border-brand bg-brand text-white" : "border-[#dfe3ea] bg-white text-muted hover:border-brand"}`}
            >
              {n}
            </button>
          </Tooltip>
        ))}
        {!compact && <span className="ml-2 text-[12.5px] font-semibold">{levels[value - 1]}</span>}
      </div>
    </div>
  );
}
