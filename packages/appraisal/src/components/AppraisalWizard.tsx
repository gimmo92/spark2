"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { GhostButton, Modal, MultiSelect, PrimaryButton, Switch, Tooltip, fullName, inputCls, tr, useCollection, useSparkConfig, type User } from "@spark/core";
import {
  BEHAVIOUR_LIBRARY,
  DIRECTIONS,
  SECTION_LIBRARY,
  defaultNetwork,
  directionLabel,
  fillTemplate,
  itDate,
  newAppraisal,
  today,
  uid,
  type Appraisal,
  type Direction,
  type Reviewer,
  type Section,
  type SectionKind,
} from "../lib/appraisal";
import { useAppraisal } from "../store";
import type { LinkedSkill } from "../lib/skillLink";
import { Block, DirectionPill } from "./ui";

const STEPS = ["Titolo e descrizione", "Tipologia", "Utenti", "Competenze", "Sezioni aggiuntive", "Notifiche", "Riepilogo"];
const KINDS: { value: SectionKind; label: string }[] = [
  { value: "text", label: "Testo libero" },
  { value: "yesno", label: "Sì / No + commento" },
  { value: "choice", label: "Scelta" },
];

/** Route entry: /valutazioni/crea (new) or /valutazioni/crea?id=… (edit). */
export function AppraisalWizardPage() {
  const id = useSearchParams().get("id");
  const { appraisals, hydrated, canManage } = useAppraisal();
  if (!hydrated) return <div className="card h-40 animate-pulse" />;
  if (!canManage) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Non hai accesso a questa pagina")}</div>;
  const existing = id ? appraisals.find((a) => a.id === id) : undefined;
  if (id && !existing) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Valutazione non trovata")}</div>;
  return <Wizard key={id ?? "new"} initial={existing} />;
}

