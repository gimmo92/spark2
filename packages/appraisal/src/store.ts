"use client";

import { useCallback, useEffect, useState } from "react";
import { tr, useAccess, useCollection, useCore } from "@spark/core";
import { formsFor, today, type Appraisal, type AppraisalForm, type Calibration } from "./lib/appraisal";
import type { ReportDTO, ReportListDTO } from "./lib/report";

/** Appraisal state and actions (collections served by /api/data within the caller's permissions). */
export function useAppraisal() {
  const { users, notify, hydrated, viewer } = useCore();
  const { allowed, me, isAdmin } = useAccess();
  const [appraisals, setAppraisals] = useCollection<Appraisal>("appraisals");
  const [forms, setForms] = useCollection<AppraisalForm>("appraisalForms");
  const [calibrations, setCalibrations] = useCollection<Calibration>("appraisalCalibrations");
  const canManage = isAdmin || allowed("appraisal.manage");

  const saveAppraisal = useCallback(
    (a: Appraisal) => {
      const next = { ...a, updatedAt: today() };
      setAppraisals((prev) => (prev.some((x) => x.id === a.id) ? prev.map((x) => (x.id === a.id ? next : x)) : [next, ...prev]));
      // an active appraisal keeps one form per reviewer of each person (new reviewers get theirs)
      if (next.status === "attiva")
        setForms((prev) => {
          const { add, remove } = formsFor(next, prev);
          if (!add.length && !remove.length) return prev;
          const gone = new Set(remove.map((f) => f.id));
          return [...prev.filter((f) => !gone.has(f.id)), ...add];
        });
    },
    [setAppraisals, setForms],
  );

  const deleteAppraisal = useCallback(
    (id: string) => {
      setAppraisals((prev) => prev.filter((a) => a.id !== id));
      setForms((prev) => prev.filter((f) => f.appraisalId !== id));
      setCalibrations((prev) => prev.filter((c) => c.appraisalId !== id));
    },
    [setAppraisals, setForms, setCalibrations],
  );

  const updateForm = useCallback(
    (id: string, patch: Partial<AppraisalForm>) => setForms((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f))),
    [setForms],
  );

  const setCalibration = useCallback(
    (appraisalId: string, evaluateeId: string, patch: Partial<Calibration>) =>
      setCalibrations((prev) => {
        const id = `${appraisalId}:${evaluateeId}`;
        const cur = prev.find((c) => c.id === id) ?? { id, appraisalId, evaluateeId, updatedAt: today() };
        const next = { ...cur, ...patch, updatedAt: today() };
        return prev.some((c) => c.id === id) ? prev.map((c) => (c.id === id ? next : c)) : [...prev, next];
      }),
    [setCalibrations],
  );

  /** Emails the reviewers with forms to fill (start notice or reminder), then records the date. */
  const sendNotice = useCallback(
    async (a: Appraisal, kind: "start" | "reminder", formIds?: string[]) => {
      const r = await fetch("/api/appraisal/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appraisalId: a.id, kind, formIds }),
      }).catch(() => null);
      const body = (await r?.json().catch(() => ({}))) as { sent?: number; failed?: number; formIds?: string[]; at?: string; error?: string };
      if (!r?.ok) {
        notify(body.error === "email_config" ? tr("Invio email non configurato") : body.error === "sample" ? tr("Valutazione di esempio: nessuna email inviata") : tr("Invio non riuscito"));
        return false;
      }
      const at = body.at ?? today();
      setAppraisals((prev) => prev.map((x) => (x.id === a.id ? { ...x, ...(kind === "start" ? { startSentAt: at } : { lastReminderAt: at }) } : x)));
      const done = new Set(body.formIds ?? []);
      if (done.size) setForms((prev) => prev.map((f) => (done.has(f.id) ? { ...f, remindedAt: [...(f.remindedAt ?? []), at] } : f)));
      notify(body.sent ? tr("Email inviate: {0}", [body.sent]) + (body.failed ? ` · ${tr("non riuscite: {0}", [body.failed])}` : "") : tr("Nessuno da sollecitare"));
      return true;
    },
    [notify, setAppraisals, setForms],
  );

  return { appraisals, forms, calibrations, users, me, viewer, hydrated, notify, canManage, allowed, saveAppraisal, deleteAppraisal, updateForm, setCalibration, setForms, setCalibrations, sendNotice };
}

/** Reports computed by the server: the list of appraisals, or one appraisal's results (`id`). */
export function useReport<T extends ReportDTO | ReportListDTO>(id?: string | null, refresh = 0) {
  const [state, setData] = useState<{ id?: string | null; data: T } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/appraisal/report${id ? `?id=${encodeURIComponent(id)}` : ""}`, { cache: "no-store" })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as T & { error?: string };
        if (!alive) return;
        if (r.ok) {
          setData({ id, data: body });
          setError(null);
        } else setError(body.error ?? "error");
      })
      .catch(() => alive && setError("network"));
    return () => {
      alive = false;
    };
  }, [id, refresh]);
  // never the answer to another id (the list and a report have different shapes)
  const data = state && state.id === id ? state.data : null;
  return { data, error, loading: !data && !error };
}
