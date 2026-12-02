"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import { ArrowLeft, BellRing, ChevronDown, Download, Lock, Mail, RotateCcw, Search, Send } from "lucide-react";
import { FilterMenu, GhostButton, Modal, PrimaryButton, Tooltip, fullName, inputCls, tr } from "@spark/core";
import { DIRECTIONS, itDate, progress, today, type Appraisal, type AppraisalForm, type FormStatus } from "../lib/appraisal";
import { downloadAppraisalExcel } from "../lib/excel";
import { useAppraisal } from "../store";
import { AppraisalTabs, DirectionPill, ProgressBar, StatusPill } from "./ui";

/** Route entry: /valutazioni/avanzamento?id=… (appraisal.manage). */
export function ProgressPage() {
  const id = useSearchParams().get("id");
  const { appraisals, hydrated, canManage } = useAppraisal();
  if (!hydrated) return <div className="card h-40 animate-pulse" />;
  if (!canManage) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Non hai accesso a questa pagina")}</div>;
  const a = appraisals.find((x) => x.id === id) ?? [...appraisals].filter((x) => x.status !== "bozza").sort((x, y) => y.startDate.localeCompare(x.startDate))[0];
  if (!a) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Nessuna valutazione avviata")}</div>;
  return <Panel a={a} />;
}

