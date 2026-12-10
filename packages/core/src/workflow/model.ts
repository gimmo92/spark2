/**
 * Workflow engine (core, module id "workflow"): HR composes a process from blocks (form, approval,
 * condition, wait, notification, letter, payroll update) and starts it for one or more people. Pure
 * logic shared by the browser (editor, preview) and the server route that moves runs forward.
 *
 * A workflow is a vertical list of steps; a condition holds two lists (yes / no) and the flow goes on
 * after it once the branch ends. Every run keeps a copy of the steps it was started with, so editing a
 * published workflow only changes the runs started afterwards.
 */
import type { Doc } from "../config";
import type { User } from "../people/data";

export const WF_DEFINITIONS = "wfDefinitions";
export const WF_RUNS = "wfRuns";

/** Who does a step. "hr" = people with "workflow.hr" (admins when nobody has it). */
export type WfRole = "richiedente" | "persona" | "responsabile" | "responsabile2" | "hr" | "utente";

export type FieldType = "testo" | "testo_lungo" | "numero" | "importo" | "percentuale" | "data" | "si_no" | "scelta";

export interface WfField {
  id: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** Choices of a "scelta" field. */
  options?: string[];
}

interface StepBase {
  id: string;
  title: string;
}

/** Who does a task: a role, or one person (`role: "utente"`). */
export interface Assignment {
  role: WfRole;
  userId?: string;
  /** Days to complete it from when it opens (shown as due date, reminders when late). */
  dueDays?: number;
}

export type WfStep =
  | (StepBase & { kind: "modulo"; fields: WfField[]; description?: string } & Assignment)
  | (StepBase & { kind: "approvazione"; description?: string; onReject: "fine" | "indietro" } & Assignment)
  | (StepBase & { kind: "condizione"; field: string; op: CondOp; value: string; yes: WfStep[]; no: WfStep[] })
  | (StepBase & { kind: "scadenza"; mode: "giorni" | "data"; days?: number; field?: string })
  | (StepBase & { kind: "notifica"; to: WfRole[]; userId?: string; subject: string; text: string })
  | (StepBase & { kind: "lettera"; template?: string } & Assignment)
  | (StepBase & { kind: "gestionale"; description?: string } & Assignment);

export type StepKind = WfStep["kind"];
export type CondOp = "gt" | "gte" | "lt" | "lte" | "eq" | "ne" | "si" | "no" | "contiene";

export type WfStatus = "bozza" | "pubblicato" | "archiviato";
/** Who may start a run: each person for themselves, managers for their reports, HR for anyone. */
export type Starter = "dipendente" | "responsabile" | "hr";

export interface WorkflowDef extends Doc {
  name: string;
  description?: string;
  status: WfStatus;
  /** The run is about a person (a raise, a training request…): picked when starting. */
  aboutPerson: boolean;
  starters: Starter[];
  steps: WfStep[];
  /** Module that provides it (templates of a module); undefined = workflow personalizzato. */
  module?: string;
  createdAt: string;
  updatedAt?: string;
  publishedAt?: string;
}

export type RunStatus = "in_corso" | "completato" | "respinto" | "annullato";
export type FieldValue = string | number | boolean;

export interface RunEvent {
  stepId: string;
  kind: StepKind | "avvio" | "annullato";
  title: string;
  by?: string;
  at: string;
  decision?: "approvato" | "respinto" | "fatto";
  note?: string;
  /** Condition: branch taken. */
  branch?: "si" | "no";
  /** Notification: people emailed. */
  sentTo?: string[];
}

export interface RunCurrent {
  stepId: string;
  assignees: string[];
  since: string;
  due?: string;
  /** Wait step: date the flow moves on by itself. */
  until?: string;
  reminded?: boolean;
}

export interface WorkflowRun extends Doc {
  workflowId: string;
  name: string;
  /** Copy of the steps the run was started with. */
  steps: WfStep[];
  subjectId?: string;
  startedBy: string;
  startedAt: string;
  status: RunStatus;
  current: RunCurrent | null;
  values: Record<string, FieldValue>;
  history: RunEvent[];
  /** Everyone who started, is the subject of or had a task in the run: they can read it. */
  participants: string[];
  endedAt?: string;
}