function Wizard({ initial }: { initial?: Appraisal }) {
  const router = useRouter();
  const { users, saveAppraisal, sendNotice, notify } = useAppraisal();
  const [a, setA] = useState<Appraisal>(() => initial ?? newAppraisal());
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const set = (p: Partial<Appraisal>) => setA((x) => ({ ...x, ...p }));
  // the skills of the Competenze library (module on) are what the appraisal rates
  const { modules } = useSparkConfig();
  const [library] = useCollection<LinkedSkill>("skills");
  const skillsOn = modules.some((m) => m.id === "skills");
  const fromSkill = (s: LinkedSkill) => ({ id: `bh-${s.id}`, skillId: s.id, name: s.name, description: s.description, weight: 1, levels: s.behaviours });
  const active = users.filter((u) => u.status === "attivo");
  const byId = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  /** Network of each selected person: kept when already set, else the default from the org chart. */
  const withNetwork = (next: Appraisal, reset = false): Appraisal => ({
    ...next,
    network: Object.fromEntries(
      next.evaluateeIds.map((id) => {
        const p = byId.get(id);
        const own = !reset ? next.network[id] : undefined;
        return [id, own ?? (p ? defaultNetwork(p, users, next.directions, next.maxPeers) : [])];
      }),
    ),
  });

  const errors: Record<number, string> = {};
  if (!a.title.trim()) errors[0] = tr("Inserisci il titolo");
  else if (!a.startDate || !a.endDate || a.endDate < a.startDate) errors[0] = tr("Controlla le date");
  if (!a.directions.length) errors[1] = tr("Scegli almeno una tipologia");
  else if (a.weighted && !a.directions.some((d) => (a.directionWeights[d] ?? 0) > 0)) errors[1] = tr("Dai un peso ad almeno una tipologia");
  if (!a.evaluateeIds.length) errors[2] = tr("Seleziona le persone da valutare");
  if (!a.behaviours.length || a.behaviours.some((b) => !b.name.trim())) errors[3] = tr("Aggiungi le competenze da valutare");
  if (a.sections.some((s) => !s.title.trim() || !s.directions.length)) errors[4] = tr("Ogni sezione ha un titolo e almeno una tipologia");
  const firstError = Object.keys(errors).map(Number)[0];

  const save = async (activate: boolean) => {
    if (firstError != null) {
      setStep(firstError);
      notify(errors[firstError]);
      return;
    }
    const next: Appraisal = { ...withNetwork(a), title: a.title.trim(), status: activate ? "attiva" : a.status };
    saveAppraisal(next);
    if (activate && a.status !== "attiva") {
      notify(tr("Valutazione avviata"));
      // the start email goes now if the appraisal starts today (otherwise the daily job sends it on the start date)
      if (next.notifications.start.enabled && next.startDate <= today()) {
        await new Promise((r) => setTimeout(r, 900)); // the forms reach the database first
        await sendNotice(next, "start");
      }
    } else notify(tr("Valutazione salvata"));
    router.push(activate ? `/valutazioni/avanzamento?id=${next.id}` : "/valutazioni");
  };

  return (
    <div className="mx-auto max-w-[980px] space-y-4 pb-16">
      <Link href="/valutazioni" className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> {tr("Lista valutazioni")}
      </Link>
      <h1 className="text-[18px] font-bold">{initial ? tr("Modifica valutazione") : tr("Nuova valutazione")}</h1>

      {/* stepper */}
      <ol className="card flex flex-wrap gap-1 p-2">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              onClick={() => setStep(i)}
              className={`inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold ${i === step ? "bg-brand-soft text-brand" : "text-muted hover:text-ink"}`}
            >
              <span className={`grid h-5 w-5 place-items-center rounded-full text-[11px] ${errors[i] ? "bg-amber-100 text-amber-700" : i < step ? "bg-emerald-100 text-emerald-700" : i === step ? "bg-brand text-white" : "bg-[#eef1f5]"}`}>
                {i < step && !errors[i] ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              {tr(s)}
            </button>
          </li>
        ))}
      </ol>

      <section className="card space-y-4 p-5">
        <h2 className="text-[14px] font-bold">{tr(STEPS[step])}</h2>

        {step === 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Block label={tr("Titolo")} className="sm:col-span-2">
              <input className={inputCls} value={a.title} onChange={(e) => set({ title: e.target.value })} placeholder={tr("es. Valutazione comportamenti 2026")} />
            </Block>
            <Block label={tr("Descrizione (facoltativa)")} className="sm:col-span-2">
              <textarea rows={2} className={`${inputCls} resize-none`} value={a.description ?? ""} onChange={(e) => set({ description: e.target.value })} />
            </Block>
            <Block label={tr("Data inizio")}>
              <input type="date" className={inputCls} value={a.startDate} onChange={(e) => set({ startDate: e.target.value })} />
            </Block>
            <Block label={tr("Data fine")}>
              <input type="date" className={inputCls} value={a.endDate} onChange={(e) => set({ endDate: e.target.value })} />
            </Block>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-4">
              {DIRECTIONS.map((d) => {
                const on = a.directions.includes(d.value);
                return (
                  <button
                    key={d.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setA((x) => {
                        const directions = on ? x.directions.filter((y) => y !== d.value) : [...x.directions, d.value];
                        return withNetwork({ ...x, directions }, true);
                      })
                    }
                    className={`rounded-xl border-2 px-4 py-4 text-left transition-colors ${on ? "border-brand bg-brand-soft" : "border-line bg-white hover:border-[#c6ccd6]"}`}
                  >
                    <span className="flex items-center justify-between">
                      <span className={`text-[14px] font-bold ${on ? "text-brand" : ""}`}>{tr(d.label)}</span>
                      {on && <Check className="h-4 w-4 text-brand" />}
                    </span>
                    <span className="mt-1 block text-[12px] text-muted">{tr(d.hint)}</span>
                  </button>
                );
              })}
            </div>
            {a.directions.length > 0 && (
              <>
              {a.directions.length > 1 && (
                <label className="flex items-center gap-3">
                  <Switch checked={!!a.sequential} onChange={(v) => set({ sequential: v })} label={tr("Compilazione in sequenza")} />
                  <span>
                    <span className="block text-[13px] font-semibold">{tr("Compilazione in sequenza")}</span>
                    <span className="block text-[12px] text-muted">{tr("Ogni tipologia si apre quando quelle prima sono completate per la stessa persona.")}</span>
                  </span>
                </label>
              )}
              {a.directions.length > 1 && (
                <label className="flex items-center gap-3">
                  <Switch checked={!!a.weighted} onChange={(v) => set({ weighted: v })} label={tr("Pesi diversi per tipologia")} />
                  <span className="text-[13px] font-semibold">{tr("Pesi diversi per tipologia")}</span>
                </label>
              )}
              <table className="w-full max-w-[720px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
                    <th className="w-[44px] py-2">{tr("Ordine")}</th>
                    <th className="py-2">{tr("Tipologia")}</th>
                    {a.weighted && <th className="py-2">{tr("Peso nel punteggio")}</th>}
                    <th className="py-2">{tr("Anonima")}</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {a.directions.map((v) => DIRECTIONS.find((d) => d.value === v)!).map((d, i) => (
                    <tr key={d.value} className="border-b border-line last:border-0">
                      <td className="py-2">
                        <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-[11.5px] font-bold text-white">{i + 1}</span>
                      </td>
                      <td className="py-2">
                        <DirectionPill direction={d.value} />
                      </td>
                      {a.weighted && (
                      <td className="py-2">
                        <span className="relative inline-block w-[90px]">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            className={`${inputCls} pr-7 text-right tabular-nums`}
                            value={a.directionWeights[d.value] ?? 0}
                            onChange={(e) => set({ directionWeights: { ...a.directionWeights, [d.value]: Math.max(0, Number(e.target.value) || 0) } })}
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-muted">%</span>
                        </span>
                      </td>
                      )}
                      <td className="py-2">
                        <Switch checked={!!a.anonymous[d.value]} onChange={(v) => set({ anonymous: { ...a.anonymous, [d.value]: v } })} label={tr("Anonima")} />
                      </td>
                      <td className="py-2 text-right">
                        <span className="inline-flex">
                          <OrderButtons
                            onUp={i > 0 ? () => set({ directions: move(a.directions, i, -1) }) : undefined}
                            onDown={i < a.directions.length - 1 ? () => set({ directions: move(a.directions, i, 1) }) : undefined}
                          />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </>
            )}
            {(() => {
              const total = a.directions.reduce((s, d) => s + (a.directionWeights[d] ?? 0), 0);
              return a.weighted && total !== 100 && total > 0 ? <p className="text-[12px] text-muted">{tr("I pesi sommano {0}%: il punteggio li riporta a 100.", [total])}</p> : null;
            })()}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <Block label={tr("Persone valutate")}>
                <MultiSelect
                  options={active.map((u) => ({ value: u.id, label: fullName(u), hint: [u.role, u.team].filter(Boolean).join(" · "), group: u.team || undefined }))}
                  value={a.evaluateeIds}
                  onChange={(ids) => setA((x) => withNetwork({ ...x, evaluateeIds: ids }))}
                  placeholder={tr("Seleziona le persone")}
                  searchPlaceholder={tr("Cerca per nome, ruolo o team…")}
                  allLabel={tr("Seleziona tutte")}
                />
              </Block>
              {a.directions.includes("peer") && (
                <Block label={tr("Colleghi per persona")}>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    className={inputCls}
                    value={a.maxPeers}
                    onChange={(e) => setA((x) => withNetwork({ ...x, maxPeers: Math.min(10, Math.max(1, Number(e.target.value) || 1)) }, true))}
                  />
                </Block>
              )}
            </div>
            {a.evaluateeIds.length > 0 && (
              <>
                <div className="flex flex-wrap items-center gap-3 text-[12px] text-muted">
                  <span>
                    {tr("{0} persone · {1} valutatori · {2} schede", [
                      a.evaluateeIds.length,
                      new Set(a.evaluateeIds.flatMap((id) => (a.network[id] ?? []).map((r) => r.reviewerId))).size,
                      a.evaluateeIds.reduce((s, id) => s + (a.network[id]?.length ?? 0), 0),
                    ])}
                  </span>
                  <button type="button" onClick={() => setA((x) => withNetwork(x, true))} className="font-semibold text-brand hover:underline">
                    {tr("Ricalcola la rete dall'organigramma")}
                  </button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {a.evaluateeIds.map((id) => {
                    const p = byId.get(id);
                    const net = a.network[id] ?? [];
                    return (
                      <div key={id} className="rounded-xl border border-line px-3 py-2.5">
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-semibold">{p ? fullName(p) : id}</p>
                            <p className="truncate text-[11.5px] text-muted">{p?.role}</p>
                          </div>
                          <Tooltip label={tr("Modifica valutatori")}>
                            <button type="button" aria-label={tr("Modifica valutatori")} onClick={() => setEditing(id)} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-brand-soft hover:text-brand">
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          </Tooltip>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {a.directions.map((d) => {
                            const n = net.filter((r) => r.direction === d).length;
                            return (
                              <span key={d} className={n ? "" : "opacity-50"}>
                                <DirectionPill direction={d}>{d !== "self" && <span className="tabular-nums">{n}</span>}</DirectionPill>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            {editing && (
              <NetworkModal
                person={byId.get(editing)}
                users={active}
                directions={a.directions}
                value={a.network[editing] ?? []}
                onClose={() => setEditing(null)}
                onSave={(net) => {
                  set({ network: { ...a.network, [editing]: net } });
                  setEditing(null);
                }}
              />
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            {skillsOn && (
              <Block label={tr("Dalla libreria competenze")}>
                {library.length ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-[320px] flex-1">
                      <MultiSelect
                        options={[...library].sort((x, y) => x.category.localeCompare(y.category, "it") || x.name.localeCompare(y.name, "it")).map((s) => ({ value: s.id, label: s.name, group: s.category, hint: s.transversal ? tr("Trasversale") : undefined }))}
                        value={a.behaviours.filter((b) => b.skillId).map((b) => b.skillId!)}
                        onChange={(ids) =>
                          set({
                            behaviours: [
                              ...a.behaviours.filter((b) => !b.skillId || ids.includes(b.skillId)),
                              ...library.filter((s) => ids.includes(s.id) && !a.behaviours.some((b) => b.skillId === s.id)).map(fromSkill),
                            ],
                          })
                        }
                        placeholder={tr("Scegli le competenze da valutare")}
                        searchPlaceholder={tr("Cerca competenza…")}
                        allLabel={tr("Seleziona tutte")}
                      />
                    </div>
                    {a.evaluateeIds.length > 0 && (
                      <GhostButton
                        className="!px-3"
                        onClick={() => {
                          // skills that apply to at least one person evaluated (assigned to them, their role or team, or transversal)
                          const people = a.evaluateeIds.map((id) => byId.get(id)).filter((u): u is User => !!u);
                          const fit = library.filter((s) => s.transversal || s.assignments?.some((x) => people.some((p) => (x.kind === "utente" ? p.id : x.kind === "ruolo" ? p.role : p.team) === x.target)));
                          set({ behaviours: [...a.behaviours, ...fit.filter((s) => !a.behaviours.some((b) => b.skillId === s.id)).map(fromSkill)] });
                        }}
                      >
                        {tr("Aggiungi quelle assegnate alle persone valutate")}
                      </GhostButton>
                    )}
                  </div>
                ) : (
                  <p className="text-[12.5px] text-muted">
                    {tr("La libreria è vuota.")}{" "}
                    <Link href="/competenze" className="font-semibold text-brand hover:underline">
                      {tr("Vai alla libreria competenze")}
                    </Link>
                  </p>
                )}
              </Block>
            )}
            <div className="space-y-2">
              {a.behaviours.map((b, i) => (
                <div key={b.id} className="grid items-start gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1fr_1.6fr_90px_auto]">
                  <input className={inputCls} value={b.name} placeholder={tr("Comportamento")} onChange={(e) => set({ behaviours: a.behaviours.map((x) => (x.id === b.id ? { ...x, name: e.target.value } : x)) })} />
                  <input className={inputCls} value={b.description ?? ""} placeholder={tr("Descrizione")} onChange={(e) => set({ behaviours: a.behaviours.map((x) => (x.id === b.id ? { ...x, description: e.target.value } : x)) })} />
                  <Tooltip label={tr("Peso nel punteggio")} className="block">
                    <input
                      type="number"
                      min={1}
                      aria-label={tr("Peso nel punteggio")}
                      className={`${inputCls} text-right tabular-nums`}
                      value={b.weight}
                      onChange={(e) => set({ behaviours: a.behaviours.map((x) => (x.id === b.id ? { ...x, weight: Math.max(1, Number(e.target.value) || 1) } : x)) })}
                    />
                  </Tooltip>
                  <div className="flex">
                    <RowActions
                      onUp={i > 0 ? () => set({ behaviours: move(a.behaviours, i, -1) }) : undefined}
                      onDown={i < a.behaviours.length - 1 ? () => set({ behaviours: move(a.behaviours, i, 1) }) : undefined}
                      onRemove={() => set({ behaviours: a.behaviours.filter((x) => x.id !== b.id) })}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <GhostButton onClick={() => set({ behaviours: [...a.behaviours, { id: uid("bh"), name: "", weight: 1 }] })} className="!px-3 inline-flex items-center gap-1.5 border border-dashed border-brand/50 !text-brand">
                <Plus className="h-3.5 w-3.5" /> {tr("Competenza solo per questa valutazione")}
              </GhostButton>
              {!skillsOn && BEHAVIOUR_LIBRARY.filter((l) => !a.behaviours.some((b) => b.name === l.name)).map((l) => (
                <button
                  key={l.name}
                  type="button"
                  onClick={() => set({ behaviours: [...a.behaviours, { ...l, id: uid("bh") }] })}
                  className="inline-flex items-center gap-1 rounded-full border border-[#dfe3ea] bg-white px-2.5 py-1 text-[12px] font-semibold text-muted hover:border-brand hover:text-brand"
                >
                  <Plus className="h-3 w-3" /> {tr(l.name)}
                </button>
              ))}
            </div>
            <Block label={tr("Scala di valutazione")}>
              <div className="flex flex-wrap items-center gap-2">
                {a.scale.map((s, i) => (
                  <span key={i} className="inline-flex items-center gap-1.5">
                    <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-soft text-[11px] font-bold text-brand">{i + 1}</span>
                    <input className={`${inputCls} w-[140px]`} value={s} onChange={(e) => set({ scale: a.scale.map((x, j) => (j === i ? e.target.value : x)) })} />
                  </span>
                ))}
                {a.scale.length > 3 && (
                  <Tooltip label={tr("Togli l'ultimo punto")}>
                    <button type="button" aria-label={tr("Togli l'ultimo punto")} onClick={() => set({ scale: a.scale.slice(0, -1) })} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-red-50 hover:text-red-600">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                )}
                {a.scale.length < 10 && (
                  <Tooltip label={tr("Aggiungi un punto")}>
                    <button type="button" aria-label={tr("Aggiungi un punto")} onClick={() => set({ scale: [...a.scale, ""] })} className="grid h-7 w-7 place-items-center rounded-md text-brand hover:bg-brand-soft">
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                )}
              </div>
            </Block>
            <label className="flex items-center gap-3">
              <Switch checked={a.commentsRequired} onChange={(v) => set({ commentsRequired: v })} label={tr("Commento obbligatorio su ogni comportamento")} />
              <span className="text-[13px] font-semibold">{tr("Commento obbligatorio su ogni comportamento")}</span>
            </label>
          </div>
        )}

        {step === 4 && (
          <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Modelli disponibili")}</p>
              {SECTION_LIBRARY.filter((l) => !a.sections.some((s) => s.title === l.title)).map((l) => (
                <button
                  key={l.title}
                  type="button"
                  onClick={() => set({ sections: [...a.sections, { ...l, id: uid("sec"), directions: l.directions.filter((d) => a.directions.includes(d)).length ? l.directions.filter((d) => a.directions.includes(d)) : a.directions }] })}
                  className="flex w-full items-center justify-between rounded-xl border border-line px-3 py-2.5 text-left hover:border-brand"
                >
                  <span className="text-[13px] font-semibold">{tr(l.title)}</span>
                  <span className="flex items-center gap-2 text-[11.5px] text-muted">
                    {tr(KINDS.find((k) => k.value === l.kind)!.label)}
                    <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-white">
                      <Plus className="h-3.5 w-3.5" />
                    </span>
                  </span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => set({ sections: [...a.sections, { id: uid("sec"), title: "", kind: "text", directions: [...a.directions] }] })}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand/50 px-3 py-2.5 text-[12.5px] font-bold text-brand hover:bg-brand-soft"
              >
                <Plus className="h-3.5 w-3.5" /> {tr("Sezione personalizzata")}
              </button>
            </div>
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Ordine in compilazione")}</p>
              <div className="rounded-xl border border-line bg-canvas px-3 py-2.5 text-[13px] font-semibold">{tr("Valutazione dei comportamenti")}</div>
              {a.sections.length === 0 && <p className="text-[12.5px] text-muted">{tr("Nessuna sezione aggiuntiva")}</p>}
              {a.sections.map((s, i) => (
                <SectionRow
                  key={s.id}
                  section={s}
                  directions={a.directions}
                  onChange={(p) => set({ sections: a.sections.map((x) => (x.id === s.id ? { ...x, ...p } : x)) })}
                  onUp={i > 0 ? () => set({ sections: move(a.sections, i, -1) }) : undefined}
                  onDown={i < a.sections.length - 1 ? () => set({ sections: move(a.sections, i, 1) }) : undefined}
                  onRemove={() => set({ sections: a.sections.filter((x) => x.id !== s.id) })}
                />
              ))}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-5">
            <NoticeEditor
              title={tr("Email di inizio")}
              when={tr("Parte alla data di inizio ({0}) a tutti i valutatori.", [itDate(a.startDate)])}
              value={a.notifications.start}
              onChange={(start) => set({ notifications: { ...a.notifications, start: { ...a.notifications.start, ...start } } })}
              sample={a}
            />
            <NoticeEditor
              title={tr("Solleciti")}
              when={
                <span className="inline-flex items-center gap-1.5">
                  {tr("Ogni")}
                  <input
                    type="number"
                    min={1}
                    max={60}
                    className={`${inputCls} w-[64px] !py-1 text-right`}
                    value={a.notifications.reminder.everyDays}
                    onChange={(e) => set({ notifications: { ...a.notifications, reminder: { ...a.notifications.reminder, everyDays: Math.min(60, Math.max(1, Number(e.target.value) || 1)) } } })}
                  />
                  {tr("giorni, fino al {0}, a chi ha ancora schede da compilare.", [itDate(a.endDate)])}
                </span>
              }
              value={a.notifications.reminder}
              onChange={(reminder) => set({ notifications: { ...a.notifications, reminder: { ...a.notifications.reminder, ...reminder } } })}
              sample={a}
            />
            <p className="text-[11.5px] text-muted">{tr("Segnaposto: {nome}, {valutazione}, {scadenza}, {da_compilare}")}</p>
          </div>
        )}

        {step === 6 && (
          <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-[180px_1fr]">
            <dt className="font-semibold text-muted">{tr("Titolo")}</dt>
            <dd>{a.title || "—"}</dd>
            <dt className="font-semibold text-muted">{tr("Periodo")}</dt>
            <dd>
              {itDate(a.startDate)} → {itDate(a.endDate)}
            </dd>
            <dt className="font-semibold text-muted">{tr("Tipologie")}</dt>
            <dd className="flex flex-wrap items-center gap-1.5">
              {a.sequential && <span className="text-[12px] text-muted">{tr("in sequenza:")}</span>}
              {a.directions.map((d) => (
                <DirectionPill key={d} direction={d}>
                  {a.weighted && <span className="tabular-nums">{a.directionWeights[d] ?? 0}%</span>}
                  {a.anonymous[d] && <span>· {tr("anonima")}</span>}
                </DirectionPill>
              ))}
            </dd>
            <dt className="font-semibold text-muted">{tr("Persone valutate")}</dt>
            <dd>{tr("{0} persone · {1} schede da compilare", [a.evaluateeIds.length, a.evaluateeIds.reduce((s, id) => s + (a.network[id]?.length ?? 0), 0)])}</dd>
            <dt className="font-semibold text-muted">{tr("Competenze")}</dt>
            <dd>{a.behaviours.map((b) => b.name).join(", ") || "—"}</dd>
            <dt className="font-semibold text-muted">{tr("Scala")}</dt>
            <dd>{a.scale.map((s, i) => `${i + 1} ${s}`).join(" · ")}</dd>
            <dt className="font-semibold text-muted">{tr("Sezioni aggiuntive")}</dt>
            <dd>{a.sections.map((s) => s.title).join(", ") || "—"}</dd>
            <dt className="font-semibold text-muted">{tr("Notifiche")}</dt>
            <dd>
              {[a.notifications.start.enabled && tr("email di inizio"), a.notifications.reminder.enabled && tr("solleciti ogni {0} giorni", [a.notifications.reminder.everyDays])].filter(Boolean).join(" · ") || tr("nessuna")}
            </dd>
            {firstError != null && (
              <>
                <dt />
                <dd className="font-semibold text-amber-700">{errors[firstError]}</dd>
              </>
            )}
          </dl>
        )}
      </section>

      <div className="flex items-center justify-between">
        <GhostButton onClick={() => (step ? setStep(step - 1) : router.push("/valutazioni"))}>{step ? tr("Indietro") : tr("Annulla")}</GhostButton>
        <div className="flex gap-2">
          {step < STEPS.length - 1 ? (
            <PrimaryButton onClick={() => setStep(step + 1)}>{tr("Avanti")}</PrimaryButton>
          ) : (
            <>
              {a.status === "bozza" && <GhostButton onClick={() => void save(false)}>{tr("Salva bozza")}</GhostButton>}
              <PrimaryButton onClick={() => void save(true)}>{a.status === "bozza" ? tr("Avvia valutazione") : tr("Salva modifiche")}</PrimaryButton>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function move<T>(list: T[], i: number, d: -1 | 1) {
  const next = [...list];
  [next[i], next[i + d]] = [next[i + d], next[i]];
  return next;
}

function OrderButtons({ onUp, onDown }: { onUp?: () => void; onDown?: () => void }) {
  const btn = "grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink disabled:opacity-30";
  return (
    <>
      <Tooltip label={tr("Sposta su")}>
        <button type="button" aria-label={tr("Sposta su")} disabled={!onUp} onClick={onUp} className={btn}>
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
      </Tooltip>
      <Tooltip label={tr("Sposta giù")}>
        <button type="button" aria-label={tr("Sposta giù")} disabled={!onDown} onClick={onDown} className={btn}>
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
      </Tooltip>
    </>
  );
}

function RowActions({ onUp, onDown, onRemove }: { onUp?: () => void; onDown?: () => void; onRemove: () => void }) {
  return (
    <>
      <OrderButtons onUp={onUp} onDown={onDown} />
      <Tooltip label={tr("Rimuovi")}>
        <button type="button" aria-label={tr("Rimuovi")} onClick={onRemove} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-red-50 hover:text-red-600">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </Tooltip>
    </>
  );
}

function SectionRow({
  section: s,
  directions,
  onChange,
  onUp,
  onDown,
  onRemove,
}: {
  section: Section;
  directions: Direction[];
  onChange: (p: Partial<Section>) => void;
  onUp?: () => void;
  onDown?: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="space-y-2 rounded-xl border border-line px-3 py-2.5">
      <div className="flex items-center gap-2">
        <input className={`${inputCls} flex-1 font-semibold`} value={s.title} placeholder={tr("Titolo della sezione")} onChange={(e) => onChange({ title: e.target.value })} />
        <select className={`${inputCls} w-[170px]`} value={s.kind} disabled={s.potential} onChange={(e) => onChange({ kind: e.target.value as SectionKind, options: e.target.value === "choice" ? (s.options ?? ["", ""]) : undefined })}>
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {tr(k.label)}
            </option>
          ))}
        </select>
        <RowActions onUp={onUp} onDown={onDown} onRemove={onRemove} />
      </div>
      {s.kind === "choice" && !s.potential && (
        <input
          className={inputCls}
          value={(s.options ?? []).join(", ")}
          placeholder={tr("Opzioni separate da virgola")}
          onChange={(e) => onChange({ options: e.target.value.split(",").map((x) => x.trimStart()) })}
        />
      )}
      <div className="flex flex-wrap items-center gap-3 text-[12px]">
        <span className="font-semibold text-muted">{tr("Compilano")}</span>
        {directions.map((d) => (
          <label key={d} className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-brand"
              checked={s.directions.includes(d)}
              onChange={() => onChange({ directions: s.directions.includes(d) ? s.directions.filter((x) => x !== d) : [...s.directions, d] })}
            />
            {tr(directionLabel(d))}
          </label>
        ))}
        {s.potential && <span className="text-muted">· {tr("alimenta la 9-box")}</span>}
      </div>
    </div>
  );
}

function NoticeEditor({
  title,
  when,
  value,
  onChange,
  sample,
}: {
  title: string;
  when: React.ReactNode;
  value: { enabled: boolean; subject: string; message: string };
  onChange: (p: Partial<{ enabled: boolean; subject: string; message: string }>) => void;
  sample: Appraisal;
}) {
  const vars = { nome: "Laura", valutazione: sample.title || "…", scadenza: itDate(sample.endDate), da_compilare: 3 };
  return (
    <div className="rounded-xl border border-line p-4">
      <label className="flex items-center gap-3">
        <Switch checked={value.enabled} onChange={(v) => onChange({ enabled: v })} label={title} />
        <span className="text-[13.5px] font-bold">{title}</span>
      </label>
      {value.enabled && (
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div className="space-y-3">
            <p className="text-[12.5px] text-muted">{when}</p>
            <Block label={tr("Oggetto")}>
              <input className={inputCls} value={value.subject} onChange={(e) => onChange({ subject: e.target.value })} />
            </Block>
            <Block label={tr("Testo")}>
              <textarea rows={5} className={`${inputCls} resize-y`} value={value.message} onChange={(e) => onChange({ message: e.target.value })} />
            </Block>
          </div>
          <div className="rounded-xl bg-canvas p-4 text-[12.5px]">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Anteprima")}</p>
            <p className="mt-2 font-bold">{fillTemplate(value.subject, vars)}</p>
            <p className="mt-2 whitespace-pre-line">{fillTemplate(value.message, vars)}</p>
            <span className="mt-3 inline-block rounded-md bg-brand px-3 py-1.5 text-[12px] font-bold text-white">{tr("Compila le valutazioni")}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Reviewers of one person by direction: add or remove anyone. */
function NetworkModal({
  person,
  users,
  directions,
  value,
  onClose,
  onSave,
}: {
  person?: User;
  users: User[];
  directions: Direction[];
  value: Reviewer[];
  onClose: () => void;
  onSave: (net: Reviewer[]) => void;
}) {
  const [net, setNet] = useState<Reviewer[]>(value);
  const options = users.filter((u) => u.id !== person?.id).map((u) => ({ value: u.id, label: fullName(u), hint: [u.role, u.team].filter(Boolean).join(" · ") }));
  return (
    <Modal
      title={tr("Valutatori di {0}", [person ? fullName(person) : ""])}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={() => onSave(net)}>{tr("Salva")}</PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        {directions
          .filter((d) => d !== "self")
          .map((d) => (
            <Block key={d} label={tr(directionLabel(d))}>
              <MultiSelect
                options={options}
                value={net.filter((r) => r.direction === d).map((r) => r.reviewerId)}
                onChange={(ids) => setNet((n) => [...n.filter((r) => r.direction !== d), ...ids.map((reviewerId) => ({ reviewerId, direction: d }))])}
                placeholder={tr("Nessun valutatore")}
                searchPlaceholder={tr("Cerca per nome, ruolo o team…")}
              />
            </Block>
          ))}
        {directions.includes("self") && <p className="text-[12.5px] text-muted">{tr("Autovalutazione: la persona compila la propria scheda.")}</p>}
      </div>
    </Modal>
  );
}
