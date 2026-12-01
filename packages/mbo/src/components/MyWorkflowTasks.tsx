"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Check, ChevronRight, Plus } from "lucide-react";
import { fullName, localeTag, tr, useAccess, useSparkConfig, type User } from "@spark/core";
import { cycleLabel, type Scheda, type SchedaStatus } from "../lib/mbo";
import { schedaStep, taskType, type Role, type TaskType, type Workflow, type WorkflowTask } from "../lib/workflow";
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

type Pending =
  | { kind: "scheda"; key: string; scheda: Scheda; people: User[]; workflow: Workflow; task: WorkflowTask; next?: WorkflowTask }
  /** Someone covered by an active workflow who has no scheda of its cycle yet: the definition step creates it. */
  | { kind: "create"; key: string; person: User; people: User[]; workflow: Workflow; task: WorkflowTask };

/**
 * Profilo → "Le mie attività": the workflow steps waiting for the logged-in user. A scheda follows the
 * workflow it was sent to, or the active workflow of its cycle covering its assignees' company (at the
 * step matching its status); people covered by an active workflow without a scheda yet are at its
 * definition step. A task belongs to its roles (dipendente = the assignees, responsabile = their
 * manager, hr / direzione = whoever may approve their schede beyond the manager, admin = administrators).
 * "Completa" moves the scheda to the next step (and its status along); "Crea scheda" opens a new one.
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
    const companyOf = (id: string) => byId.get(id)?.company;
    const mine = (role: Role, people: User[]) => {
      if (role === "admin") return isAdmin;
      if (!me) return false;
      if (role === "dipendente") return people.some((a) => a.id === me.id);
      if (role === "responsabile") return people.some((a) => a.managerId === me.id);
      // hr / direzione: approval rights on the people beyond being their manager
      return isAdmin || people.some((a) => a.id !== me.id && a.managerId !== me.id && allowed("mbo.schede.approve", a));
    };
    const list: Pending[] = [];
    for (const s of schede) {
      if (s.status === "archiviata") continue;
      const at = schedaStep(s, workflows, companyOf);
      if (!at || at.done || at.workflow.status === "archiviato") continue;
      const people = s.assigneeIds.map((id) => byId.get(id)).filter((u): u is User => !!u);
      if (actors(at.task).some((r) => mine(r, people)))
        list.push({ kind: "scheda", key: s.id, scheda: s, people, workflow: at.workflow, task: at.task, next: at.workflow.tasks[at.index + 1] });
    }
    // active workflows: people in scope with no scheda of the cycle yet
    for (const w of workflows) {
      const def = w.tasks.find((t) => t.type === "definizione");
      if (w.status !== "attivo" || !def) continue;
      const covered = new Set(schede.filter((s) => s.cycle === w.cycle && s.status !== "archiviata").flatMap((s) => s.assigneeIds));
      for (const u of users) {
        if (u.status !== "attivo" || covered.has(u.id) || (w.companies.length && !w.companies.includes(u.company))) continue;
        if (actors(def).some((r) => mine(r, [u]))) list.push({ kind: "create", key: `${w.id}:${u.id}`, person: u, people: [u], workflow: w, task: def });
      }
    }
    return list.sort((a, b) => (a.task.dueDate ?? "9999").localeCompare(b.task.dueDate ?? "9999") || fullName(a.people[0] ?? ({} as User)).localeCompare(fullName(b.people[0] ?? ({} as User))));
  }, [schede, workflows, users, me, isAdmin, allowed]);

  if (!hydrated) return null;

  const complete = (p: Extract<Pending, { kind: "scheda" }>) => {
    const status = STATUS_AFTER[p.task.type];
    updateScheda(p.scheda.id, {
      ...(status && { status }),
      workflow: p.next ? { workflowId: p.workflow.id, taskId: p.next.id, sentAt: today() } : { workflowId: p.workflow.id, taskId: p.task.id, sentAt: today(), done: today() },
    });
    notify(p.next ? tr("Completato: la scheda passa a \"{0}\"", [tr(p.next.title)]) : tr("Completato: workflow concluso"));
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
            const names = p.people.map(fullName);
            return (
              <li key={p.key} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5 last:border-0">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tt.color }} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">
                    {tr(p.task.title)} · {p.kind === "scheda" ? p.scheda.name : tr("{0} · scheda da creare", [fullName(p.person)])}
                  </p>
                  <p className="truncate text-[12px] text-muted">
                    {[
                      `${p.workflow.name} · ${tr(cycleLabel(p.workflow.cycle))}`,
                      p.kind === "scheda" ? names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3}` : "") : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {p.task.dueDate && (
                      <span className={late ? "font-semibold text-red-600" : ""}>
                        {" · "}
                        {tr("Scadenza {0}", [date(p.task.dueDate)])}
                      </span>
                    )}
                  </p>
                </div>
                {p.kind === "scheda" ? (
                  <>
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
                  </>
                ) : (
                  <Link
                    href={`/mbo/schede/nuova?per=${encodeURIComponent(p.person.id)}&ciclo=${encodeURIComponent(p.workflow.cycle)}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-[12px] font-semibold hover:border-brand hover:text-brand"
                  >
                    <Plus className="h-3.5 w-3.5" /> {tr("Crea scheda")}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
