"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useCollection, useData } from "../data/DataProvider";
import { useAccess } from "../access/useAccess";
import { useCore } from "../shell/SparkProvider";
import { tr } from "../i18n/i18n";
import type { User } from "../people/data";
import { ADMIN_LEVEL } from "../access/permissions";
import { WF_DEFINITIONS, WF_RUNS, canStart, privateFieldIds, reportsOf, type FieldValue, type StepInput, type WorkflowDef, type WorkflowRun } from "./model";

const ERRORS: Record<string, string> = {
  forbidden: "Non puoi svolgere questa azione.",
  readonly: "Stai impersonando un utente: sola lettura.",
  closed: "Il workflow è già concluso.",
  state: "Il passaggio è cambiato: ricarica la pagina.",
  input: "Compila i campi obbligatori.",
  not_found: "Workflow non trovato.",
  file: "Allegato non valido o troppo grande.",
};

/** Workflows (definitions), runs and the actions that go through /api/workflow. */
export function useWorkflows() {
  const [defs, setDefs] = useCollection<WorkflowDef>(WF_DEFINITIONS);
  const [runs] = useCollection<WorkflowRun>(WF_RUNS);
  const { applyServer, dataSource } = useData();
  const { users, notify, hydrated } = useCore();
  const { me, isAdmin, allowed, can, levels } = useAccess();

  const canManage = allowed("workflow.manage");
  const canApprove = canManage && allowed("workflow.approve");
  /** Waiting for approval, oldest first. */
  const pending = useMemo(() => defs.filter((d) => d.review && d.status !== "archiviato").sort((a, b) => a.review!.at.localeCompare(b.review!.at)), [defs]);
  /** HR of the workflows, as the server computes it. */
  const hr = useMemo(() => {
    const active = users.filter((u) => u.status !== "disattivato");
    const list = active.filter((u) => u.level !== ADMIN_LEVEL && can(u, "workflow.hr"));
    return (list.length ? list : active.filter((u) => u.level === ADMIN_LEVEL)).map((u) => u.id);
    // levels: the checker changes with them
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, can, levels]);
  const isHr = isAdmin || (!!me && (hr.includes(me.id) || allowed("workflow.hr")));
  const reports = useMemo(() => (me ? reportsOf(me.id, users) : new Set<string>()), [me, users]);
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const saveDef = useCallback((d: WorkflowDef) => setDefs((prev) => (prev.some((x) => x.id === d.id) ? prev.map((x) => (x.id === d.id ? d : x)) : [d, ...prev])), [setDefs]);
  const removeDef = useCallback((id: string) => setDefs((prev) => prev.filter((x) => x.id !== id)), [setDefs]);

  const call = useCallback(
    async (body: unknown): Promise<WorkflowRun[] | null> => {
      if (dataSource !== "db") {
        notify(tr("I workflow funzionano solo con il database collegato."));
        return null;
      }
      const r = await fetch("/api/workflow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
      const res = (await r?.json().catch(() => ({}))) as { runs?: WorkflowRun[]; error?: string };
      if (!r?.ok || !res.runs) {
        notify(tr(ERRORS[res?.error ?? ""] ?? "Operazione non riuscita: riprova."));
        return null;
      }
      applyServer(WF_RUNS, res.runs);
      return res.runs;
    },
    [dataSource, notify, applyServer],
  );

  const start = useCallback((workflowId: string, subjectIds?: string[]) => call({ start: { workflowId, subjectIds } }), [call]);
  const complete = useCallback((runId: string, input: StepInput) => call({ complete: { runId, ...input } }), [call]);
  const cancel = useCallback((runId: string, note?: string) => call({ cancel: { runId, note } }), [call]);
  const reassign = useCallback((runId: string, to: string, note?: string) => call({ reassign: { runId, to, note } }), [call]);

  /** Published workflows the user may start (for themselves, their reports, or anyone as HR). */
  const startable = useMemo(
    () =>
      me || isAdmin
        ? defs.filter((d) => d.status === "pubblicato" && (canStart(d, me?.id ?? "", me?.id, isHr, reports) || canStart(d, me?.id ?? "", [...reports][0], isHr, reports) || canStart(d, me?.id ?? "", undefined, isHr, reports)))
        : [],
    [defs, me, isAdmin, isHr, reports],
  );

  /** Runs waiting for the user. */
  const myTasks = useMemo(() => (me ? runs.filter((r) => r.status === "in_corso" && r.current?.assignees.includes(me.id)) : []), [runs, me]);

  const nameOf = useCallback((id?: string) => {
    const u = id ? userById.get(id) : undefined;
    return u ? `${u.firstName} ${u.lastName}` : "—";
  }, [userById]);

  return { defs, runs, saveDef, removeDef, start, complete, cancel, reassign, startable, myTasks, canManage, canApprove, pending, isHr, reports, me, users: users as User[], userById, nameOf, hydrated };
}

/** Reserved values of a run the user may see (fetched from the server, never in the data store). */
export function usePrivateValues(run: Pick<WorkflowRun, "id" | "steps" | "history"> | undefined) {
  const [values, setValues] = useState<Record<string, FieldValue>>({});
  const has = !!run && privateFieldIds(run.steps).length > 0;
  const runId = run?.id;
  const version = run?.history.length ?? 0;
  useEffect(() => {
    if (!has || !runId) return;
    let live = true;
    fetch(`/api/workflow?private=${encodeURIComponent(runId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((res: { values?: Record<string, FieldValue> } | null) => live && setValues(res?.values ?? {}))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [has, runId, version]);
  return has ? values : {};
}