/** An email the server sends after a move (user ids; the route resolves addresses). */
export interface WfEmail {
  to: string[];
  subject: string;
  text: string;
}

// ----- catalog -----

export const ROLES: { value: WfRole; label: string }[] = [
  { value: "richiedente", label: "Chi avvia" },
  { value: "persona", label: "La persona interessata" },
  { value: "responsabile", label: "Responsabile" },
  { value: "responsabile2", label: "Responsabile del responsabile" },
  { value: "hr", label: "HR" },
  { value: "utente", label: "Una persona specifica" },
];
export const roleLabel = (r: WfRole) => ROLES.find((x) => x.value === r)?.label ?? r;

export const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: "testo", label: "Testo" },
  { value: "testo_lungo", label: "Testo lungo" },
  { value: "numero", label: "Numero" },
  { value: "importo", label: "Importo (€)" },
  { value: "percentuale", label: "Percentuale" },
  { value: "data", label: "Data" },
  { value: "si_no", label: "Sì / No" },
  { value: "scelta", label: "Scelta" },
];
export const NUMERIC: FieldType[] = ["numero", "importo", "percentuale"];

export const OPS: { value: CondOp; label: string; types: "num" | "bool" | "text" | "any" }[] = [
  { value: "gt", label: "maggiore di", types: "num" },
  { value: "gte", label: "almeno", types: "num" },
  { value: "lt", label: "minore di", types: "num" },
  { value: "lte", label: "al massimo", types: "num" },
  { value: "eq", label: "uguale a", types: "any" },
  { value: "ne", label: "diverso da", types: "any" },
  { value: "contiene", label: "contiene", types: "text" },
  { value: "si", label: "è Sì", types: "bool" },
  { value: "no", label: "è No", types: "bool" },
];

export const STEP_KINDS: { kind: StepKind; label: string; color: string }[] = [
  { kind: "modulo", label: "Modulo", color: "#10b981" },
  { kind: "approvazione", label: "Approvazione", color: "#3b6cf6" },
  { kind: "condizione", label: "Condizione", color: "#f59e0b" },
  { kind: "scadenza", label: "Scadenza", color: "#8b5cf6" },
  { kind: "notifica", label: "Notifica", color: "#ec4899" },
  { kind: "lettera", label: "Lettera", color: "#0ea5e9" },
  { kind: "gestionale", label: "Aggiorna gestionale", color: "#64748b" },
];
export const kindInfo = (k: StepKind) => STEP_KINDS.find((s) => s.kind === k)!;

export const STARTERS: { value: Starter; label: string }[] = [
  { value: "dipendente", label: "Ogni dipendente, per sé" },
  { value: "responsabile", label: "I responsabili, per i loro collaboratori" },
  { value: "hr", label: "HR, per chiunque" },
];

export const RUN_STATUSES: { value: RunStatus; label: string }[] = [
  { value: "in_corso", label: "In corso" },
  { value: "completato", label: "Completato" },
  { value: "respinto", label: "Respinto" },
  { value: "annullato", label: "Annullato" },
];

/** Steps that wait for a person (the others run by themselves). */
export const isTask = (s: WfStep): s is Extract<WfStep, { role: WfRole }> => "role" in s;

// ----- building -----

export const wfId = (p = "s") => `${p}-${Math.random().toString(36).slice(2, 9)}`;

export function newStep(kind: StepKind): WfStep {
  const id = wfId();
  switch (kind) {
    case "modulo":
      return { id, kind, title: "Modulo", role: "richiedente", fields: [{ id: wfId("f"), label: "Note", type: "testo_lungo" }] };
    case "approvazione":
      return { id, kind, title: "Approvazione", role: "responsabile", onReject: "fine", dueDays: 7 };
    case "condizione":
      return { id, kind, title: "Condizione", field: "", op: "gt", value: "", yes: [], no: [] };
    case "scadenza":
      return { id, kind, title: "Attesa", mode: "giorni", days: 7 };
    case "notifica":
      return { id, kind, title: "Notifica", to: ["persona"], subject: "{workflow}", text: "Ciao, ti aggiorniamo su {workflow}." };
    case "lettera":
      return { id, kind, title: "Lettera al dipendente", role: "hr" };
    case "gestionale":
      return { id, kind, title: "Aggiorna gestionale", role: "hr", description: "" };
  }
}

