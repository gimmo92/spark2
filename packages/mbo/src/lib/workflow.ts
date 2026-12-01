/** MBO workflows: an ordered list of tasks a cycle goes through (define → approve → measure → letter). */

import { tr } from "@spark/core";
import type { ObjectiveType, Scheda, SchedaItem, SchedaStatus } from "./mbo";

export type TaskType = "definizione" | "approvazione" | "consuntivazione" | "lettera";
export type Role = "dipendente" | "responsabile" | "hr" | "direzione" | "admin";
export type WorkflowStatus = "bozza" | "attivo" | "archiviato";

export interface WorkflowTask {
  id: string;
  type: TaskType;
  title: string;
  owner: Role;
  dueDate?: string; // yyyy-mm-dd
  reminderDays?: number; // remind N days before the due date (0 = off)
  notes?: string;
  // definizione
  allowEmployeeProposal?: boolean;
  /** Objectives already in the scheda when it reaches this step can't be changed or removed (only new ones added). */
  lockExisting?: boolean;
  /** "Eredita dalla tua scheda": whoever defines the objectives can add every objective of their own scheda. */
  inheritOwn?: boolean;
  /** Weight limits of each objective of the scheda while it is in this step (%). */
  minWeight?: number;
  maxWeight?: number;
  /** Objective types allowed in this step; empty / undefined = all. */
  allowedTypes?: ObjectiveType[];
  // approvazione
  approvers?: Role[];
  approvalMode?: "tutti" | "almeno_uno";
  allowChangeRequests?: boolean;
  // consuntivazione
  requireEvidence?: boolean;
  requireReview?: boolean;
  // lettera
  /** Letter template id (Azienda → Gestione Lettere). */
  letterTemplate?: string;
  signers?: Role[];
  electronicSignature?: boolean;
  autoSend?: boolean;
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  cycle: string;
  status: WorkflowStatus;
  /** Companies the workflow applies to; empty = all. */
  companies: string[];
  tasks: WorkflowTask[];
  updatedAt: string;
}

export const TASK_TYPES: { value: TaskType; label: string; short: string; color: string; description: string }[] = [
  { value: "definizione", label: "Definizione obiettivi", short: "Definizione", color: "#2a78d6", description: "Chi assegna gli obiettivi e i pesi nelle schede." },
  { value: "approvazione", label: "Approvazione obiettivi", short: "Approvazione", color: "#eb6834", description: "Chi approva le schede prima che diventino definitive." },
  { value: "consuntivazione", label: "Consuntivazione obiettivi", short: "Consuntivazione", color: "#1baf7a", description: "Chi inserisce i risultati raggiunti a fine periodo." },
  { value: "lettera", label: "Invio e firma lettera", short: "Lettera", color: "#eda100", description: "Invio della lettera al dipendente e raccolta delle firme." },
];
export const taskType = (t: TaskType) => TASK_TYPES.find((x) => x.value === t)!;

export const ROLES: { value: Role; label: string }[] = [
  { value: "dipendente", label: "Dipendente" },
  { value: "responsabile", label: "Responsabile diretto" },
  { value: "hr", label: "HR" },
  { value: "direzione", label: "Direzione" },
  { value: "admin", label: "Amministratore" },
];
export const roleLabel = (r: Role) => ROLES.find((x) => x.value === r)?.label ?? r;

export const WORKFLOW_STATUSES: { value: WorkflowStatus; label: string }[] = [
  { value: "bozza", label: "Bozza" },
  { value: "attivo", label: "Attivo" },
  { value: "archiviato", label: "Archiviato" },
];

let seq = 0;
export const taskId = () => `wt${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Sensible defaults for a new task of the given type. */
export function newTask(type: TaskType): WorkflowTask {
  const base = { id: taskId(), type, title: taskType(type).label, reminderDays: 3 };
  switch (type) {
    case "definizione":
      return { ...base, owner: "responsabile", allowEmployeeProposal: false };
    case "approvazione":
      return { ...base, owner: "responsabile", approvers: ["responsabile", "hr"], approvalMode: "tutti", allowChangeRequests: true };
    case "consuntivazione":
      return { ...base, owner: "responsabile", requireEvidence: false, requireReview: true };
    case "lettera":
      return {
        ...base,
        owner: "hr",
        signers: ["dipendente"],
        electronicSignature: true,
        autoSend: true,
      };
  }
}

export function nextTask(w: Workflow, today = new Date().toISOString().slice(0, 10)) {
  return [...w.tasks].filter((x) => x.dueDate && x.dueDate >= today).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))[0];
}

/** Indexes of tasks whose due date is earlier than a previous task's (likely a mistake). */
export function outOfOrder(tasks: WorkflowTask[]) {
  const bad = new Set<number>();
  let last = "";
  tasks.forEach((x, i) => {
    if (!x.dueDate) return;
    if (last && x.dueDate < last) bad.add(i);
    else last = x.dueDate;
  });
  return bad;
}

/** Limits a "definizione" task sets on a scheda's objectives (none for other tasks). */
export function definitionRules(t: WorkflowTask | undefined) {
  if (t?.type !== "definizione") return undefined;
  const r = { minWeight: t.minWeight, maxWeight: t.maxWeight, types: t.allowedTypes?.length ? t.allowedTypes : undefined };
  return r.minWeight != null || r.maxWeight != null || r.types ? r : undefined;
}

/** What breaks a definizione task's rules for one scheda item, if anything (translated). */
export function itemRuleError(rules: ReturnType<typeof definitionRules>, item: Pick<SchedaItem, "weight">, type: ObjectiveType) {
  if (!rules) return null;
  if (rules.types && !rules.types.includes(type)) return tr("Tipologia di obiettivo non ammessa in questo step");
  const w = Number(item.weight) || 0;
  if (rules.minWeight != null && w < rules.minWeight) return tr("Peso minimo {0}%", [rules.minWeight]);
  if (rules.maxWeight != null && w > rules.maxWeight) return tr("Peso massimo {0}%", [rules.maxWeight]);
  return null;
}

/** Step that fits a scheda's status (default step when a scheda follows a workflow it wasn't sent to). */
export const STEP_FOR: Record<SchedaStatus, TaskType> = {
  bozza: "definizione",
  in_approvazione: "approvazione",
  approvata: "consuntivazione",
  consuntivata: "lettera",
  archiviata: "lettera",
};

/** The active workflow of a cycle that covers a company (empty companies = all). */
export const activeWorkflow = (workflows: Workflow[], cycle: string, company?: string) =>
  workflows.find((w) => w.status === "attivo" && w.tasks.length && w.cycle === cycle && (!w.companies.length || (!!company && w.companies.includes(company))));

/**
 * The workflow step a scheda is at: the one it was sent to ("Invia a workflow"), else, when an active
 * workflow of its cycle covers its assignees' company, its first step.
 * `done`: the workflow was completed.
 */
export function schedaStep(s: Scheda, workflows: Workflow[], companyOf: (userId: string) => string | undefined) {
  if (s.workflow) {
    const workflow = workflows.find((w) => w.id === s.workflow!.workflowId);
    const index = workflow?.tasks.findIndex((t) => t.id === s.workflow!.taskId) ?? -1;
    if (!workflow || index < 0) return undefined;
    return { workflow, task: workflow.tasks[index], index, sent: true, done: !!s.workflow.done };
  }
  const workflow = activeWorkflow(workflows, s.cycle, s.assigneeIds.map(companyOf).find(Boolean));
  if (!workflow) return undefined;
  // not sent yet: the workflow starts from its first step, whatever the scheda's status
  return { workflow, task: workflow.tasks[0], index: 0, sent: false, done: false };
}
