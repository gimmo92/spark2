"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ChevronDown, Loader2, Plus, Sparkles } from "lucide-react";
import { MultiSelect, PrimaryButton, inputCls, tr } from "@spark/core";
import { uid, today, type Skill } from "../lib/skills";
import { useSkills } from "../store";
import { LevelDots } from "./SkillLibrary";

type Proposal = Omit<Skill, "id" | "updatedAt" | "source">;

const ERRORS: Record<string, string> = {
  ai_config: "Servizio AI non configurato",
  rate: "Troppe richieste: riprova tra un minuto",
  forbidden: "Non hai accesso a questa funzione",
};

/** Competenze → Genera con AI: skills proposed for some roles and categories, reviewed before they enter the library. */
export function SkillGenerate() {
  const { skills, settings, roles, hydrated, canManage, addSkills, notify } = useSkills();
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [per, setPer] = useState(4);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<Proposal[] | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<number | null>(null);
  if (!hydrated) return <div className="card h-40 animate-pulse" />;
  if (!canManage) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Non hai accesso a questa pagina")}</div>;

  const customRoles = typed.split(",").map((r) => r.trim()).filter(Boolean);
  const allRoles = [...new Set([...picked, ...customRoles])];
  const cats = categories.length ? categories : settings.categories;
  const exists = (name: string) => skills.some((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase());

  const generate = async () => {
    setLoading(true);
    setResults(null);
    const r = await fetch("/api/skills/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roles: allRoles, categories: cats, perCategory: per, levels: settings.levels, existing: skills.map((s) => s.name) }),
    }).catch(() => null);
    const body = (await r?.json().catch(() => ({}))) as { skills?: Proposal[]; error?: string };
    setLoading(false);
    if (!r?.ok || !body.skills) return notify(tr(ERRORS[body.error ?? ""] ?? "Generazione non riuscita"));
    setResults(body.skills);
    setChosen(new Set());
  };

  /** Adds the chosen proposals (or just `only`) to the library and takes them off the list. */
  const add = (only?: number) => {
    if (!results) return;
    const pick = only != null ? new Set([only]) : chosen;
    const list = results.filter((_, i) => pick.has(i)).map((p): Skill => ({ ...p, id: uid("sk"), source: "ai", updatedAt: today() }));
    addSkills(list);
    notify(list.length === 1 ? tr("{0} aggiunta alla libreria", [list[0].name]) : tr("Aggiunte {0} competenze alla libreria", [list.length]));
    setResults(results.filter((_, i) => !pick.has(i)));
    setChosen(new Set());
    setOpen(null);
  };

  return (
    <div className="space-y-4">
      <Link href="/competenze" className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> {tr("Libreria competenze")}
      </Link>
      <h1 className="text-[18px] font-bold">{tr("Genera competenze con AI")}</h1>
      <section className="card grid gap-4 p-5 sm:grid-cols-2">
        <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Ruoli")}</p>
          <MultiSelect options={roles.map((r) => ({ value: r, label: r }))} value={picked} onChange={setPicked} placeholder={tr("Ruoli dell'azienda")} searchPlaceholder={tr("Cerca ruolo…")} />
          <input className={`${inputCls} mt-2`} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={tr("Altri ruoli, separati da virgola")} />
        </div>
        <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Categorie")}</p>
          <MultiSelect options={settings.categories.map((c) => ({ value: c, label: c }))} value={categories} onChange={setCategories} placeholder={tr("Tutte le categorie")} searchPlaceholder={tr("Cerca categoria…")} allLabel={tr("Seleziona tutte")} />
          <div className="mt-2 flex items-center gap-2 text-[12.5px]">
            <span className="text-muted">{tr("Competenze per categoria")}</span>
            <input type="number" min={1} max={8} className={`${inputCls} w-[70px] text-right`} value={per} onChange={(e) => setPer(Math.min(8, Math.max(1, Number(e.target.value) || 1)))} />
          </div>
        </div>
        <div className="flex items-center justify-end gap-3 sm:col-span-2">
          <span className="text-[12px] text-muted">{tr("Scala: {0}", [settings.levels.map((l, i) => `${i + 1} ${l}`).join(" · ")])}</span>
          <PrimaryButton disabled={loading || !allRoles.length} onClick={() => void generate()} className="inline-flex items-center gap-1.5">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} {loading ? tr("Generazione…") : tr("Genera")}
          </PrimaryButton>
        </div>
      </section>

      {loading && <div className="card h-40 animate-pulse" />}
      {results && (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
            <p className="text-[13.5px] font-bold">{tr("{0} competenze proposte", [results.length])}</p>
            <button type="button" onClick={() => setChosen(chosen.size === results.length ? new Set() : new Set(results.map((_, i) => i)))} className="text-[12px] font-semibold text-brand hover:underline">
              {chosen.size === results.length ? tr("Deseleziona tutte") : tr("Seleziona tutte")}
            </button>
            <PrimaryButton disabled={!chosen.size} onClick={() => add()} className="ml-auto inline-flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi alla libreria ({0})", [chosen.size])}
            </PrimaryButton>
          </div>
          <ul>
            {results.map((p, i) => (
              <li key={i} className="border-b border-line last:border-0">
                <div className="flex items-start gap-3 px-4 py-2.5">
                  <input
                    type="checkbox"
                    aria-label={p.name}
                    className="mt-1 h-4 w-4 accent-brand"
                    checked={chosen.has(i)}
                    onChange={() => setChosen((c) => {
                      const n = new Set(c);
                      if (n.has(i)) n.delete(i);
                      else n.add(i);
                      return n;
                    })}
                  />
                  <button type="button" onClick={() => setOpen(open === i ? null : i)} className="min-w-0 flex-1 text-left">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold">{p.name}</span>
                      <span className="rounded-full bg-[#eef1f5] px-2 py-[1px] text-[11px] font-semibold text-[#5b6476]">{p.category}</span>
                      {exists(p.name) && <span className="text-[11.5px] font-semibold text-amber-700">{tr("già in libreria")}</span>}
                      <ChevronDown className={`h-3.5 w-3.5 text-muted transition-transform ${open === i ? "rotate-180" : ""}`} />
                    </span>
                    <span className="block text-[12px] text-muted">{p.description}</span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {p.transversal ? (
                        <span className="rounded-full bg-brand-soft px-2 py-[1px] text-[11px] font-semibold text-brand">{tr("Trasversale · livello {0}", [p.transversalLevel ?? 1])}</span>
                      ) : (
                        p.assignments.map((a) => (
                          <span key={a.target} className="rounded-full bg-brand-soft px-2 py-[1px] text-[11px] font-semibold text-brand">
                            {a.target} · {a.level}
                          </span>
                        ))
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => add(i)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2.5 py-1 text-[12px] font-semibold text-brand hover:border-brand hover:bg-brand-soft"
                  >
                    <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi")}
                  </button>
                </div>
                {open === i && (
                  <ol className="space-y-1.5 bg-canvas/60 px-11 py-3">
                    {p.behaviours.map((b, j) => (
                      <li key={j} className="flex gap-3 text-[12.5px]">
                        <span className="w-[120px] shrink-0">
                          <LevelDots level={j + 1} max={settings.levels.length} /> <span className="ml-1 font-semibold">{settings.levels[j]}</span>
                        </span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