/** Every step of a flow, branches included, in order. */
export function allSteps(steps: WfStep[]): WfStep[] {
  return steps.flatMap((s) => (s.kind === "condizione" ? [s, ...allSteps(s.yes), ...allSteps(s.no)] : [s]));
}

export const findStep = (steps: WfStep[], id: string) => allSteps(steps).find((s) => s.id === id);

/** Form fields filled before `stepId` along any path (usable by conditions, waits, letters). */
export function fieldsBefore(steps: WfStep[], stepId?: string): WfField[] {
  const out: WfField[] = [];
  const walk = (list: WfStep[]): boolean => {
    for (const s of list) {
      if (s.id === stepId) return true;
      if (s.kind === "modulo") out.push(...s.fields);
      if (s.kind === "condizione" && (walk(s.yes) || walk(s.no))) return true;
    }
    return false;
  };
  walk(steps);
  return out;
}

export const allFields = (steps: WfStep[]) => allSteps(steps).flatMap((s) => (s.kind === "modulo" ? s.fields : []));

/** Tree edits (immutable): map every step, remove one, insert into a list. */
export function mapSteps(steps: WfStep[], fn: (s: WfStep) => WfStep): WfStep[] {
  return steps.map((s) => {
    const next = fn(s);
    return next.kind === "condizione" ? { ...next, yes: mapSteps(next.yes, fn), no: mapSteps(next.no, fn) } : next;
  });
}
export function removeStep(steps: WfStep[], id: string): WfStep[] {
  return steps.filter((s) => s.id !== id).map((s) => (s.kind === "condizione" ? { ...s, yes: removeStep(s.yes, id), no: removeStep(s.no, id) } : s));
}
/** Where a step goes: a list (root or a condition's branch) and an index. */
export type Slot = { parent?: string; branch?: "yes" | "no"; index: number };
export function insertStep(steps: WfStep[], step: WfStep, slot: Slot): WfStep[] {
  if (!slot.parent) {
    const out = [...steps];
    out.splice(slot.index, 0, step);
    return out;
  }
  return steps.map((s) => {
    if (s.kind !== "condizione") return s;
    if (s.id === slot.parent) {
      const list = [...s[slot.branch ?? "yes"]];
      list.splice(slot.index, 0, step);
      return { ...s, [slot.branch ?? "yes"]: list };
    }
    return { ...s, yes: insertStep(s.yes, step, slot), no: insertStep(s.no, step, slot) };
  });
}
/** Slot of a step (to move it: remove, then insert where it lands). */
export function slotOf(steps: WfStep[], id: string, parent?: string, branch?: "yes" | "no"): Slot | undefined {
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.id === id) return { parent, branch, index: i };
    if (s.kind === "condizione") {
      const found = slotOf(s.yes, id, s.id, "yes") ?? slotOf(s.no, id, s.id, "no");
      if (found) return found;
    }
  }
  return undefined;
}