function Panel({ a }: { a: Appraisal }) {
  const { forms, calibrations, users, updateForm, saveAppraisal, sendNotice, notify } = useAppraisal();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [closing, setClosing] = useState(false);
  const byId = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const name = (id: string) => {
    const u = byId.get(id);
    return u ? fullName(u) : id;
  };
  const mine = forms.filter((f) => f.appraisalId === a.id);
  const p = progress(forms, a.id);
  const pending = mine.filter((f) => f.status !== "completata");
  const late = a.endDate < today() && pending.length > 0;

  // one row per evaluated person
  const rows = a.evaluateeIds
    .map((id) => {
      const list = mine.filter((f) => f.evaluateeId === id);
      const done = list.filter((f) => f.status === "completata").length;
      const state: FormStatus = list.length && done === list.length ? "completata" : list.some((f) => f.status !== "da_iniziare") ? "in_corso" : "da_iniziare";
      return { id, name: name(id), list, done, state };
    })
    .filter((r) => (!q || r.name.toLowerCase().includes(q.toLowerCase())) && (!status || r.state === status))
    .sort((x, y) => x.done / (x.list.length || 1) - y.done / (y.list.length || 1) || x.name.localeCompare(y.name, "it"));

  // reviewers with forms still open (who a reminder reaches)
  const reviewers = new Set(pending.map((f) => f.reviewerId)).size;

  const remind = async (formIds?: string[]) => {
    setSending(true);
    await sendNotice(a, a.startSentAt ? "reminder" : "start", formIds);
    setSending(false);
  };
  const reopen = (f: AppraisalForm) => {
    updateForm(f.id, { status: "in_corso", reopenedAt: today(), completedAt: undefined });
    notify(tr("Scheda riaperta: {0} può modificarla", [name(f.reviewerId)]));
  };

  return (
    <div className="space-y-4">
      <Link href="/valutazioni" className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> {tr("Lista valutazioni")}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{a.title}</h1>
        <StatusPill status={a.status} />
        <span className="text-[12.5px] text-muted">
          {itDate(a.startDate)} → {itDate(a.endDate)}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <GhostButton onClick={() => void downloadAppraisalExcel(a, forms, calibrations, users)} className="inline-flex items-center gap-1.5">
            <Download className="h-3.5 w-3.5" /> {tr("Esporta Excel")}
          </GhostButton>
          {a.status === "attiva" && (
            <>
              <GhostButton onClick={() => setClosing(true)}>{tr("Chiudi valutazione")}</GhostButton>
              <PrimaryButton disabled={sending || !pending.length} onClick={() => void remind()} className="inline-flex items-center gap-1.5">
                <BellRing className="h-3.5 w-3.5" /> {a.startSentAt ? tr("Sollecita tutti ({0})", [reviewers]) : tr("Invia email di inizio ({0})", [reviewers])}
              </PrimaryButton>
            </>
          )}
          {a.status === "chiusa" && (
            <GhostButton onClick={() => saveAppraisal({ ...a, status: "attiva" })}>{tr("Riapri valutazione")}</GhostButton>
          )}
        </div>
      </div>
      <AppraisalTabs id={a.id} current="avanzamento" />

      <div className="grid gap-3 sm:grid-cols-4">
        <Kpi label={tr("Schede compilate")} value={`${p.pct}%`} sub={tr("{0} su {1}", [p.done, p.total])}>
          <ProgressBar pct={p.pct} />
        </Kpi>
        <Kpi label={tr("Persone valutate complete")} value={String(a.evaluateeIds.filter((id) => { const l = mine.filter((f) => f.evaluateeId === id); return l.length && l.every((f) => f.status === "completata"); }).length)} sub={tr("su {0}", [a.evaluateeIds.length])} />
        <Kpi label={tr("Valutatori con schede aperte")} value={String(reviewers)} sub={late ? tr("scadenza superata") : tr("scadenza {0}", [itDate(a.endDate)])} warn={late} />
        <Kpi
          label={tr("Ultimo invio")}
          value={a.lastReminderAt ? itDate(a.lastReminderAt) : a.startSentAt ? itDate(a.startSentAt) : "—"}
          sub={a.lastReminderAt ? tr("sollecito") : a.startSentAt ? tr("email di inizio") : a.notifications.start.enabled ? tr("email di inizio il {0}", [itDate(a.startDate)]) : tr("nessuna email")}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input className={`${inputCls} w-[220px] pl-8`} placeholder={tr("Cerca persona…")} value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
        <FilterMenu
          icon={<Mail className="h-3.5 w-3.5 text-[#7d8698]" />}
          label={tr("Stato")}
          activeLabel={tr("Stato")}
          value={status}
          onChange={setStatus}
          options={[
            { value: "da_iniziare", label: "Da iniziare" },
            { value: "in_corso", label: "In corso" },
            { value: "completata", label: "Completata" },
          ]}
        />
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
              <th className="px-4 py-2.5">{tr("Persona valutata")}</th>
              {a.directions.map((v) => DIRECTIONS.find((d) => d.value === v)!).map((d) => (
                <th key={d.value} className="px-3 py-2.5 text-center">
                  {tr(d.label)}
                </th>
              ))}
              <th className="w-[170px] px-3 py-2.5">{tr("Avanzamento")}</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isOpen = open === r.id;
              return (
                <Fragment key={r.id}>
                  <tr className="border-b border-line hover:bg-canvas/60">
                    <td className="px-4 py-2">
                      <button type="button" onClick={() => setOpen(isOpen ? null : r.id)} className="inline-flex items-center gap-2 text-left font-semibold">
                        <ChevronDown className={`h-3.5 w-3.5 text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} />
                        {r.name}
                      </button>
                    </td>
                    {a.directions.map((v) => DIRECTIONS.find((d) => d.value === v)!).map((d) => {
                      const l = r.list.filter((f) => f.direction === d.value);
                      const done = l.filter((f) => f.status === "completata").length;
                      return (
                        <td key={d.value} className={`px-3 py-2 text-center tabular-nums ${!l.length ? "text-faint" : done === l.length ? "text-emerald-700" : ""}`}>
                          {l.length ? `${done}/${l.length}` : "—"}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <ProgressBar pct={r.list.length ? Math.round((r.done / r.list.length) * 100) : 0} />
                        <StatusPill status={r.state} />
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right">
                      {a.status === "attiva" && r.done < r.list.length && (
                        <Tooltip label={tr("Sollecita i valutatori di {0}", [r.name])}>
                          <button
                            type="button"
                            aria-label={tr("Sollecita i valutatori di {0}", [r.name])}
                            disabled={sending}
                            onClick={() => void remind(r.list.filter((f) => f.status !== "completata").map((f) => f.id))}
                            className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-brand-soft hover:text-brand disabled:opacity-40"
                          >
                            <Send className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="border-b border-line bg-canvas/50">
                      <td colSpan={a.directions.length + 3} className="px-4 py-2.5">
                        <table className="w-full text-[12.5px]">
                          <tbody>
                            {r.list.map((f) => (
                              <tr key={f.id} className="border-b border-line/70 last:border-0">
                                <td className="py-1.5 pr-3 font-semibold">{name(f.reviewerId)}</td>
                                <td className="py-1.5 pr-3">
                                  <DirectionPill direction={f.direction} />
                                </td>
                                <td className="py-1.5 pr-3">
                                  <StatusPill status={f.status} />
                                </td>
                                <td className="py-1.5 pr-3 text-muted">
                                  {f.completedAt ? tr("compilata il {0}", [itDate(f.completedAt)]) : f.remindedAt?.length ? tr("sollecitato {0} volte · ultimo {1}", [f.remindedAt.length, itDate(f.remindedAt[f.remindedAt.length - 1])]) : ""}
                                  {f.reopenedAt && ` · ${tr("riaperta il {0}", [itDate(f.reopenedAt)])}`}
                                </td>
                                <td className="whitespace-nowrap py-1.5 text-right">
                                  {f.status === "completata" ? (
                                    <button type="button" onClick={() => reopen(f)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold text-brand hover:bg-brand-soft">
                                      <RotateCcw className="h-3.5 w-3.5" /> {tr("Riapri")}
                                    </button>
                                  ) : a.status === "attiva" ? (
                                    <button
                                      type="button"
                                      disabled={sending}
                                      onClick={() => void remind([f.id])}
                                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold text-brand hover:bg-brand-soft disabled:opacity-40"
                                    >
                                      <Send className="h-3.5 w-3.5" /> {tr("Sollecita")}
                                    </button>
                                  ) : (
                                    <Lock className="ml-auto h-3.5 w-3.5 text-faint" />
                                  )}
                                </td>
                              </tr>
                            ))}
                            {!r.list.length && (
                              <tr>
                                <td className="py-1.5 text-muted">{tr("Nessun valutatore")}</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {closing && (
        <Modal
          title={tr("Chiudere {0}?", [a.title])}
          onClose={() => setClosing(false)}
          footer={
            <>
              <GhostButton onClick={() => setClosing(false)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  saveAppraisal({ ...a, status: "chiusa" });
                  setClosing(false);
                  notify(tr("Valutazione chiusa"));
                }}
              >
                {tr("Chiudi valutazione")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">
            {pending.length ? tr("{0} schede non sono state completate: non entrano nell'indice.", [pending.length]) : tr("Tutte le schede sono completate.")} {tr("Non partono più solleciti.")}
          </p>
        </Modal>
      )}
    </div>
  );
}

function Kpi({ label, value, sub, warn, children }: { label: string; value: string; sub: string; warn?: boolean; children?: React.ReactNode }) {
  return (
    <div className="card px-4 py-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-[22px] font-bold tabular-nums">{value}</p>
      <p className={`text-[12px] ${warn ? "font-semibold text-red-600" : "text-muted"}`}>{sub}</p>
      {children && <div className="mt-2">{children}</div>}
    </div>
  );
}
