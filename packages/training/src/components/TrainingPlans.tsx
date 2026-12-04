"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarPlus, Check, Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { Field, GhostButton, Modal, MultiSelect, PrimaryButton, Tooltip, fullName, inputCls, tr } from "@spark/core";
import { REASON_LABEL, planSuggestions, planTotals, today, uid, type PlanItem, type PlanReason, type Session, type TrainingPlan } from "../lib/training";
import { useTraining } from "../store";
import { IconBtn, Pill, Tile, eur, num, td, th } from "./parts";

const QUARTERS = [1, 2, 3, 4] as const;

/** Formazione → Piani di formazione: yearly plan with budget, planned courses, obligations to cover. */
export function TrainingPlans() {
  const t = useTraining();
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [item, setItem] = useState<PlanItem | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "plan" | "item"; id: string } | null>(null);
  if (!t.hydrated) return <div className="card h-40 animate-pulse" />;
  if (!t.canManage) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("I piani di formazione sono visibili a chi gestisce la formazione.")}</div>;

  const plans = t.plans.slice().sort((a, b) => b.year - a.year || a.title.localeCompare(b.title, "it"));
  const plan = plans.find((p) => p.id === selected) ?? plans.find((p) => p.year === Number(today().slice(0, 4))) ?? plans[0];
  const byCourse = new Map(t.courses.map((c) => [c.id, c]));
  const savePlan = (p: TrainingPlan) => t.savePlans(p);
  const setItems = (items: PlanItem[]) => plan && savePlan({ ...plan, items });

  const header = (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-[18px] font-bold">{tr("Piani di formazione")}</h1>
      {plans.length > 0 && (
        <select className={`${inputCls} !w-[240px]`} value={plan?.id} onChange={(e) => setSelected(e.target.value)} aria-label={tr("Piano")}>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      )}
      {plan && <Pill status={plan.status} />}
      <div className="ml-auto flex gap-2">
        {plan && (
          <>
            <GhostButton onClick={() => savePlan({ ...plan, status: plan.status === "approvato" ? "bozza" : "approvato" })} className="flex items-center gap-1.5">
              {plan.status === "approvato" ? <Undo2 className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />} {plan.status === "approvato" ? tr("Riporta in bozza") : tr("Approva il piano")}
            </GhostButton>
            <IconBtn label="Elimina il piano" danger onClick={() => setConfirm({ kind: "plan", id: plan.id })}>
              <Trash2 className="h-3.5 w-3.5" />
            </IconBtn>
          </>
        )}
        <PrimaryButton onClick={() => setCreating(true)} className="flex items-center gap-1.5">
          <Plus className="h-3.5 w-3.5" strokeWidth={3} /> {tr("Nuovo piano")}
        </PrimaryButton>
      </div>
    </div>
  );

  const modals = (
    <>
      {creating && (
        <PlanEditor
          onClose={() => setCreating(false)}
          onSave={(p) => {
            savePlan(p);
            setSelected(p.id);
            setCreating(false);
            t.notify(tr("Piano creato"));
          }}
        />
      )}
      {item && plan && (
        <ItemEditor
          item={item}
          onClose={() => setItem(null)}
          onSave={(x) => {
            setItems(plan.items.some((i) => i.id === x.id) ? plan.items.map((i) => (i.id === x.id ? x : i)) : [...plan.items, x]);
            setItem(null);
          }}
        />
      )}
      {confirm && (
        <Modal
          title={confirm.kind === "plan" ? tr("Eliminare il piano?") : tr("Togliere il corso dal piano?")}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <GhostButton onClick={() => setConfirm(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  if (confirm.kind === "plan") t.deletePlan(confirm.id);
                  else if (plan) setItems(plan.items.filter((i) => i.id !== confirm.id));
                  setConfirm(null);
                }}
              >
                {tr("Elimina")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{tr("Le edizioni già create restano in Corsi.")}</p>
        </Modal>
      )}
    </>
  );

  if (!plan)
    return (
      <div className="space-y-4">
        {header}
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessun piano di formazione")}</div>
        {modals}
      </div>
    );

  const tot = planTotals(plan, t.courses, t.sessions);
  const residual = tot.budget - tot.planned;
  const pct = (n: number) => (tot.budget ? Math.min(100, (n / tot.budget) * 100) : 0);
  const suggestions = planSuggestions(plan.year, t.courses, t.certificates, t.users, plan);
  const name = (id: string) => {
    const u = t.users.find((x) => x.id === id);
    return u ? fullName(u) : id;
  };
  const newItem = (p: Partial<PlanItem> = {}): PlanItem => ({ id: uid("pi"), courseId: t.courses.find((c) => !c.archived)?.id ?? "", userIds: [], quarter: 1, reason: "sviluppo", cost: 0, status: "da pianificare", ...p });

  /** Creates a planned edition with the item's people, mid first month of its quarter. */
  const schedule = (i: PlanItem) => {
    const month = String((i.quarter - 1) * 3 + 1).padStart(2, "0");
    const s: Session = { id: uid("se"), courseId: i.courseId, start: `${plan.year}-${month}-15`, status: "pianificata", participants: i.userIds.map((userId) => ({ userId, present: false, passed: true })), updatedAt: today() };
    t.saveSessions(s);
    setItems(plan.items.map((x) => (x.id === i.id ? { ...x, status: "pianificato", sessionId: s.id } : x)));
    t.notify(tr("Edizione creata in Corsi"));
  };

  return (
    <div className="space-y-4">
      {header}

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-6">
        <Tile label="Budget" value={eur(tot.budget)} />
        <Tile label="Pianificato" value={eur(tot.planned)} sub={tot.budget ? tr("{0}% del budget", [Math.round((tot.planned / tot.budget) * 100)]) : undefined} tone={tot.planned > tot.budget ? "red" : undefined} />
        <Tile label="Residuo" value={eur(residual)} tone={residual < 0 ? "red" : "green"} />
        <Tile label="Speso" value={eur(tot.spent)} sub={tr("Edizioni completate nel {0}", [plan.year])} />
        <Tile label="Ore" value={num(tot.plannedHours)} sub={tr("{0} erogate", [num(tot.deliveredHours)])} />
        <Tile label="Persone coinvolte" value={tot.people} />
      </div>

      <div className="card px-4 py-3">
        <div className="relative h-3 overflow-hidden rounded-full bg-[#eef1f5]">
          <div className="absolute inset-y-0 left-0 rounded-full bg-brand/30" style={{ width: `${pct(tot.planned)}%` }} />
          <div className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${pct(tot.spent)}%` }} />
        </div>
        <div className="mt-2 flex flex-wrap gap-4 text-[11.5px] text-muted">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand" /> {tr("Speso")}</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand/30" /> {tr("Pianificato")}</span>
          <span className="ml-auto flex items-center gap-1.5">
            {tr("Budget")}{" "}
            <input
              type="number"
              min={0}
              step={1000}
              className={`${inputCls} !h-7 !w-[110px] !py-0 text-right`}
              value={plan.budget}
              onChange={(e) => savePlan({ ...plan, budget: Number(e.target.value) || 0 })}
              aria-label={tr("Budget")}
            />{" "}
            €
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        {QUARTERS.map((q) => {
          const items = plan.items.filter((i) => i.quarter === q);
          return (
            <div key={q} className="card px-3 py-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Trimestre {0}", [q])}</p>
              <p className="text-[15px] font-semibold tabular-nums">{eur(items.reduce((a, i) => a + i.cost, 0))}</p>
              <p className="text-[11.5px] text-muted">{tr("{0} corsi · {1} partecipazioni", [items.length, items.reduce((a, i) => a + i.userIds.length, 0)])}</p>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <h2 className="text-[14px] font-bold">{tr("Corsi del piano")}</h2>
        <GhostButton onClick={() => setItem(newItem())} disabled={!t.courses.length} className="ml-auto flex items-center gap-1.5">
          <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi corso")}
        </GhostButton>
      </div>
      {plan.items.length === 0 ? (
        <div className="card px-5 py-10 text-center text-[13px] text-muted">{t.courses.length ? tr("Nessun corso nel piano") : tr("Crea prima i corsi in catalogo")}</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead>
              <tr className="border-b border-line">
                <th className={`${th} pl-4`}>{tr("Corso")}</th>
                <th className={th}>{tr("Motivo")}</th>
                <th className={th}>{tr("Trimestre")}</th>
                <th className={`${th} text-right`}>{tr("Persone")}</th>
                <th className={`${th} text-right`}>{tr("Costo stimato")}</th>
                <th className={th}>{tr("Stato")}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {plan.items
                .slice()
                .sort((a, b) => a.quarter - b.quarter)
                .map((i) => {
                  const c = byCourse.get(i.courseId);
                  return (
                    <tr key={i.id} className="border-b border-line align-top last:border-0">
                      <td className={`${td} pl-4`}>
                        <p className="font-semibold">{c?.title ?? tr("Corso eliminato")}</p>
                        {i.note && <p className="text-[12px] text-muted">{i.note}</p>}
                      </td>
                      <td className={`${td} text-[12.5px]`}>{tr(REASON_LABEL[i.reason])}</td>
                      <td className={`${td} tabular-nums`}>Q{i.quarter}</td>
                      <td className={`${td} text-right tabular-nums`}>
                        <Tooltip label={i.userIds.slice(0, 12).map(name).join(", ") + (i.userIds.length > 12 ? ` +${i.userIds.length - 12}` : "")}>
                          <span className="cursor-default underline decoration-dotted underline-offset-2">{i.userIds.length}</span>
                        </Tooltip>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{eur(i.cost)}</td>
                      <td className={td}>
                        {i.sessionId ? (
                          <Link href="/formazione/corsi?tab=edizioni" className="hover:opacity-80">
                            <Pill status={i.status} />
                          </Link>
                        ) : (
                          <Pill status={i.status} />
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right">
                        <div className="inline-flex">
                          {!i.sessionId && (
                            <IconBtn label="Crea l'edizione del corso" disabled={!c || !i.userIds.length} onClick={() => schedule(i)}>
                              <CalendarPlus className="h-3.5 w-3.5" />
                            </IconBtn>
                          )}
                          <IconBtn label="Modifica" onClick={() => setItem(i)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </IconBtn>
                          <IconBtn label="Togli dal piano" danger onClick={() => setConfirm({ kind: "item", id: i.id })}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </IconBtn>
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}

      {suggestions.length > 0 && (
        <>
          <h2 className="text-[14px] font-bold">{tr("Obblighi da coprire nel {0}", [plan.year])}</h2>
          <div className="card divide-y divide-line">
            {suggestions.map((s) => {
              const c = byCourse.get(s.courseId);
              if (!c) return null;
              const cost = (c.costPerPerson ?? 0) * s.userIds.length;
              return (
                <div key={s.courseId} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold">{c.title}</p>
                    <p className="text-[12px] text-muted">
                      {[s.missing ? tr("{0} senza attestato valido", [s.missing]) : "", s.expiring ? tr("{0} in scadenza entro l'anno", [s.expiring]) : ""].filter(Boolean).join(" · ")}
                      {cost > 0 && ` · ${eur(cost)}`}
                    </p>
                  </div>
                  <GhostButton
                    onClick={() => {
                      setItems([...plan.items, newItem({ courseId: c.id, userIds: s.userIds, reason: "obbligo", cost })]);
                      t.notify(tr("Aggiunto al piano"));
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi al piano ({0})", [s.userIds.length])}
                  </GhostButton>
                </div>
              );
            })}
          </div>
        </>
      )}
      {modals}
    </div>
  );
}

function PlanEditor({ onClose, onSave }: { onClose: () => void; onSave: (p: TrainingPlan) => void }) {
  const t = useTraining();
  const next = Math.max(Number(today().slice(0, 4)), ...t.plans.map((p) => p.year + 1));
  const [year, setYear] = useState(next);
  const [title, setTitle] = useState("");
  const [budget, setBudget] = useState(0);
  return (
    <Modal
      title="Nuovo piano"
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton disabled={!year} onClick={() => onSave({ id: uid("pl"), year, title: title.trim() || `${tr("Piano formativo")} ${year}`, budget, status: "bozza", items: [], updatedAt: today() })}>
            {tr("Crea")}
          </PrimaryButton>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Anno">
          <input type="number" className={inputCls} value={year} onChange={(e) => setYear(Number(e.target.value))} />
        </Field>
        <Field label="Budget (€)">
          <input type="number" min={0} step={1000} className={inputCls} value={budget || ""} onChange={(e) => setBudget(Number(e.target.value) || 0)} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Nome">
            <input className={inputCls} value={title} placeholder={`${tr("Piano formativo")} ${year}`} onChange={(e) => setTitle(e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

function ItemEditor({ item, onClose, onSave }: { item: PlanItem; onClose: () => void; onSave: (i: PlanItem) => void }) {
  const t = useTraining();
  const [i, setI] = useState<PlanItem>(item);
  const [costEdited, setCostEdited] = useState(item.cost > 0);
  const course = t.courses.find((c) => c.id === i.courseId);
  const autoCost = (course?.costPerPerson ?? 0) * i.userIds.length;
  const set = (p: Partial<PlanItem>) => setI((x) => ({ ...x, ...p }));
  return (
    <Modal
      title={t.plans.some((p) => p.items.some((x) => x.id === item.id)) ? "Modifica corso del piano" : "Aggiungi corso"}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton disabled={!i.courseId} onClick={() => onSave({ ...i, cost: costEdited ? i.cost : autoCost })}>
            {tr("Salva")}
          </PrimaryButton>
        </>
      }
    >
      <div className="min-h-[340px] space-y-3">
        <Field label="Corso">
          <select className={inputCls} value={i.courseId} onChange={(e) => set({ courseId: e.target.value })}>
            {t.courses
              .filter((c) => !c.archived || c.id === i.courseId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
          </select>
        </Field>
        <Field label={tr("Persone ({0})", [i.userIds.length])}>
          <MultiSelect
            options={t.active
              .slice()
              .sort((a, b) => fullName(a).localeCompare(fullName(b), "it"))
              .map((u) => ({ value: u.id, label: fullName(u), hint: u.role, group: u.team }))}
            value={i.userIds}
            onChange={(v) => set({ userIds: v })}
            maxChips={12}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Trimestre">
            <select className={inputCls} value={i.quarter} onChange={(e) => set({ quarter: Number(e.target.value) as PlanItem["quarter"] })}>
              {QUARTERS.map((q) => (
                <option key={q} value={q}>
                  Q{q}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Motivo">
            <select className={inputCls} value={i.reason} onChange={(e) => set({ reason: e.target.value as PlanReason })}>
              {(Object.keys(REASON_LABEL) as PlanReason[]).map((r) => (
                <option key={r} value={r}>
                  {tr(REASON_LABEL[r])}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Costo stimato (€)">
            <input
              type="number"
              min={0}
              className={inputCls}
              value={costEdited ? i.cost : autoCost}
              onChange={(e) => {
                setCostEdited(true);
                set({ cost: Number(e.target.value) || 0 });
              }}
            />
          </Field>
        </div>
        <Field label="Nota">
          <input className={inputCls} value={i.note ?? ""} onChange={(e) => set({ note: e.target.value || undefined })} />
        </Field>
      </div>
    </Modal>
  );
}