/** What blocks publishing (Italian, translated where shown). */
export function validate(def: Pick<WorkflowDef, "name" | "steps" | "starters" | "aboutPerson">): { stepId?: string; message: string }[] {
  const out: { stepId?: string; message: string }[] = [];
  if (!def.name.trim()) out.push({ message: "Dai un nome al workflow" });
  if (!def.starters.length) out.push({ message: "Scegli chi può avviarlo" });
  if (!def.steps.length) out.push({ message: "Aggiungi almeno un blocco" });
  if (!allSteps(def.steps).some(isTask)) out.push({ message: "Serve almeno un blocco svolto da una persona" });
  for (const s of allSteps(def.steps)) {
    if (!s.title.trim()) out.push({ stepId: s.id, message: "Blocco senza titolo" });
    if (isTask(s) && s.role === "utente" && !s.userId) out.push({ stepId: s.id, message: "{0}: scegli la persona" });
    if (isTask(s) && s.role === "persona" && !def.aboutPerson) out.push({ stepId: s.id, message: "{0}: il workflow non riguarda una persona" });
    if (s.kind === "modulo" && !s.fields.length) out.push({ stepId: s.id, message: "{0}: aggiungi almeno un campo" });
    if (s.kind === "modulo" && s.fields.some((f) => !f.label.trim())) out.push({ stepId: s.id, message: "{0}: un campo è senza nome" });
    if (s.kind === "modulo" && s.fields.some((f) => f.type === "scelta" && !f.options?.filter(Boolean).length)) out.push({ stepId: s.id, message: "{0}: aggiungi le opzioni della scelta" });
    if (s.kind === "condizione") {
      const f = fieldsBefore(def.steps, s.id).find((x) => x.id === s.field);
      if (!f) out.push({ stepId: s.id, message: "{0}: scegli un campo di un modulo precedente" });
      else if (s.op !== "si" && s.op !== "no" && s.value === "") out.push({ stepId: s.id, message: "{0}: indica il valore" });
    }
    if (s.kind === "scadenza" && s.mode === "data" && !fieldsBefore(def.steps, s.id).some((f) => f.id === s.field && f.type === "data"))
      out.push({ stepId: s.id, message: "{0}: scegli un campo data di un modulo precedente" });
    if (s.kind === "scadenza" && s.mode === "giorni" && !(Number(s.days) > 0)) out.push({ stepId: s.id, message: "{0}: indica i giorni" });
    if (s.kind === "notifica" && !s.to.length) out.push({ stepId: s.id, message: "{0}: scegli a chi scrivere" });
    if (s.kind === "notifica" && s.to.includes("utente") && !s.userId) out.push({ stepId: s.id, message: "{0}: scegli la persona" });
    if (s.kind === "notifica" && s.to.includes("persona") && !def.aboutPerson) out.push({ stepId: s.id, message: "{0}: il workflow non riguarda una persona" });
    if (s.kind === "lettera" && !s.template) out.push({ stepId: s.id, message: "{0}: scegli il modello di lettera" });
  }
  return out;
}

// ----- running -----

/** Context the engine needs: people, and who counts as HR. */
export interface EngineCtx {
  users: Pick<User, "id" | "firstName" | "lastName" | "managerId" | "status">[];
  hr: string[];
  now: string;
  orgName?: string;
}

const addDays = (iso: string, days: number) => new Date(new Date(iso).getTime() + days * 86400000).toISOString();
const name = (ctx: EngineCtx, id?: string) => {
  const u = ctx.users.find((x) => x.id === id);
  return u ? `${u.firstName} ${u.lastName}` : "";
};

/** People of a role in a run (empty when the role has nobody, e.g. no manager). */
export function resolveRole(role: WfRole, run: Pick<WorkflowRun, "startedBy" | "subjectId">, ctx: EngineCtx, userId?: string): string[] {
  const active = (id?: string) => (id && ctx.users.some((u) => u.id === id && u.status !== "disattivato") ? [id] : []);
  const managerOf = (id?: string) => ctx.users.find((u) => u.id === id)?.managerId;
  const person = run.subjectId ?? run.startedBy;
  switch (role) {
    case "richiedente":
      return active(run.startedBy);
    case "persona":
      return active(run.subjectId);
    case "responsabile":
      return active(managerOf(person));
    case "responsabile2":
      return active(managerOf(managerOf(person)));
    case "hr":
      return ctx.hr;
    case "utente":
      return active(userId);
  }
}

/** Assignees of a task: its role, else HR (a step never stays without anyone). */
const assigneesOf = (s: Extract<WfStep, { role: WfRole }>, run: WorkflowRun, ctx: EngineCtx) => {
  const ids = resolveRole(s.role, run, ctx, s.userId);
  return ids.length ? ids : ctx.hr;
};

