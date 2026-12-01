"use client";

import Link from "next/link";
import { useState } from "react";
import { BarChart3, ClipboardList, Download, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { GhostButton, Modal, PrimaryButton, Tooltip, tr } from "@spark/core";
import { itDate, progress } from "../lib/appraisal";
import { demoAppraisal } from "../lib/demoSeed";
import { downloadOracleCsv } from "../lib/oracle";
import { useAppraisal } from "../store";
import { ProgressBar, StatusPill } from "./ui";

/** Valutazioni → Lista valutazioni: campaigns with their progress (appraisal.manage). */
export function AppraisalList() {
  const { appraisals, forms, calibrations, users, hydrated, canManage, setForms, setCalibrations, saveAppraisal, deleteAppraisal, notify } = useAppraisal();
  const [confirm, setConfirm] = useState<string | null>(null);
  if (!hydrated) return <div className="card h-40 animate-pulse" />;
  if (!canManage)
    return (
      <div className="card px-5 py-10 text-center">
        <p className="text-[13px] font-semibold">{tr("Le valutazioni sono gestite da HR")}</p>
        <Link href="/valutazioni/compila" className="mt-2 inline-block text-[12.5px] font-semibold text-brand hover:underline">
          {tr("Vai alle valutazioni da compilare")}
        </Link>
      </div>
    );

  const loadDemo = () => {
    const { appraisal, forms: f, calibrations: c } = demoAppraisal(users);
    // forms first: saving the active appraisal then finds them and adds none
    setForms((prev) => [...prev.filter((x) => x.appraisalId !== appraisal.id), ...f]);
    setCalibrations((prev) => [...prev.filter((x) => x.appraisalId !== appraisal.id), ...c]);
    saveAppraisal(appraisal);
    notify(tr("Valutazione di esempio caricata"));
  };

  const sorted = [...appraisals].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const target = appraisals.find((a) => a.id === confirm);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{tr("Valutazioni")}</h1>
        <div className="ml-auto flex gap-2">
          {!appraisals.some((a) => a.id === "ap-demo-2026") && (
            <GhostButton onClick={loadDemo} className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" /> {tr("Carica valutazione di esempio")}
            </GhostButton>
          )}
          <Link href="/valutazioni/crea" className="btn-gradient inline-flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-tight text-white">
            <Plus className="h-3.5 w-3.5" /> {tr("Nuova valutazione")}
          </Link>
        </div>
      </div>

      {sorted.length === 0 ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessuna valutazione")}</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wide text-muted">
                <th className="px-4 py-2.5">{tr("Valutazione")}</th>
                <th className="px-3 py-2.5">{tr("Periodo")}</th>
                <th className="px-3 py-2.5">{tr("Stato")}</th>
                <th className="px-3 py-2.5 text-right">{tr("Persone")}</th>
                <th className="w-[180px] px-3 py-2.5">{tr("Schede compilate")}</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((a) => {
                const p = progress(forms, a.id);
                return (
                  <tr key={a.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-2.5">
                      <Link href={a.status === "bozza" ? `/valutazioni/crea?id=${a.id}` : `/valutazioni/avanzamento?id=${a.id}`} className="font-semibold text-brand hover:underline">
                        {a.title}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted">
                      {itDate(a.startDate)} → {itDate(a.endDate)}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusPill status={a.status} />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{a.evaluateeIds.length}</td>
                    <td className="px-3 py-2.5">
                      {a.status === "bozza" ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <ProgressBar pct={p.pct} />
                          <span className="whitespace-nowrap text-[12px] tabular-nums text-muted">
                            {p.done}/{p.total}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      {a.status !== "bozza" && (
                        <>
                          <IconLink href={`/valutazioni/avanzamento?id=${a.id}`} label={tr("Avanzamento")} icon={<ClipboardList className="h-3.5 w-3.5" />} />
                          <IconLink href={`/valutazioni/calibrazione?id=${a.id}`} label={tr("Report")} icon={<BarChart3 className="h-3.5 w-3.5" />} />
                          <Tooltip label={tr("Esporta per Oracle (CSV)")}>
                            <button
                              type="button"
                              aria-label={tr("Esporta per Oracle (CSV)")}
                              onClick={() => downloadOracleCsv(a, forms, calibrations, users)}
                              className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-brand-soft hover:text-brand"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                          </Tooltip>
                        </>
                      )}
                      <IconLink href={`/valutazioni/crea?id=${a.id}`} label={tr("Modifica")} icon={<Pencil className="h-3.5 w-3.5" />} />
                      <Tooltip label={tr("Elimina")}>
                        <button type="button" aria-label={tr("Elimina")} onClick={() => setConfirm(a.id)} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-red-50 hover:text-red-600">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {target && (
        <Modal
          title={tr("Eliminare {0}?", [target.title])}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <GhostButton onClick={() => setConfirm(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  deleteAppraisal(target.id);
                  setConfirm(null);
                  notify(tr("Valutazione eliminata"));
                }}
              >
                {tr("Elimina")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{tr("Si eliminano anche le schede compilate e le calibrazioni.")}</p>
        </Modal>
      )}
    </div>
  );
}

function IconLink({ href, label, icon }: { href: string; label: string; icon: React.ReactNode }) {
  return (
    <Tooltip label={label}>
      <Link href={href} aria-label={label} className="inline-grid h-8 w-8 place-items-center rounded-md align-middle text-muted hover:bg-brand-soft hover:text-brand">
        {icon}
      </Link>
    </Tooltip>
  );
}
