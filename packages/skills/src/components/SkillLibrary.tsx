"use client";

import Link from "next/link";
import { useState } from "react";
import { Layers, Pencil, Plus, Search, Sparkles, Trash2, Users } from "lucide-react";
import { FilterMenu, GhostButton, Modal, PrimaryButton, Tooltip, fullName, inputCls, tr } from "@spark/core";
import { KIND_LABEL, expectedLevel, sampleSkills } from "../lib/skills";
import { useSkills } from "../store";

/** Competenze → Libreria competenze: the library, and per person the skills that apply with their expected level. */
export function SkillLibrary() {
  const { skills, settings, users, roles, hydrated, canManage, deleteSkill, addSkills, notify } = useSkills();
  const [view, setView] = useState<"libreria" | "persona">("libreria");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [scope, setScope] = useState("");
  const [person, setPerson] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  if (!hydrated) return <div className="card h-40 animate-pulse" />;

  const list = skills
    .filter((s) => (!q || `${s.name} ${s.description ?? ""}`.toLowerCase().includes(q.toLowerCase())) && (!category || s.category === category) && (!scope || (scope === "trasversale") === s.transversal))
    .sort((a, b) => a.category.localeCompare(b.category, "it") || a.name.localeCompare(b.name, "it"));
  const active = users.filter((u) => u.status === "attivo").sort((a, b) => fullName(a).localeCompare(fullName(b), "it"));
  const who = active.find((u) => u.id === person) ?? active[0];
  const target = skills.find((s) => s.id === confirm);
  const levelName = (n: number) => settings.levels[n - 1] ?? String(n);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{tr("Libreria competenze")}</h1>
        <div className="inline-flex rounded-lg bg-white p-1 shadow-[0_1px_2px_rgb(16_24_40/0.06)]" role="tablist">
          {(["libreria", "persona"] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold ${view === v ? "bg-brand text-white" : "text-muted hover:text-ink"}`}>
              {v === "libreria" ? tr("Competenze") : tr("Per persona")}
            </button>
          ))}
        </div>
        {canManage && (
          <div className="ml-auto flex gap-2">
            <Link href="/competenze/genera" className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-brand/50 px-3.5 py-2 text-[12.5px] font-bold text-brand hover:bg-brand-soft">
              <Sparkles className="h-3.5 w-3.5" /> {tr("Genera con AI")}
            </Link>
            <Link href="/competenze/modifica" className="btn-gradient inline-flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-tight text-white">
              <Plus className="h-3.5 w-3.5" /> {tr("Nuova competenza")}
            </Link>
          </div>
        )}
      </div>

      {view === "libreria" ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input className={`${inputCls} w-[240px] pl-8`} placeholder={tr("Cerca competenza…")} value={q} onChange={(e) => setQ(e.target.value)} />
            </span>
            <FilterMenu icon={<Layers className="h-3.5 w-3.5 text-[#7d8698]" />} label={tr("Categoria")} activeLabel={tr("Categoria")} value={category} onChange={setCategory} options={settings.categories.map((c) => ({ value: c, label: c }))} />
            <FilterMenu
              icon={<Users className="h-3.5 w-3.5 text-[#7d8698]" />}
              label={tr("Ambito")}
              activeLabel={tr("Ambito")}
              value={scope}
              onChange={setScope}
              options={[
                { value: "trasversale", label: "Trasversale" },
                { value: "assegnata", label: "Assegnata" },
              ]}
            />
            <span className="ml-auto text-[12px] text-muted">{tr("{0} competenze", [list.length])}</span>
          </div>
          {list.length === 0 ? (
            <div className="card px-5 py-12 text-center text-[13px] text-muted">
              {skills.length ? tr("Nessuna competenza con questi filtri") : tr("Nessuna competenza: creane una o generale con AI")}
              {!skills.length && canManage && (
                <button
                  type="button"
                  onClick={() => {
                    addSkills(sampleSkills(settings, roles));
                    notify(tr("Competenze di esempio caricate"));
                  }}
                  className="mx-auto mt-3 block text-[12.5px] font-semibold text-brand hover:underline"
                >
                  {tr("Carica competenze di esempio")}
                </button>
              )}
            </div>
          ) : (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[760px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
                    <th className="px-4 py-2.5">{tr("Competenza")}</th>
                    <th className="px-3 py-2.5">{tr("Categoria")}</th>
                    <th className="px-3 py-2.5">{tr("Assegnata a")}</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {list.map((s) => (
                    <tr key={s.id} className="border-b border-line last:border-0 align-top">
                      <td className="px-4 py-2.5">
                        <p className="font-semibold">
                          {s.name}
                          {s.source === "ai" && <Sparkles className="ml-1.5 inline h-3 w-3 text-brand" />}
                        </p>
                        {s.description && <p className="line-clamp-2 text-[12px] text-muted">{s.description}</p>}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="whitespace-nowrap rounded-full bg-[#eef1f5] px-2 py-[2px] text-[11.5px] font-semibold text-[#5b6476]">{s.category || "—"}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        {s.transversal ? (
                          <span className="text-[12.5px]">
                            {tr("Tutti")} · <b>{tr("livello {0}", [s.transversalLevel ?? 1])}</b>
                          </span>
                        ) : s.assignments.length ? (
                          <div className="flex flex-wrap gap-1">
                            {s.assignments.slice(0, 4).map((a, i) => (
                              <span key={i} className="whitespace-nowrap rounded-full bg-brand-soft px-2 py-[2px] text-[11.5px] font-semibold text-brand">
                                {a.kind === "utente" ? (() => { const u = users.find((x) => x.id === a.target); return u ? fullName(u) : a.target; })() : a.target} · {a.level}
                              </span>
                            ))}
                            {s.assignments.length > 4 && <span className="text-[11.5px] text-muted">+{s.assignments.length - 4}</span>}
                          </div>
                        ) : (
                          <span className="text-[12px] text-amber-700">{tr("Non assegnata")}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        {canManage && (
                          <>
                            <Tooltip label={tr("Modifica")}>
                              <Link href={`/competenze/modifica?id=${s.id}`} aria-label={tr("Modifica")} className="inline-grid h-8 w-8 place-items-center rounded-md align-middle text-muted hover:bg-brand-soft hover:text-brand">
                                <Pencil className="h-3.5 w-3.5" />
                              </Link>
                            </Tooltip>
                            <Tooltip label={tr("Elimina")}>
                              <button type="button" aria-label={tr("Elimina")} onClick={() => setConfirm(s.id)} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-red-50 hover:text-red-600">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <select className={`${inputCls} w-[320px]`} value={who?.id ?? ""} onChange={(e) => setPerson(e.target.value)} aria-label={tr("Persona")}>
            {active.map((u) => (
              <option key={u.id} value={u.id}>
                {fullName(u)} · {u.role}
              </option>
            ))}
          </select>
          {who && (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
                    <th className="px-4 py-2.5">{tr("Competenza")}</th>
                    <th className="px-3 py-2.5">{tr("Categoria")}</th>
                    <th className="px-3 py-2.5">{tr("Livello atteso")}</th>
                    <th className="px-3 py-2.5">{tr("Comportamento atteso")}</th>
                    <th className="px-4 py-2.5">{tr("Da")}</th>
                  </tr>
                </thead>
                <tbody>
                  {skills
                    .map((s) => ({ s, e: expectedLevel(s, who) }))
                    .filter((x) => x.e)
                    .sort((a, b) => a.s.category.localeCompare(b.s.category, "it") || a.s.name.localeCompare(b.s.name, "it"))
                    .map(({ s, e }) => (
                      <tr key={s.id} className="border-b border-line last:border-0 align-top">
                        <td className="px-4 py-2.5 font-semibold">{s.name}</td>
                        <td className="px-3 py-2.5 text-muted">{s.category}</td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <LevelDots level={e!.level} max={settings.levels.length} /> <span className="ml-1 text-[12px] font-semibold">{levelName(e!.level)}</span>
                        </td>
                        <td className="px-3 py-2.5 text-[12.5px]">{s.behaviours[e!.level - 1]}</td>
                        <td className="px-4 py-2.5 text-[12px] text-muted">{e!.via === "trasversale" ? tr("Trasversale") : tr(KIND_LABEL[e!.via])}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {!skills.some((s) => expectedLevel(s, who)) && <p className="px-4 py-8 text-center text-[12.5px] text-muted">{tr("Nessuna competenza assegnata a questa persona")}</p>}
            </div>
          )}
        </div>
      )}

      {target && (
        <Modal
          title={tr("Eliminare {0}?", [target.name])}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <GhostButton onClick={() => setConfirm(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  deleteSkill(target.id);
                  setConfirm(null);
                  notify(tr("Competenza eliminata"));
                }}
              >
                {tr("Elimina")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{tr("La competenza esce dalla libreria e dalle assegnazioni.")}</p>
        </Modal>
      )}
    </div>
  );
}

export function LevelDots({ level, max }: { level: number; max: number }) {
  return (
    <span className="inline-flex gap-0.5 align-middle" aria-label={`${level}/${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`h-2 w-2 rounded-full ${i < level ? "bg-brand" : "bg-[#dfe3ea]"}`} />
      ))}
    </span>
  );
}