/** Step that follows `id` (after a branch ends, the step after its condition), or undefined at the end. */
export function stepAfter(steps: WfStep[], id: string): WfStep | undefined {
  const walk = (list: WfStep[], after?: WfStep): WfStep | undefined | null => {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const next = list[i + 1] ?? after;
      if (s.id === id) return next ?? undefined;
      if (s.kind === "condizione") {
        for (const b of [s.yes, s.no]) {
          const r = walk(b, next);
          if (r !== null) return r;
        }
      }
    }
    return null;
  };
  return walk(steps) ?? undefined;
}

const numberOf = (v: FieldValue | undefined) => (typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/\./g, "").replace(",", ".")) : NaN);

export function testCondition(s: Extract<WfStep, { kind: "condizione" }>, values: Record<string, FieldValue>): boolean {
  const v = values[s.field];
  if (s.op === "si") return v === true || v === "si";
  if (s.op === "no") return v === false || v === "no" || v === undefined;
  const a = numberOf(v);
  const b = numberOf(s.value);
  const numeric = !Number.isNaN(a) && !Number.isNaN(b) && typeof v !== "boolean";
  const text = String(v ?? "").trim().toLowerCase();
  const want = s.value.trim().toLowerCase();
  switch (s.op) {
    case "gt":
      return numeric && a > b;
    case "gte":
      return numeric && a >= b;
    case "lt":
      return numeric && a < b;
    case "lte":
      return numeric && a <= b;
    case "eq":
      return numeric ? a === b : text === want;
    case "ne":
      return numeric ? a !== b : text !== want;
    case "contiene":
      return text.includes(want);
  }
}

/** Text of a value as shown in emails and lists. */
export function valueText(f: WfField | undefined, v: FieldValue | undefined): string {
  if (v === undefined || v === "") return "—";
  if (f?.type === "si_no") return v === true || v === "si" ? "Sì" : "No";
  if (f?.type === "importo") return `${numberOf(v).toLocaleString("it-IT", { maximumFractionDigits: 2 })} €`;
  if (f?.type === "percentuale") return `${numberOf(v).toLocaleString("it-IT", { maximumFractionDigits: 2 })}%`;
  if (f?.type === "data" && typeof v === "string") return new Date(v).toLocaleDateString("it-IT");
  return String(v);
}

/** {persona}, {richiedente}, {workflow}, {azienda} and {<field label>} in a notification text. */
export function fillText(text: string, run: WorkflowRun, ctx: EngineCtx): string {
  const fields = allFields(run.steps);
  const vars: Record<string, string> = {
    persona: name(ctx, run.subjectId ?? run.startedBy),
    richiedente: name(ctx, run.startedBy),
    workflow: run.name,
    azienda: ctx.orgName ?? "",
  };
  for (const f of fields) vars[f.label.trim().toLowerCase()] = valueText(f, run.values[f.id]);
  return text.replace(/\{([^{}]+)\}/g, (m, k: string) => vars[k.trim().toLowerCase()] ?? m);
}

type Move = { run: WorkflowRun; emails: WfEmail[] };

/**
 * Run the flow from `step` on: automatic steps (conditions, notifications, waits already due) are done
 * at once, until a step needs a person or a wait date is in the future, or the flow ends.
 */
