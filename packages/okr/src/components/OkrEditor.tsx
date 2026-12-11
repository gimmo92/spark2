"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Field, GhostButton, Modal, PrimaryButton, fullName, inputCls, tr, useOrg } from "@spark/core";
import { KR_KINDS, KR_LABEL, LEVELS, LEVEL_LABEL, cycleOptions, descendants, newKr, okrErrors, parseNum, type Confidence, type KeyResult, type KrKind, type Okr, type OkrLevel } from "../lib/okr";
import { useOkrs } from "../store";
import { IconBtn, cycleLabel } from "./parts";

const shown = (n: number) => String(n).replace(".", ",");

/** A number typed as text ("3,5", "-" while typing…). */
function NumInput({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const [text, setText] = useState(shown(value));
  return (
    <input
      className={`${inputCls} text-right tabular-nums`}
      inputMode="decimal"
      aria-label={tr(label)}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseNum(e.target.value);
        if (n != null) onChange(n);
      }}
      onBlur={() => setText(shown(value))}
    />
  );
}

export function OkrEditor({ okr, onClose, onSaved }: { okr: Okr; onClose: () => void; onSaved?: (o: Okr) => void }) {
  const t = useOkrs();
  const { teamNames } = useOrg();
  const [o, setO] = useState<Okr>(okr);
  const [tried, setTried] = useState(false);
  const isNew = !t.okrs.some((x) => x.id === okr.id);
  const set = (p: Partial<Okr>) => setO((x) => ({ ...x, ...p }));
  const setKr = (id: string, p: Partial<KeyResult>) => set({ keyResults: o.keyResults.map((k) => (k.id === id ? { ...k, ...p } : k)) });
  const setKind = (k: KeyResult, kind: KrKind) => setKr(k.id, kind === "si_no" ? { kind, start: 0, target: 1, current: 0 } : { kind, ...(k.kind === "si_no" && { target: 100 }) });
  const errors = okrErrors(o);
  const below = descendants(t.okrs, o.id);
  const parents = t.okrs.filter((x) => !below.has(x.id) && (!x.closed || x.id === o.parentId)).sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.title.localeCompare(b.title, "it"));
  const cycles = [...new Set([o.cycle, ...cycleOptions()])];

  const save = () => {
    setTried(true);
    if (errors.length) return;
    const u = t.users.find((x) => x.id === o.ownerId);
    const next: Okr = {
      ...o,
      title: o.title.trim(),
      description: o.description?.trim() || undefined,
      ownerName: u ? fullName(u) : o.ownerName,
      team: o.level === "azienda" ? undefined : o.level === "team" ? o.team : (u?.team ?? o.team),
      keyResults: o.keyResults.map((k) => {
        // a new key result starts from its starting value
        const old = t.okrs.find((x) => x.id === okr.id)?.keyResults.some((x) => x.id === k.id && x.kind === k.kind);
        return { ...k, title: k.title.trim(), ...(!old && { current: k.start }) };
      }),
    };
    t.save(next);
    t.notify(tr("OKR salvato"));
    onSaved?.(next);
    onClose();
  };

  return (
    <Modal
      title={isNew ? "Nuovo OKR" : "Modifica OKR"}
      width="max-w-3xl"
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={save}>{tr("Salva")}</PrimaryButton>
        </>
      }
    >
      <div className="space-y-3.5">
        <Field label="Obiettivo">
          <input className={inputCls} value={o.title} onChange={(e) => set({ title: e.target.value })} placeholder={tr("es. Consegnare sempre in tempo")} autoFocus />
        </Field>
        <Field label="Descrizione (facoltativa)">
          <textarea className={inputCls} rows={2} value={o.description ?? ""} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Livello">
            <select className={inputCls} value={o.level} onChange={(e) => set({ level: e.target.value as OkrLevel })}>
              {LEVELS.filter((l) => l !== "azienda" || t.canManage || okr.level === "azienda").map((l) => (
                <option key={l} value={l}>
                  {tr(LEVEL_LABEL[l])}
                </option>
              ))}
            </select>
          </Field>
          {o.level === "team" && (
            <Field label="Team">
              <select className={inputCls} value={o.team ?? ""} onChange={(e) => set({ team: e.target.value })}>
                <option value="">{tr("Scegli…")}</option>
                {[...new Set([...(o.team ? [o.team] : []), ...teamNames])].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Owner">
            <select className={inputCls} value={o.ownerId} onChange={(e) => set({ ownerId: e.target.value })}>
              <option value="">{tr("Scegli…")}</option>
              {o.ownerId && !t.owners.some((u) => u.id === o.ownerId) && <option value={o.ownerId}>{o.ownerName}</option>}
              {[...t.owners]
                .sort((a, b) => fullName(a).localeCompare(fullName(b), "it"))
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {fullName(u)}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Ciclo">
            <select className={inputCls} value={o.cycle} onChange={(e) => set({ cycle: e.target.value })}>
              {cycles.map((c) => (
                <option key={c} value={c}>
                  {cycleLabel(c)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Contribuisce a">
          <select className={inputCls} value={o.parentId ?? ""} onChange={(e) => set({ parentId: e.target.value || undefined })}>
            <option value="">{tr("Nessun obiettivo")}</option>
            {parents.map((x) => (
              <option key={x.id} value={x.id}>
                {tr(LEVEL_LABEL[x.level])} · {x.title}
              </option>
            ))}
          </select>
        </Field>

        <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Key result")}</p>
          <div className="space-y-2">
            {o.keyResults.map((k, i) => (
              <div key={k.id} className="rounded-xl border border-line p-2.5">
                <div className="flex items-center gap-2">
                  <input className={inputCls} value={k.title} onChange={(e) => setKr(k.id, { title: e.target.value })} placeholder={tr("es. Consegne puntuali")} aria-label={tr("Key result {0}", [i + 1])} />
                  <IconBtn label="Elimina" danger disabled={o.keyResults.length === 1} onClick={() => set({ keyResults: o.keyResults.filter((x) => x.id !== k.id) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </IconBtn>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
                  <Field label="Misura">
                    <select className={inputCls} value={k.kind} onChange={(e) => setKind(k, e.target.value as KrKind)}>
                      {KR_KINDS.map((x) => (
                        <option key={x} value={x}>
                          {tr(KR_LABEL[x])}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {k.kind !== "si_no" && (
                    <>
                      <Field label="Partenza">
                        <NumInput label="Partenza" value={k.start} onChange={(n) => setKr(k.id, { start: n })} />
                      </Field>
                      <Field label="Target">
                        <NumInput label="Target" value={k.target} onChange={(n) => setKr(k.id, { target: n })} />
                      </Field>
                    </>
                  )}
                  <Field label="Peso">
                    <NumInput label="Peso" value={k.weight} onChange={(n) => setKr(k.id, { weight: Math.max(0, n) })} />
                  </Field>
                </div>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => set({ keyResults: [...o.keyResults, newKr()] })} className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand hover:underline">
            <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi key result")}
          </button>
        </div>
        {tried && errors.length > 0 && (
          <ul className="space-y-0.5 text-[12px] font-semibold text-red-600">
            {errors.map((e) => (
              <li key={e}>{tr(e)}</li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

/** New values of the key results, how sure we are to get there, a note. */
export function CheckInModal({ okr, onClose, onSave }: { okr: Okr; onClose: () => void; onSave: (values: Record<string, number>, confidence: Confidence, note: string) => void }) {
  const [values, setValues] = useState<Record<string, number>>(Object.fromEntries(okr.keyResults.map((k) => [k.id, k.current])));
  const [confidence, setConfidence] = useState<Confidence>(okr.checkIns.at(-1)?.confidence ?? "alta");
  const [note, setNote] = useState("");
  return (
    <Modal
      title="Aggiorna OKR"
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={() => onSave(values, confidence, note)}>{tr("Salva aggiornamento")}</PrimaryButton>
        </>
      }
    >
      <div className="space-y-3">
        {okr.keyResults.map((k) => (
          <div key={k.id} className="flex items-center gap-3">
            <span className="min-w-0 flex-1 text-[13px]">
              {k.title}
              <span className="block text-[11.5px] text-muted">{k.kind === "si_no" ? tr("Sì / No") : tr("da {0} a {1}", [shown(k.start), shown(k.target)])}</span>
            </span>
            <span className="w-32 shrink-0">
              {k.kind === "si_no" ? (
                <select className={inputCls} aria-label={k.title} value={values[k.id]} onChange={(e) => setValues({ ...values, [k.id]: Number(e.target.value) })}>
                  <option value={0}>{tr("No")}</option>
                  <option value={1}>{tr("Sì")}</option>
                </select>
              ) : (
                <NumInput label={k.title} value={values[k.id]!} onChange={(n) => setValues((v) => ({ ...v, [k.id]: n }))} />
              )}
            </span>
          </div>
        ))}
        <Field label="Fiducia di arrivare al target">
          <select className={inputCls} value={confidence} onChange={(e) => setConfidence(e.target.value as Confidence)}>
            <option value="alta">{tr("Fiducia alta")}</option>
            <option value="media">{tr("Fiducia media")}</option>
            <option value="bassa">{tr("Fiducia bassa")}</option>
          </select>
        </Field>
        <Field label="Nota (facoltativa)">
          <textarea className={inputCls} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
