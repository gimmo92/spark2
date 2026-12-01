"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Check, ChevronRight } from "lucide-react";
import { fullName, localeTag, tr, useAccess, useSparkConfig, type User } from "@spark/core";
import type { Scheda, SchedaStatus } from "../lib/mbo";
import { taskType, type Role, type TaskType, type Workflow, type WorkflowTask } from "../lib/workflow";
import { useMbo } from "../store";

const today = () => new Date().toISOString().slice(0, 10);
const date = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(localeTag(), { timeZone: "UTC" });

/** Status a scheda reaches when a task of this type is completed. */
const STATUS_AFTER: Partial<Record<TaskType, SchedaStatus>> = {
  definizione: "in_approvazione",
  approvazione: "approvata",
  consuntivazione: "consuntivata",
};

/** Roles that must act on a task: the approvers for an approval, else the task owner. */
const actors = (t: WorkflowTask): Role[] => (t.type === "approvazione" && t.approvers?.length ? t.approvers : [t.owner]);

interface Pending {
  scheda: Scheda;
  workflow: Workflow;
  task: WorkflowTask;
  next?: WorkflowTask;
}

/**
 * Profilo → "Le mie attività": the workflow steps waiting for the logged-in user. A scheda sent to a
 * workflow sits at one task; the task belongs to its roles (dipendente = the scheda's assignees,
 * responsabile = their manager, hr / direzione = whoever may approve their schede beyond the manager,
 * admin = administrators). "Completa" moves the scheda to the next task (and its status along).
 */
export function MyWorkflowTasks() {
  const { modules } = useSparkConfig();
  if (!modules.some((m) => m.id === "mbo")) return null;
  return <TaskList />;
}

function TaskList() {
  const { schede, workflows, users, updateScheda, notify, hydrated } = useMbo();
  const { me, isAdmin, allowed } = useAccess();

  const pending = useMemo(() => {
    const byId = new Map(users.map((u) => [u.id, u]));
    const assignees = (s: Scheda) => s.assigneeIds.map((id) => byId.get(id)).filter((u): u is User => !!u);
    const mine = (role: Role, s: Scheda) => {
      if (role === "admin") return isAdmin;
      if (!me) return false;
      if (role === "dipendente") return s.assigneeIds.includes(me.id);
      if (role === "responsabile") return assignees(s).some((a) => a.managerId === me.id);
      // hr / direzione: approval rights on the assignees beyond being their manager
      return isAdmin || assignees(s).some((a) => a.id !== me.id && a.managerId !== me.id && allowed("mbo.schede.approve", a));
    };
    const list: Pending[] = [];
    for (const s of schede) {
      if (!s.workflow || s.workflow.done || s.status === "archiviata") continue;
      const w = workflows.find((x) => x.id === s.workflow!.workflowId);
      const i = w?.tasks.findIndex((t) => t.id === s.workflow!.taskId) ?? -1;
      if (!w || i < 0 || w.status === "archiviato") continue;
      const task = w.tasks[i];
      if (actors(task).some((r) => mine(r, s))) list.push({ scheda: s, workflow: w, task, next: w.tasks[i + 1] });
    }
    return list.sort((a, b) => (a.task.dueDate ?? "9999").localeCompare(b.task.dueDate ?? "9999"));
  }, [schede, workflows, users, me, isAdmin, allowed]);

  if (!hydrated) return null;

  const complete = ({ scheda, task, next }: Pending) => {
    const status = STATUS_AFTER[task.type];
    updateScheda(scheda.id, {
      ...(status && { status }),
      workflow: next ? { workflowId: scheda.workflow!.workflowId, taskId: next.id, sentAt: today() } : { ...scheda.workflow!, done: today() },
    });
    notify(next ? tr("Completato: la scheda passa a \"{0}\"", [tr(next.title)]) : tr("Completato: workflow concluso"));
  };

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Le mie attività")}</p>
        {pending.length > 0 && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold tabular-nums text-brand">{pending.length}</span>}
      </div>
      {pending.length === 0 ? (
        <p className="px-4 py-5 text-center text-[12.5px] text-muted">{tr("Nessuna attività da completare")}</p>
      ) : (
        <ul>
          {pending.map((p) => {
            const tt = taskType(p.task.type);
            const late = p.task.dueDate && p.task.dueDate < today();
            const people = p.scheda.assigneeIds
              .map((id) => users.find((u) => u.id === id))
              .filter((u): u is User => !!u)
              .map(fullName);
            return (
              <li key={p.scheda.id} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5 last:border-0">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tt.color }} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">
                    {tr(p.task.title)} · {p.scheda.name}
                  </p>
                  <p className="truncate text-[12px] text-muted">
                    {[p.workflow.name, people.slice(0, 3).join(", ") + (people.length > 3 ? ` +${people.length - 3}` : "")].filter(Boolean).join(" · ")}
                    {p.task.dueDate && (
                      <span className={late ? "font-semibold text-red-600" : ""}>
                        {" · "}
                        {tr("Scadenza {0}", [date(p.task.dueDate)])}
                      </span>
                    )}
                  </p>
                </div>
                <Link href={`/mbo/schede/${p.scheda.id}`} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold text-brand hover:bg-brand-soft">
                  {tr("Apri")} <ChevronRight className="h-3.5 w-3.5" />
                </Link>
                <button
                  type="button"
                  onClick={() => complete(p)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-[12px] font-semibold hover:border-brand hover:text-brand"
                >
                  <Check className="h-3.5 w-3.5" /> {tr("Completa")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