function enter(run: WorkflowRun, step: WfStep | undefined, ctx: EngineCtx, emails: WfEmail[]): WorkflowRun {
  let r = run;
  let s = step;
  for (let guard = 0; guard < 500; guard++) {
    if (!s) return { ...r, status: "completato", current: null, endedAt: ctx.now };
    if (s.kind === "condizione") {
      const yes = testCondition(s, r.values);
      r = { ...r, history: [...r.history, { stepId: s.id, kind: s.kind, title: s.title, at: ctx.now, branch: yes ? "si" : "no" }] };
      const branch = yes ? s.yes : s.no;
      s = branch[0] ?? stepAfter(r.steps, s.id);
      continue;
    }
    if (s.kind === "notifica") {
      const n = s;
      const to = [...new Set(n.to.flatMap((role) => resolveRole(role, r, ctx, n.userId)))];
      if (to.length) emails.push({ to, subject: fillText(s.subject, r, ctx), text: fillText(s.text, r, ctx) });
      r = { ...r, participants: [...new Set([...r.participants, ...to])], history: [...r.history, { stepId: s.id, kind: s.kind, title: s.title, at: ctx.now, sentTo: to }] };
      s = stepAfter(r.steps, s.id);
      continue;
    }
    if (s.kind === "scadenza") {
      const base = s.mode === "data" ? String(r.values[s.field ?? ""] ?? "") : addDays(ctx.now, Number(s.days) || 0);
      const until = base && !Number.isNaN(new Date(base).getTime()) ? new Date(base).toISOString() : ctx.now;
      if (until > ctx.now) return { ...r, current: { stepId: s.id, assignees: [], since: ctx.now, until } };
      r = { ...r, history: [...r.history, { stepId: s.id, kind: s.kind, title: s.title, at: ctx.now }] };
      s = stepAfter(r.steps, s.id);
      continue;
    }
    // a task: wait for its people
    const assignees = assigneesOf(s, r, ctx);
    const due = s.dueDays ? addDays(ctx.now, s.dueDays) : undefined;
    emails.push({
      to: assignees,
      subject: `${r.name}: ${s.title}`,
      text: `Hai un'attività da svolgere: "${s.title}" nel workflow "${r.name}"${r.subjectId ? ` per ${name(ctx, r.subjectId)}` : ""}.`,
    });
    return { ...r, participants: [...new Set([...r.participants, ...assignees])], current: { stepId: s.id, assignees, since: ctx.now, ...(due && { due }) } };
  }
  return r;
}

/** A new run of a published workflow, already moved to its first task. */
export function startRun(def: WorkflowDef, by: string, subjectId: string | undefined, ctx: EngineCtx, id = wfId("run")): Move {
  const subject = ctx.users.find((u) => u.id === subjectId);
  const base: WorkflowRun = {
    id,
    workflowId: def.id,
    name: def.name,
    steps: def.steps,
    ...(subjectId && { subjectId }),
    startedBy: by,
    startedAt: ctx.now,
    status: "in_corso",
    current: null,
    values: {},
    history: [{ stepId: "avvio", kind: "avvio", title: subject ? `Avviato per ${subject.firstName} ${subject.lastName}` : "Avviato", by, at: ctx.now }],
    participants: [...new Set([by, ...(subjectId ? [subjectId] : [])])],
  };
  const emails: WfEmail[] = [];
  return { run: enter(base, def.steps[0], ctx, emails), emails };
}

export type StepInput = { values?: Record<string, FieldValue>; decision?: "approvato" | "respinto"; note?: string };

/** Problems with what a person sends for the current step (Italian), empty when fine. */
export function inputErrors(step: WfStep, input: StepInput): string[] {
  if (step.kind === "modulo") {
    const out: string[] = [];
    for (const f of step.fields) {
      const v = input.values?.[f.id];
      const empty = v === undefined || v === "" || (typeof v === "number" && Number.isNaN(v));
      if (f.required && empty && f.type !== "si_no") out.push(f.label);
      if (!empty && NUMERIC.includes(f.type) && Number.isNaN(numberOf(v))) out.push(f.label);
    }
    return out;
  }
  if (step.kind === "approvazione" && input.decision !== "approvato" && input.decision !== "respinto") return ["Decisione"];
  return [];
}

/** The last form step before `stepId` on the path taken (target of "rimanda indietro"). */
function previousForm(run: WorkflowRun, stepId: string): Extract<WfStep, { kind: "modulo" }> | undefined {
  const done = new Set(run.history.map((h) => h.stepId));
  const before = allSteps(run.steps);
  const idx = before.findIndex((s) => s.id === stepId);
  for (let i = idx - 1; i >= 0; i--) {
    const s = before[i];
    if (s.kind === "modulo" && done.has(s.id)) return s;
  }
  return undefined;
}

