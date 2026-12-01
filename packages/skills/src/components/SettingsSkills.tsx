"use client";

import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { PrimaryButton, Tooltip, inputCls, tr } from "@spark/core";
import { DEFAULT_SKILL_SETTINGS, type SkillSettings } from "../lib/skills";
import { useSkills } from "../store";

/** Impostazioni → Competenze: skill categories, levels of the scale and their default expected behaviours. */
export function SettingsSkills() {
  const { settings, setSettings, hydrated, canManage, notify } = useSkills();
  if (!hydrated) return <div className="card h-40 animate-pulse" />;
  return <Form key={JSON.stringify(settings)} initial={settings} disabled={!canManage} onSave={(s) => { setSettings(s); notify(tr("Impostazioni salvate")); }} />;
}

function Form({ initial, disabled, onSave }: { initial: SkillSettings; disabled: boolean; onSave: (s: SkillSettings) => void }) {
  const [s, setS] = useState<SkillSettings>(initial);
  const [cat, setCat] = useState("");
  const changed = JSON.stringify(s) !== JSON.stringify(initial);
  const addCat = () => {
    const c = cat.trim();
    if (c && !s.categories.some((x) => x.toLowerCase() === c.toLowerCase())) setS({ ...s, categories: [...s.categories, c] });
    setCat("");
  };
  return (
    <div className="max-w-[860px] space-y-4">
      <section className="card space-y-3 p-5">
        <h2 className="text-[14px] font-bold">{tr("Categorie")}</h2>
        <div className="flex flex-wrap items-center gap-1.5">
          {s.categories.map((c) => (
            <span key={c} className="inline-flex items-center gap-1 rounded-full bg-brand-soft py-1 pl-2.5 pr-1 text-[12.5px] font-semibold text-brand">
              {c}
              {!disabled && (
                <button type="button" aria-label={tr("Rimuovi {0}", [c])} onClick={() => setS({ ...s, categories: s.categories.filter((x) => x !== c) })} className="grid h-5 w-5 place-items-center rounded-full hover:bg-white">
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
          {!disabled && (
            <span className="inline-flex items-center gap-1">
              <input
                value={cat}
                onChange={(e) => setCat(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCat();
                  }
                }}
                placeholder={tr("+ Nuova categoria")}
                className="w-44 rounded-full border border-dashed border-[#c6ccd6] bg-white px-2.5 py-1 text-[12.5px] outline-none focus:border-brand"
              />
              {cat.trim() && (
                <button type="button" onClick={addCat} aria-label={tr("Aggiungi")} className="grid h-6 w-6 place-items-center rounded-full text-brand hover:bg-brand-soft">
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </span>
          )}
        </div>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="text-[14px] font-bold">{tr("Scala e comportamenti attesi di default")}</h2>
        {s.levels.map((label, i) => (
          <div key={i} className="grid items-start gap-2 sm:grid-cols-[34px_170px_1fr_auto]">
            <span className="mt-1.5 grid h-6 w-6 place-items-center rounded-full bg-brand-soft text-[11.5px] font-bold text-brand">{i + 1}</span>
            <input disabled={disabled} className={inputCls} value={label} onChange={(e) => setS({ ...s, levels: s.levels.map((x, j) => (j === i ? e.target.value : x)) })} />
            <textarea
              disabled={disabled}
              rows={2}
              className={`${inputCls} resize-y`}
              value={s.defaultBehaviours[i] ?? ""}
              onChange={(e) => setS({ ...s, defaultBehaviours: s.levels.map((_, j) => (j === i ? e.target.value : (s.defaultBehaviours[j] ?? ""))) })}
            />
            {!disabled && s.levels.length > 3 && i === s.levels.length - 1 ? (
              <Tooltip label={tr("Togli l'ultimo livello")}>
                <button type="button" aria-label={tr("Togli l'ultimo livello")} onClick={() => setS({ ...s, levels: s.levels.slice(0, -1), defaultBehaviours: s.defaultBehaviours.slice(0, s.levels.length - 1) })} className="mt-1 grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-red-50 hover:text-red-600">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
            ) : (
              <span className="w-8" />
            )}
          </div>
        ))}
        {!disabled && (
          <div className="flex flex-wrap items-center gap-3">
            {s.levels.length < 7 && (
              <button type="button" onClick={() => setS({ ...s, levels: [...s.levels, ""], defaultBehaviours: [...s.defaultBehaviours, ""] })} className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-brand hover:underline">
                <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi livello")}
              </button>
            )}
            <button type="button" onClick={() => setS({ ...s, levels: [...DEFAULT_SKILL_SETTINGS.levels], defaultBehaviours: [...DEFAULT_SKILL_SETTINGS.defaultBehaviours] })} className="text-[12.5px] font-semibold text-muted hover:text-ink">
              {tr("Ripristina la scala 1-5")}
            </button>
            <span className="text-[12px] text-muted">{tr("Segnaposto: {competenza}")}</span>
          </div>
        )}
      </section>

      {!disabled && (
        <div className="flex justify-end">
          <PrimaryButton disabled={!changed || s.levels.some((l) => !l.trim()) || !s.categories.length} onClick={() => onSave({ ...s, levels: s.levels.map((l) => l.trim()) })}>
            {tr("Salva")}
          </PrimaryButton>
        </div>
      )}
    </div>
  );
}
