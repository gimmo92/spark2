"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Copy, Lock, LockOpen, Pencil, Plus, Trash2, TrendingUp } from "lucide-react";
import { GhostButton, Modal, PrimaryButton, fullName, tr } from "@spark/core";
import { LEVEL_LABEL, checkIn, currentCycle, expectedProgress, healthOf, isStale, krProgress, newOkr, okrProgress, today, uid, type Confidence, type Okr } from "../lib/okr";
import { useOkrs } from "../store";
import { CheckInModal, OkrEditor } from "./OkrEditor";
import { HealthPill, IconBtn, Progress, cycleLabel, fmtDate, krValue, pct } from "./parts";

const CONFIDENCE: Record<Confidence, string> = { alta: "Fiducia alta", media: "Fiducia media", bassa: "Fiducia bassa" };
const to = (id: string) => `/okr/dettaglio?id=${encodeURIComponent(id)}`;
const h2 = "text-[11px] font-bold uppercase tracking-wide text-muted";

/** One objective: key results, updates, what it supports and what supports it. */
export function OkrDetail() {
  const t = useOkrs();
  const router = useRouter();
  const id = useSearchParams().get("id");
  const [editing, setEditing] = useState<Okr | null>(null);
  const [updating, setUpdating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  if (!t.hydrated) return <div className="card h-40 animate-pulse" />;
  const o = t.okrs.find((x) => x.id === id);
  if (!o)
    return (
      <div className="card px-5 py-12 text-center text-[13px] text-muted">
        {tr("OKR non trovato")}
        <Link href="/okr" className="mt-2 block font-semibold text-brand hover:underline">
          {tr("Torna agli OKR")}
        </Link>
      </div>
    );
  const edit = t.canEdit(o);
  const health = healthOf(o);
  const expected = expectedProgress(o.cycle);
  const parent = t.okrs.find((x) => x.id === o.parentId);
  const children = t.okrs.filter((x) => x.parentId === o.id);

  const duplicate = () => {
    const copy: Okr = {
      ...o,
      id: uid("okr"),
      title: `${o.title} ${tr("(copia)")}`,
      cycle: currentCycle(),
      closed: undefined,
      checkIns: [],
      createdAt: today(),
      keyResults: o.keyResults.map((k) => ({ ...k, id: uid("kr"), current: k.start })),
    };
    t.save(copy);
    router.push(to(copy.id));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/okr" aria-label={tr("Torna agli OKR")} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white hover:text-ink">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="min-w-0 flex-1 text-[18px] font-bold">{o.title}</h1>
        {edit && (
          <div className="flex items-center gap-1">
            <IconBtn label="Modifica" onClick={() => setEditing(o)}>
              <Pencil className="h-3.5 w-3.5" />
            </IconBtn>
            <IconBtn label="Duplica nel ciclo attuale" onClick={duplicate}>
              <Copy className="h-3.5 w-3.5" />
            </IconBtn>
            <IconBtn label={o.closed ? "Riapri" : "Chiudi l'OKR"} onClick={() => t.save({ ...o, closed: !o.closed })}>
              {o.closed ? <LockOpen className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            </IconBtn>
            <IconBtn label="Elimina" danger onClick={() => setDeleting(true)}>
              <Trash2 className="h-3.5 w-3.5" />
            </IconBtn>
            {!o.closed && (
              <PrimaryButton onClick={() => setUpdating(true)} className="ml-2 flex items-center gap-1.5">
                <TrendingUp className="h-3.5 w-3.5" /> {tr("Aggiorna")}
              </PrimaryButton>
            )}
          </div>
        )}
      </div>

      <div className="card px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px]">
          {o.closed ? <span className="rounded-full bg-[#eef1f5] px-2 py-[2px] text-[11.5px] font-semibold text-[#5b6476]">{tr("Chiuso")}</span> : <HealthPill health={health} />}
          <span>{o.level === "team" ? o.team : tr(LEVEL_LABEL[o.level])}</span>
          <span>{t.ownerName(o)}</span>
          <span className="text-muted">{cycleLabel(o.cycle)}</span>
          {!o.closed && <span className="text-muted">{tr("Atteso a oggi: {0}", [pct(expected)])}</span>}
          {isStale(o) && <span className="font-semibold text-amber-700">{tr("Nessun aggiornamento da più di 2 settimane")}</span>}
        </div>
        <Progress value={okrProgress(o)} health={health} expected={o.closed ? undefined : expected} className="mt-3" />
        {o.description && <p className="mt-3 whitespace-pre-line text-[13px] text-muted">{o.description}</p>}
        {parent && (
          <p className="mt-3 text-[12.5px] text-muted">
            {tr("Contribuisce a")}{" "}
            <Link href={to(parent.id)} className="font-semibold text-brand hover:underline">
              {parent.title}
            </Link>
          </p>
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          <section className="card px-4 py-3">
            <h2 className={h2}>{tr("Key result")}</h2>
            <ul className="divide-y divide-line">
              {o.keyResults.map((k) => (
                <li key={k.id} className="py-2.5">
                  <div className="flex items-baseline gap-2 text-[13px]">
                    <span className="min-w-0 flex-1 font-semibold">{k.title}</span>
                    <span className="tabular-nums">
                      <span className="font-semibold">{krValue(k, k.current)}</span>
                      <span className="text-muted"> / {krValue(k, k.target)}</span>
                    </span>
                  </div>
                  <Progress value={krProgress(k)} health={krProgress(k) >= 100 ? "completato" : "in_linea"} className="mt-1" />
                </li>
              ))}
            </ul>
          </section>
          <section className="card px-4 py-3">
            <div className="flex items-center">
              <h2 className={`flex-1 ${h2}`}>{tr("OKR che contribuiscono")}</h2>
              {t.owners.length > 0 && !o.closed && (
                <button
                  type="button"
                  onClick={() => setEditing(newOkr({ parentId: o.id, cycle: o.cycle, level: o.level === "azienda" ? "team" : "persona", ownerId: t.me?.id ?? "" }))}
                  className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi")}
                </button>
              )}
            </div>
            {!children.length ? (
              <p className="mt-1 text-[13px] text-muted">{tr("Nessuno")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {children.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      <Link href={to(c.id)} className="block truncate text-[13px] font-semibold hover:text-brand">
                        {c.title}
                      </Link>
                      <span className="text-[11.5px] text-muted">
                        {c.level === "team" ? c.team : tr(LEVEL_LABEL[c.level])} · {t.ownerName(c)}
                      </span>
                    </span>
                    <Progress value={okrProgress(c)} health={healthOf(c)} className="w-[160px] shrink-0" />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <section className="card px-4 py-3">
          <h2 className={h2}>{tr("Aggiornamenti")}</h2>
          {!o.checkIns.length ? (
            <p className="mt-1 text-[13px] text-muted">{tr("Nessun aggiornamento")}</p>
          ) : (
            <ul className="divide-y divide-line">
              {[...o.checkIns].reverse().map((c) => (
                <li key={c.id} className="py-2">
                  <div className="flex items-baseline gap-2 text-[12.5px]">
                    <span className="font-semibold tabular-nums">{pct(c.progress)}</span>
                    <span className="text-muted">{tr(CONFIDENCE[c.confidence])}</span>
                    <span className="ml-auto text-muted">{fmtDate(c.at)}</span>
                  </div>
                  {c.note && <p className="mt-0.5 whitespace-pre-line text-[13px]">{c.note}</p>}
                  {c.by && <p className="text-[11.5px] text-muted">{c.by}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {editing && <OkrEditor okr={editing} onClose={() => setEditing(null)} />}
      {updating && (
        <CheckInModal
          okr={o}
          onClose={() => setUpdating(false)}
          onSave={(values, confidence, note) => {
            t.save(checkIn(o, values, { by: t.me && fullName(t.me), confidence, note }));
            setUpdating(false);
            t.notify(tr("OKR aggiornato"));
          }}
        />
      )}
      {deleting && (
        <Modal
          title={tr("Eliminare l'OKR {0}?", [o.title])}
          onClose={() => setDeleting(false)}
          footer={
            <>
              <GhostButton onClick={() => setDeleting(false)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  t.remove(o.id);
                  t.notify(tr("Eliminato"));
                  router.push("/okr");
                }}
              >
                {tr("Elimina")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{tr("Si perdono anche i suoi aggiornamenti. Gli OKR che contribuiscono restano.")}</p>
        </Modal>
      )}
    </div>
  );
}