/** A person completes the current task. Throws on a wrong state (the route answers 409 / 403). */
export function completeStep(run: WorkflowRun, by: string, input: StepInput, ctx: EngineCtx): Move {
  if (run.status !== "in_corso" || !run.current) throw new Error("closed");
  const step = findStep(run.steps, run.current.stepId);
  if (!step || !isTask(step)) throw new Error("state");
  if (!run.current.assignees.includes(by)) throw new Error("forbidden");
  if (inputErrors(step, input).length) throw new Error("input");
  const emails: WfEmail[] = [];
  const values = { ...run.values };
  if (step.kind === "modulo") for (const f of step.fields) if (input.values && f.id in input.values) values[f.id] = input.values[f.id];
  const decision = step.kind === "approvazione" ? input.decision : "fatto";
  const event: RunEvent = { stepId: step.id, kind: step.kind, title: step.title, by, at: ctx.now, decision, ...(input.note?.trim() && { note: input.note.trim() }) };
  let r: WorkflowRun = { ...run, values, history: [...run.history, event], current: null };
  if (step.kind === "approvazione" && decision === "respinto") {
    const back = step.onReject === "indietro" ? previousForm(run, step.id) : undefined;
    if (!back) {
      const to = r.participants.filter((id) => id !== by);
      emails.push({ to, subject: `${r.name}: respinto`, text: `"${step.title}" è stato respinto da ${name(ctx, by)}${event.note ? `: ${event.note}` : "."}` });
      return { run: { ...r, status: "respinto", endedAt: ctx.now }, emails };
    }
    return { run: enter(r, back, ctx, emails), emails };
  }
  r = enter(r, stepAfter(r.steps, step.id), ctx, emails);
  if (r.status === "completato") emails.push({ to: [r.startedBy].filter((id) => id !== by), subject: `${r.name}: completato`, text: `Il workflow "${r.name}" è completato.` });
  return { run: r, emails };
}

/** Daily check (cron, and whenever a run is touched): waits whose date has come move on. */
export function tick(run: WorkflowRun, ctx: EngineCtx): Move | null {
  if (run.status !== "in_corso" || !run.current?.until || run.current.until > ctx.now) return null;
  const step = findStep(run.steps, run.current.stepId);
  const emails: WfEmail[] = [];
  const r: WorkflowRun = { ...run, current: null, history: [...run.history, { stepId: run.current.stepId, kind: "scadenza", title: step?.title ?? "", at: ctx.now }] };
  return { run: enter(r, stepAfter(r.steps, run.current.stepId), ctx, emails), emails };
}

export function cancelRun(run: WorkflowRun, by: string, note: string | undefined, now: string): WorkflowRun {
  return { ...run, status: "annullato", current: null, endedAt: now, history: [...run.history, { stepId: "annullato", kind: "annullato", title: "Annullato", by, at: now, ...(note?.trim() && { note: note.trim() }) }] };
}

/** Can `me` start `def` for `subject`? (`isHr`: HR or admin; `reports`: ids below me in the org chart). */
export function canStart(def: Pick<WorkflowDef, "starters" | "aboutPerson" | "status">, me: string, subject: string | undefined, isHr: boolean, reports: Set<string>): boolean {
  if (def.status !== "pubblicato") return false;
  if (isHr && def.starters.includes("hr")) return true;
  if (!def.aboutPerson) return def.starters.includes("dipendente") || (def.starters.includes("responsabile") && reports.size > 0);
  if (!subject) return false;
  if (subject === me) return def.starters.includes("dipendente");
  return def.starters.includes("responsabile") && reports.has(subject);
}

/** Everyone below `id` in the org chart (managerId chain). */
export function reportsOf(id: string, users: Pick<User, "id" | "managerId">[]): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const m = stack.pop()!;
    for (const u of users) if (u.managerId === m && !out.has(u.id) && u.id !== id) {
      out.add(u.id);
      stack.push(u.id);
    }
  }
  return out;
}

/** Letter variable of a form field: {{label_in_snake_case}} (accents dropped). */
export const fieldKey = (label: string) =>
  label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

/** Values of a run's form fields as letter variables. */
export function runLetterValues(run: Pick<WorkflowRun, "steps" | "values">): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of allFields(run.steps)) {
    const k = fieldKey(f.label);
    if (k) out[k] = valueText(f, run.values[f.id]);
  }
  return out;
}
