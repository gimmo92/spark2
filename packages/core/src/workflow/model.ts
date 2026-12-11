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

export type FieldType = "testo" | "testo_lungo" | "numero" | "importo" | "percentuale" | "data" | "si_no" | "scelta" | "persona" | "allegato" | "tabella" | "calcolato";

/** Data of a person a field can be prefilled with, or a condition can test ("extra:<key>" = client user field). */
export type PersonAttr = "nome" | "email" | "ruolo" | "team" | "societa" | "responsabile" | "livello" | `extra:${string}`;

/** Column of a "tabella" field. */
export interface WfColumn {
  id: string;
  label: string;
  type: "testo" | "numero" | "importo" | "percentuale" | "data" | "scelta";
  options?: string[];
}

export interface WfField {
  id: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** Choices of a "scelta" field. */
  options?: string[];
  /** "scelta" with the company's teams or companies as choices. */
  optionsFrom?: "team" | "societa";
  /** Filled when the run starts with this data of the person (the subject, else who starts). */
  prefill?: PersonAttr;
  /** "calcolato": arithmetic on other fields by label in braces, e.g. "{RAL} * (1 + {Aumento %} / 100)". */
  formula?: string;
  /** "tabella": its columns. */
  columns?: WfColumn[];
  /** "tabella": one row per direct report of the person, added when the form opens. */
  rowsFrom?: "riporti";
  /** Reserved: hidden from the person concerned and from who started, unless they act on a task of the run. */
  private?: boolean;
}

/** A file attached to a run (the bytes stay server-side in `_wfFiles`). */
export interface WfFile {
  fileId: string;
  name: string;
  size: number;
  /** Only while uploading (browser → route): base64 data URL. */
  data?: string;
}
/** A row of a "tabella" field; `_person` = the direct report the row is about. */
export type TableRow = Record<string, string | number>;

interface StepBase {
  id: string;
  title: string;
}

/** Who does a task: a role, or one person (`role: "utente"`), optionally with more roles. */
export interface Assignment {
  role: WfRole;
  userId?: string;
  /** More roles doing the same task (e.g. responsabile and HR). */
  also?: WfRole[];
  /** Approvals with several people: one is enough, or everyone must approve. */
  consensus?: "uno" | "tutti";
  /** Days to complete it from when it opens (shown as due date, reminders when late). */
  dueDays?: number;
  /** Days after which an open task escalates. */
  escalateDays?: number;
  /** Escalation: to the assignees' managers, to HR, or approved automatically (approvals only). */
  escalateTo?: "responsabile" | "hr" | "approva";
}

/** One test of a condition: a field of an earlier form, or a data of the person ("p:<attr>"). */
export interface CondRule {
  field: string;
  op: CondOp;
  value: string;
}

export type WfStep =
  | (StepBase & { kind: "modulo"; fields: WfField[]; description?: string; /** Earlier fields shown again, editable. */ editFields?: string[] } & Assignment)
  | (StepBase & { kind: "approvazione"; description?: string; onReject: "fine" | "indietro" | "passo"; /** onReject "passo": the task to go back to. */ backTo?: string } & Assignment)
  | (StepBase & { kind: "condizione"; field: string; op: CondOp; value: string; /** Further tests besides the first. */ rules?: CondRule[]; match?: "tutte" | "una"; yes: WfStep[]; no: WfStep[] })
  | (StepBase & { kind: "scadenza"; mode: "giorni" | "data"; days?: number; field?: string })
  | (StepBase & { kind: "notifica"; to: WfRole[]; userId?: string; subject: string; text: string })
  | (StepBase & { kind: "lettera"; template?: string } & Assignment)
  | (StepBase & { kind: "gestionale"; description?: string } & Assignment)
  | (StepBase & { kind: "webhook"; url: string })
  | (StepBase & { kind: "azione"; module: string; action: string; params?: Record<string, string> });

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
  /** Template it was built from (examples loaded once per template). */
  template?: string;
  /** Automatic starts (checked by the daily cron). */
  triggers?: WfTrigger[];
  /** Per trigger: last time it was checked (ISO), so each event starts one run only. */
  lastAuto?: Record<string, string>;
  /** Edits of an active workflow not approved yet (the active content stays above). */
  draft?: WfDraft;
  /** Sent for approval, waiting. */
  review?: { at: string; by?: string };
  /** Last time it was sent back by who approves. */
  returned?: { at: string; by?: string; note?: string };
  /** Published versions, newest first (at most VERSIONS_KEPT). */
  versions?: WfVersion[];
  createdAt: string;
  updatedAt?: string;
  publishedAt?: string;
}

/** What can be edited (and approved) of a workflow. */
export type WfDraft = Pick<WorkflowDef, "name" | "description" | "aboutPerson" | "starters" | "steps" | "triggers">;

export const VERSIONS_KEPT = 20;
export interface WfVersion {
  at: string;
  by?: string;
  approvedBy?: string;
  name: string;
  description?: string;
  aboutPerson: boolean;
  starters: Starter[];
  steps: WfStep[];
}

/** Which people a start (by hand or automatic) is for; empty = everyone active. */
export interface PeopleFilter {
  companies?: string[];
  teams?: string[];
  roles?: string[];
  /** Only people with direct reports. */
  managersOnly?: boolean;
}

/** Automatic start: when a user is added, every year on a day, or once on a date. */
export type WfTrigger = { id: string; filter?: PeopleFilter } & ({ kind: "nuovo_utente" } | { kind: "annuale"; month: number; day: number } | { kind: "data"; date: string });

export type RunStatus = "in_corso" | "completato" | "respinto" | "annullato";
export type FieldValue = string | number | boolean | WfFile | TableRow[];

export interface RunEvent {
  stepId: string;
  kind: StepKind | "avvio" | "annullato" | "riassegnato" | "escalation";
  title: string;
  by?: string;
  at: string;
  decision?: "approvato" | "respinto" | "fatto";
  note?: string;
  /** Condition: branch taken. */
  branch?: "si" | "no";
  /** Notification: people emailed. Reassignment / escalation: the new assignees. */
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
  /** Approvals where everyone must approve: who already did. */
  done?: string[];
  escalated?: boolean;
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

/** Side effects the server performs after a move: a call to a client system, a module action. */
export type WfEffect =
  | { kind: "webhook"; url: string; body: Record<string, unknown> }
  | { kind: "azione"; module: string; action: string; params: Record<string, string>; runId: string; subjectId?: string; startedBy: string; values: Record<string, FieldValue>; fields: WfField[] };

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
  { value: "persona", label: "Persona" },
  { value: "allegato", label: "Allegato" },
  { value: "tabella", label: "Tabella" },
  { value: "calcolato", label: "Calcolato" },
];
export const NUMERIC: FieldType[] = ["numero", "importo", "percentuale", "calcolato"];
export const COLUMN_TYPES = FIELD_TYPES.filter((t) => ["testo", "numero", "importo", "percentuale", "data", "scelta"].includes(t.value)) as { value: WfColumn["type"]; label: string }[];

export const PERSON_ATTRS: { value: PersonAttr; label: string }[] = [
  { value: "nome", label: "Nome e cognome" },
  { value: "email", label: "Email" },
  { value: "ruolo", label: "Ruolo" },
  { value: "team", label: "Team" },
  { value: "societa", label: "Società" },
  { value: "responsabile", label: "Responsabile" },
  { value: "livello", label: "Livello di accesso" },
];
export const ATTACHMENT_MAX = 2 * 1024 * 1024;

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
  { kind: "webhook", label: "Invia a un sistema", color: "#0f766e" },
  { kind: "azione", label: "Azione di un modulo", color: "#b45309" },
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
    case "webhook":
      return { id, kind, title: "Invia a un sistema", url: "" };
    case "azione":
      return { id, kind, title: "Azione di un modulo", module: "", action: "" };
  }
}

/** A copy of a step (and its branches) with new ids, for copy / paste. Field ids are renewed too. */
export function cloneStep(step: WfStep): WfStep {
  const re = (s: WfStep): WfStep => {
    const base = { ...s, id: wfId() } as WfStep;
    if (base.kind === "modulo") return { ...base, fields: base.fields.map((f) => ({ ...f, id: wfId("f") })) };
    if (base.kind === "condizione") return { ...base, yes: base.yes.map(re), no: base.no.map(re) };
    return base;
  };
  return re(step);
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

/** Tests of a condition: the first (field / op / value) and the further ones. */
export const rulesOf = (s: Extract<WfStep, { kind: "condizione" }>): CondRule[] => [{ field: s.field, op: s.op, value: s.value }, ...(s.rules ?? [])];

/** Labels a formula refers to ("{RAL}" → "RAL"). */
export const formulaRefs = (formula: string) => [...formula.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1].trim());

/** What blocks publishing (Italian, translated where shown). */
export function validate(def: Pick<WorkflowDef, "name" | "steps" | "starters" | "aboutPerson"> & { triggers?: WfTrigger[] }): { stepId?: string; message: string }[] {
  const out: { stepId?: string; message: string }[] = [];
  if (!def.name.trim()) out.push({ message: "Dai un nome al workflow" });
  if (!def.starters.length && !def.triggers?.length) out.push({ message: "Scegli chi può avviarlo" });
  if (!def.steps.length) out.push({ message: "Aggiungi almeno un blocco" });
  if (!allSteps(def.steps).some(isTask)) out.push({ message: "Serve almeno un blocco svolto da una persona" });
  const labels = new Set(allFields(def.steps).map((f) => f.label.trim().toLowerCase()));
  const order = allSteps(def.steps);
  for (const s of order) {
    if (!s.title.trim()) out.push({ stepId: s.id, message: "Blocco senza titolo" });
    if (isTask(s)) {
      const roles = [s.role, ...(s.also ?? [])];
      if (roles.includes("utente") && !s.userId) out.push({ stepId: s.id, message: "{0}: scegli la persona" });
      if (roles.includes("persona") && !def.aboutPerson) out.push({ stepId: s.id, message: "{0}: il workflow non riguarda una persona" });
      if (s.escalateTo === "approva" && s.kind !== "approvazione") out.push({ stepId: s.id, message: "{0}: l'approvazione automatica vale solo per le approvazioni" });
    }
    if (s.kind === "modulo") {
      if (!s.fields.length && !s.editFields?.length) out.push({ stepId: s.id, message: "{0}: aggiungi almeno un campo" });
      if (s.fields.some((f) => !f.label.trim())) out.push({ stepId: s.id, message: "{0}: un campo è senza nome" });
      if (s.fields.some((f) => f.type === "scelta" && !f.optionsFrom && !f.options?.filter(Boolean).length)) out.push({ stepId: s.id, message: "{0}: aggiungi le opzioni della scelta" });
      if (s.fields.some((f) => f.type === "tabella" && (!f.columns?.length || f.columns.some((c) => !c.label.trim())))) out.push({ stepId: s.id, message: "{0}: indica le colonne della tabella" });
      for (const f of s.fields.filter((x) => x.type === "calcolato")) {
        if (!f.formula?.trim()) out.push({ stepId: s.id, message: "{0}: scrivi la formula del campo calcolato" });
        else if (formulaRefs(f.formula).some((l) => !labels.has(l.toLowerCase())) || evalFormula(f.formula, () => 1) === undefined) out.push({ stepId: s.id, message: "{0}: la formula non è valida" });
      }
    }
    if (s.kind === "approvazione" && s.onReject === "passo") {
      const idx = order.findIndex((x) => x.id === s.id);
      if (!order.slice(0, idx).some((x) => x.id === s.backTo && isTask(x))) out.push({ stepId: s.id, message: "{0}: scegli il passo a cui tornare" });
    }
    if (s.kind === "condizione") {
      const before = fieldsBefore(def.steps, s.id);
      for (const r of rulesOf(s)) {
        const person = r.field.startsWith("p:");
        if (!person && !before.some((x) => x.id === r.field)) {
          out.push({ stepId: s.id, message: "{0}: scegli un campo di un modulo precedente" });
          break;
        }
        if (r.op !== "si" && r.op !== "no" && r.value === "") {
          out.push({ stepId: s.id, message: "{0}: indica il valore" });
          break;
        }
      }
    }
    if (s.kind === "scadenza" && s.mode === "data" && !fieldsBefore(def.steps, s.id).some((f) => f.id === s.field && f.type === "data"))
      out.push({ stepId: s.id, message: "{0}: scegli un campo data di un modulo precedente" });
    if (s.kind === "scadenza" && s.mode === "giorni" && !(Number(s.days) > 0)) out.push({ stepId: s.id, message: "{0}: indica i giorni" });
    if (s.kind === "notifica" && !s.to.length) out.push({ stepId: s.id, message: "{0}: scegli a chi scrivere" });
    if (s.kind === "notifica" && s.to.includes("utente") && !s.userId) out.push({ stepId: s.id, message: "{0}: scegli la persona" });
    if (s.kind === "notifica" && s.to.includes("persona") && !def.aboutPerson) out.push({ stepId: s.id, message: "{0}: il workflow non riguarda una persona" });
    if (s.kind === "lettera" && !s.template) out.push({ stepId: s.id, message: "{0}: scegli il modello di lettera" });
    if (s.kind === "webhook" && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(s.url.trim())) out.push({ stepId: s.id, message: "{0}: indica un indirizzo https" });
    if (s.kind === "azione" && (!s.module || !s.action)) out.push({ stepId: s.id, message: "{0}: scegli l'azione" });
  }
  for (const t of def.triggers ?? []) {
    if (t.kind === "data" && !t.date) out.push({ message: "Avvio automatico: indica la data" });
    if (t.kind === "annuale" && !(t.month >= 1 && t.month <= 12 && t.day >= 1 && t.day <= 31)) out.push({ message: "Avvio automatico: indica giorno e mese" });
  }
  return out;
}

// ----- running -----

export type EngineUser = Pick<User, "id" | "firstName" | "lastName" | "managerId" | "status"> & Partial<Pick<User, "email" | "role" | "team" | "company" | "level" | "extra" | "createdAt">>;

/** Context the engine needs: people, and who counts as HR. */
export interface EngineCtx {
  users: EngineUser[];
  hr: string[];
  now: string;
  orgName?: string;
}

const addDays = (iso: string, days: number) => new Date(new Date(iso).getTime() + days * 86400000).toISOString();
const name = (ctx: Pick<EngineCtx, "users">, id?: string) => {
  const u = ctx.users.find((x) => x.id === id);
  return u ? `${u.firstName} ${u.lastName}` : "";
};
const isActive = (ctx: Pick<EngineCtx, "users">, id?: string) => !!id && ctx.users.some((u) => u.id === id && u.status !== "disattivato");

/** The person a run is about (else who started it). */
export const personOf = (run: Pick<WorkflowRun, "subjectId" | "startedBy">) => run.subjectId ?? run.startedBy;

/** A data of a person (prefilled fields, conditions on the person). */
export function personValue(attr: string, id: string | undefined, ctx: Pick<EngineCtx, "users">): string | number | undefined {
  const u = ctx.users.find((x) => x.id === id);
  if (!u) return undefined;
  switch (attr) {
    case "nome":
      return `${u.firstName} ${u.lastName}`;
    case "email":
      return u.email;
    case "ruolo":
      return u.role;
    case "team":
      return u.team;
    case "societa":
      return u.company;
    case "livello":
      return u.level;
    case "responsabile":
      return name(ctx, u.managerId) || undefined;
  }
  return attr.startsWith("extra:") ? u.extra?.[attr.slice(6)] : undefined;
}

/** People of a role in a run (empty when the role has nobody, e.g. no manager). */
export function resolveRole(role: WfRole, run: Pick<WorkflowRun, "startedBy" | "subjectId">, ctx: EngineCtx, userId?: string): string[] {
  const active = (id?: string) => (isActive(ctx, id) ? [id!] : []);
  const managerOf = (id?: string) => ctx.users.find((u) => u.id === id)?.managerId;
  const person = personOf(run);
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

/** Assignees of a task: its roles, else HR (a step never stays without anyone). */
const assigneesOf = (s: Extract<WfStep, { role: WfRole }>, run: WorkflowRun, ctx: EngineCtx) => {
  const ids = [...new Set([s.role, ...(s.also ?? [])].flatMap((r) => resolveRole(r, run, ctx, s.userId)))];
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

export const isFile = (v: unknown): v is WfFile => typeof v === "object" && v !== null && !Array.isArray(v) && "fileId" in v;
const numberOf = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(/\s|€|%/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")) : NaN);

function compare(v: unknown, op: CondOp, value: string): boolean {
  if (op === "si") return v === true || v === "si";
  if (op === "no") return v === false || v === "no" || v === undefined;
  const plain = typeof v === "object" ? undefined : v;
  const a = numberOf(plain);
  const b = numberOf(value);
  const numeric = !Number.isNaN(a) && !Number.isNaN(b) && typeof plain !== "boolean";
  const text = String(plain ?? "").trim().toLowerCase();
  const want = value.trim().toLowerCase();
  switch (op) {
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

/** Branch of a condition: its tests on the run's values and the person's data, all or any. */
export function testCondition(s: Extract<WfStep, { kind: "condizione" }>, values: Record<string, FieldValue>, run?: Pick<WorkflowRun, "subjectId" | "startedBy">, ctx?: Pick<EngineCtx, "users">): boolean {
  const results = rulesOf(s).map((r) => compare(r.field.startsWith("p:") ? (run && ctx ? personValue(r.field.slice(2), personOf(run), ctx) : undefined) : values[r.field], r.op, r.value));
  return s.match === "una" ? results.some(Boolean) : results.every(Boolean);
}

/** Arithmetic (+ - * / parentheses) of a formula; references resolved by `valueOf`. Undefined when invalid or missing. */
export function evalFormula(formula: string, valueOf: (label: string) => number | undefined): number | undefined {
  let missing = false;
  const src = formula.replace(/\{([^{}]+)\}/g, (_, l: string) => {
    const n = valueOf(l.trim());
    if (n === undefined || Number.isNaN(n)) missing = true;
    return `(${n ?? 0})`;
  });
  if (missing) return undefined;
  let i = 0;
  const peek = () => src.slice(i).trimStart()[0];
  const skip = () => {
    while (src[i] === " ") i++;
  };
  const num = (): number => {
    skip();
    if (src[i] === "(") {
      i++;
      const v = expr();
      skip();
      if (src[i] !== ")") throw new Error("paren");
      i++;
      return v;
    }
    if (src[i] === "-") {
      i++;
      return -num();
    }
    const m = /^\d+(?:[.,]\d+)?(?:e-?\d+)?/i.exec(src.slice(i));
    if (!m) throw new Error("num");
    i += m[0].length;
    return Number(m[0].replace(",", "."));
  };
  const term = (): number => {
    let v = num();
    for (let c = peek(); c === "*" || c === "/"; c = peek()) {
      skip();
      i++;
      const r = num();
      v = c === "*" ? v * r : v / r;
    }
    return v;
  };
  const expr = (): number => {
    let v = term();
    for (let c = peek(); c === "+" || c === "-"; c = peek()) {
      skip();
      i++;
      const r = term();
      v = c === "+" ? v + r : v - r;
    }
    return v;
  };
  try {
    const v = expr();
    skip();
    return i === src.length && Number.isFinite(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Values with every computed field worked out (two decimals; removed while an input is missing). */
export function computeFields(steps: WfStep[], values: Record<string, FieldValue>): Record<string, FieldValue> {
  const fields = allFields(steps);
  const computed = fields.filter((f) => f.type === "calcolato" && f.formula);
  if (!computed.length) return values;
  const byLabel = new Map(fields.map((f) => [f.label.trim().toLowerCase(), f]));
  const out = { ...values };
  // a few passes: a formula may use another computed field
  for (let pass = 0; pass < 3; pass++)
    for (const f of computed) {
      const n = evalFormula(f.formula!, (l) => {
        const g = byLabel.get(l.toLowerCase());
        const x = g ? numberOf(out[g.id]) : NaN;
        return Number.isNaN(x) ? undefined : x;
      });
      if (n === undefined) delete out[f.id];
      else out[f.id] = Math.round(n * 100) / 100;
    }
  return out;
}

const fmtNum = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });

/** Text of a value as shown in emails, lists and letters (`nameOf`: user id → name, for "persona" fields). */
export function valueText(f: WfField | undefined, v: FieldValue | undefined, nameOf?: (id: string) => string): string {
  if (v === undefined || v === "") return "—";
  if (Array.isArray(v)) return v.length === 1 ? "1 riga" : `${v.length} righe`;
  if (isFile(v)) return v.name;
  if (f?.type === "si_no") return v === true || v === "si" ? "Sì" : "No";
  if (f?.type === "importo") return `${fmtNum(numberOf(v))} €`;
  if (f?.type === "percentuale") return `${fmtNum(numberOf(v))}%`;
  if ((f?.type === "numero" || f?.type === "calcolato") && typeof v === "number") return fmtNum(v);
  if (f?.type === "data" && typeof v === "string") return new Date(v).toLocaleDateString("it-IT");
  if (f?.type === "persona" && typeof v === "string") return nameOf?.(v) || v;
  return String(v);
}

/** {persona}, {richiedente}, {workflow}, {azienda} and {<field label>} in a notification text. */
export function fillText(text: string, run: WorkflowRun, ctx: EngineCtx): string {
  const fields = allFields(run.steps);
  const vars: Record<string, string> = {
    persona: name(ctx, personOf(run)),
    richiedente: name(ctx, run.startedBy),
    workflow: run.name,
    azienda: ctx.orgName ?? "",
  };
  for (const f of fields) vars[f.label.trim().toLowerCase()] = valueText(f, run.values[f.id], (id) => name(ctx, id));
  return text.replace(/\{([^{}]+)\}/g, (m, k: string) => vars[k.trim().toLowerCase()] ?? m);
}

/** Values by field label (webhooks, module actions). */
export function valuesByLabel(run: Pick<WorkflowRun, "steps" | "values">): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const f of allFields(run.steps)) if (run.values[f.id] !== undefined) out[f.label] = isFile(run.values[f.id]) ? (run.values[f.id] as WfFile).name : run.values[f.id];
  return out;
}

export type Move = { run: WorkflowRun; emails: WfEmail[]; effects: WfEffect[] };
type Out = Pick<Move, "emails" | "effects">;

/** Direct reports of a person (active). */
export const directReports = (id: string | undefined, ctx: Pick<EngineCtx, "users">) => (id ? ctx.users.filter((u) => u.managerId === id && u.status !== "disattivato") : []);

/** Rows of "tabella" fields built from the direct reports, when a form opens. */
function withReportRows(r: WorkflowRun, s: WfStep, ctx: EngineCtx): WorkflowRun {
  if (s.kind !== "modulo") return r;
  const tables = s.fields.filter((f) => f.type === "tabella" && f.rowsFrom === "riporti" && !Array.isArray(r.values[f.id]));
  if (!tables.length) return r;
  const rows = directReports(personOf(r), ctx).map((u) => ({ _person: u.id }));
  return { ...r, values: { ...r.values, ...Object.fromEntries(tables.map((f) => [f.id, rows])) } };
}

/**
 * Run the flow from `step` on: automatic steps (conditions, notifications, calls, waits already due) are
 * done at once, until a step needs a person or a wait date is in the future, or the flow ends.
 */
function enter(run: WorkflowRun, step: WfStep | undefined, ctx: EngineCtx, out: Out): WorkflowRun {
  let r = run;
  let s = step;
  const log = (e: Omit<RunEvent, "at">) => (r = { ...r, history: [...r.history, { ...e, at: ctx.now }] });
  for (let guard = 0; guard < 500; guard++) {
    if (!s) return { ...r, status: "completato", current: null, endedAt: ctx.now };
    if (s.kind === "condizione") {
      const yes = testCondition(s, r.values, r, ctx);
      log({ stepId: s.id, kind: s.kind, title: s.title, branch: yes ? "si" : "no" });
      const branch = yes ? s.yes : s.no;
      s = branch[0] ?? stepAfter(r.steps, s.id);
      continue;
    }
    if (s.kind === "notifica") {
      const n = s;
      const to = [...new Set(n.to.flatMap((role) => resolveRole(role, r, ctx, n.userId)))];
      if (to.length) out.emails.push({ to, subject: fillText(s.subject, r, ctx), text: fillText(s.text, r, ctx) });
      r = { ...r, participants: [...new Set([...r.participants, ...to])] };
      log({ stepId: s.id, kind: s.kind, title: s.title, sentTo: to });
      s = stepAfter(r.steps, s.id);
      continue;
    }
    if (s.kind === "webhook") {
      out.effects.push({ kind: "webhook", url: s.url.trim(), body: { workflow: r.name, workflowId: r.workflowId, runId: r.id, step: s.title, persona: name(ctx, personOf(r)), email: personValue("email", personOf(r), ctx) ?? null, valori: valuesByLabel(r), at: ctx.now } });
      log({ stepId: s.id, kind: s.kind, title: s.title });
      s = stepAfter(r.steps, s.id);
      continue;
    }
    if (s.kind === "azione") {
      out.effects.push({ kind: "azione", module: s.module, action: s.action, params: s.params ?? {}, runId: r.id, subjectId: r.subjectId, startedBy: r.startedBy, values: r.values, fields: allFields(r.steps) });
      log({ stepId: s.id, kind: s.kind, title: s.title });
      s = stepAfter(r.steps, s.id);
      continue;
    }
    if (s.kind === "scadenza") {
      const base = s.mode === "data" ? String(r.values[s.field ?? ""] ?? "") : addDays(ctx.now, Number(s.days) || 0);
      const until = base && !Number.isNaN(new Date(base).getTime()) ? new Date(base).toISOString() : ctx.now;
      if (until > ctx.now) return { ...r, current: { stepId: s.id, assignees: [], since: ctx.now, until } };
      log({ stepId: s.id, kind: s.kind, title: s.title });
      s = stepAfter(r.steps, s.id);
      continue;
    }
    // a task: wait for its people
    const assignees = assigneesOf(s, r, ctx);
    const due = s.dueDays ? addDays(ctx.now, s.dueDays) : undefined;
    out.emails.push({
      to: assignees,
      subject: `${r.name}: ${s.title}`,
      text: `Hai un'attività da svolgere: "${s.title}" nel workflow "${r.name}"${r.subjectId ? ` per ${name(ctx, r.subjectId)}` : ""}.`,
    });
    r = withReportRows(r, s, ctx);
    return { ...r, participants: [...new Set([...r.participants, ...assignees])], current: { stepId: s.id, assignees, since: ctx.now, ...(due && { due }) } };
  }
  return r;
}

/** A new run of a published workflow (prefilled fields filled in), already moved to its first task. */
export function startRun(def: Pick<WorkflowDef, "id" | "name" | "steps">, by: string, subjectId: string | undefined, ctx: EngineCtx, id = wfId("run"), auto = false): Move {
  const subject = ctx.users.find((u) => u.id === subjectId);
  const person = subjectId ?? by;
  const values: Record<string, FieldValue> = {};
  for (const f of allFields(def.steps)) {
    if (!f.prefill) continue;
    const v = personValue(f.prefill, person, ctx);
    if (v !== undefined && v !== "") values[f.id] = NUMERIC.includes(f.type) ? numberOf(v) : String(v);
  }
  const title = auto ? (subject ? `Avviato automaticamente per ${subject.firstName} ${subject.lastName}` : "Avviato automaticamente") : subject ? `Avviato per ${subject.firstName} ${subject.lastName}` : "Avviato";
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
    values: computeFields(def.steps, values),
    history: [{ stepId: "avvio", kind: "avvio", title, ...(!auto && { by }), at: ctx.now }],
    participants: [...new Set([by, ...(subjectId ? [subjectId] : [])])],
  };
  const out: Out = { emails: [], effects: [] };
  return { run: enter(base, def.steps[0], ctx, out), ...out };
}

export type StepInput = { values?: Record<string, FieldValue>; decision?: "approvato" | "respinto"; note?: string };

/** Fields a form step fills: its own and the earlier ones it shows again. */
export function formFields(run: Pick<WorkflowRun, "steps">, step: WfStep): WfField[] {
  if (step.kind !== "modulo") return [];
  const all = allFields(run.steps);
  const again = (step.editFields ?? []).map((id) => all.find((f) => f.id === id)).filter((f): f is WfField => !!f);
  return [...again, ...step.fields];
}

const isEmpty = (v: FieldValue | undefined) => v === undefined || v === "" || (typeof v === "number" && Number.isNaN(v)) || (Array.isArray(v) && !v.length);

/** Problems with what a person sends for the current step (Italian), empty when fine. */
export function inputErrors(step: WfStep, input: StepInput, run?: Pick<WorkflowRun, "steps" | "values">): string[] {
  if (step.kind === "modulo") {
    const out: string[] = [];
    const fields = run ? formFields(run, step) : step.fields;
    for (const f of fields) {
      if (f.type === "calcolato" || f.type === "si_no") continue;
      const v = input.values && f.id in input.values ? input.values[f.id] : run?.values[f.id];
      const empty = isEmpty(v) || (f.type === "allegato" && !isFile(v));
      if (f.required && empty) out.push(f.label);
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
  const done = run.current.done ?? [];
  if (!run.current.assignees.includes(by) || done.includes(by)) throw new Error("forbidden");
  if (inputErrors(step, input, run).length) throw new Error("input");
  const out: Out = { emails: [], effects: [] };
  let values = { ...run.values };
  for (const f of formFields(run, step)) if (f.type !== "calcolato" && input.values && f.id in input.values) values[f.id] = input.values[f.id];
  values = computeFields(run.steps, values);
  const decision = step.kind === "approvazione" ? input.decision : "fatto";
  const event: RunEvent = { stepId: step.id, kind: step.kind, title: step.title, by, at: ctx.now, decision, ...(input.note?.trim() && { note: input.note.trim() }) };
  let r: WorkflowRun = { ...run, values, history: [...run.history, event], current: null };
  if (step.kind === "approvazione" && decision === "respinto") {
    const back = step.onReject === "indietro" ? previousForm(run, step.id) : step.onReject === "passo" && step.backTo ? findStep(run.steps, step.backTo) : undefined;
    if (!back) {
      const to = r.participants.filter((id) => id !== by);
      out.emails.push({ to, subject: `${r.name}: respinto`, text: `"${step.title}" è stato respinto da ${name(ctx, by)}${event.note ? `: ${event.note}` : "."}` });
      return { run: { ...r, status: "respinto", endedAt: ctx.now }, ...out };
    }
    return { run: enter(r, back, ctx, out), ...out };
  }
  // everyone must approve: wait for the others
  if (step.kind === "approvazione" && step.consensus === "tutti") {
    const nowDone = [...done, by];
    if (run.current.assignees.some((a) => !nowDone.includes(a))) return { run: { ...r, current: { ...run.current, done: nowDone } }, ...out };
  }
  r = enter(r, stepAfter(r.steps, step.id), ctx, out);
  if (r.status === "completato") out.emails.push({ to: [r.startedBy].filter((id) => id !== by), subject: `${r.name}: completato`, text: `Il workflow "${r.name}" è completato.` });
  return { run: r, ...out };
}

/**
 * Daily check (cron, and whenever a run is touched): waits whose date has come move on, open tasks past
 * their escalation days go to the managers / HR, or are approved automatically.
 */
export function tick(run: WorkflowRun, ctx: EngineCtx): Move | null {
  const c = run.current;
  if (run.status !== "in_corso" || !c) return null;
  const step = findStep(run.steps, c.stepId);
  const out: Out = { emails: [], effects: [] };
  if (c.until) {
    if (c.until > ctx.now) return null;
    const r: WorkflowRun = { ...run, current: null, history: [...run.history, { stepId: c.stepId, kind: "scadenza", title: step?.title ?? "", at: ctx.now }] };
    return { run: enter(r, stepAfter(r.steps, c.stepId), ctx, out), ...out };
  }
  if (!step || !isTask(step) || c.escalated || !step.escalateDays || addDays(c.since, step.escalateDays) > ctx.now) return null;
  const pending = c.assignees.filter((a) => !(c.done ?? []).includes(a));
  if (step.escalateTo === "approva" && step.kind === "approvazione") {
    const r: WorkflowRun = { ...run, current: null, history: [...run.history, { stepId: step.id, kind: step.kind, title: step.title, at: ctx.now, decision: "approvato", note: "Approvato automaticamente: tempo scaduto" }] };
    const next = enter(r, stepAfter(r.steps, step.id), ctx, out);
    return { run: next, ...out };
  }
  const managers = [...new Set(pending.map((id) => ctx.users.find((u) => u.id === id)?.managerId).filter((id): id is string => isActive(ctx, id)))];
  const to = (step.escalateTo === "responsabile" && managers.length ? managers : ctx.hr).filter((id) => !c.assignees.includes(id));
  if (!to.length) return { run: { ...run, current: { ...c, escalated: true } }, ...out };
  out.emails.push({ to, subject: `${run.name}: ${step.title}`, text: `L'attività "${step.title}" del workflow "${run.name}" non è stata completata in tempo ed è ora assegnata anche a te.` });
  return {
    run: {
      ...run,
      participants: [...new Set([...run.participants, ...to])],
      current: { ...c, assignees: [...c.assignees, ...to], escalated: true },
      history: [...run.history, { stepId: step.id, kind: "escalation", title: step.title, at: ctx.now, sentTo: to }],
    },
    ...out,
  };
}

/** The current task goes to someone else: an assignee delegates their part, HR / workflow managers reassign it. */
export function reassignTask(run: WorkflowRun, by: string, to: string, ctx: EngineCtx, isHr: boolean, note?: string): Move {
  const c = run.current;
  if (run.status !== "in_corso" || !c) throw new Error("closed");
  if (c.until) throw new Error("state");
  if (!isActive(ctx, to)) throw new Error("input");
  const done = c.done ?? [];
  const pending = c.assignees.filter((a) => !done.includes(a));
  let assignees: string[];
  if (pending.includes(by)) assignees = c.assignees.map((a) => (a === by ? to : a));
  else if (isHr) assignees = [...done, to];
  else throw new Error("forbidden");
  assignees = [...new Set(assignees)];
  const step = findStep(run.steps, c.stepId);
  const out: Out = { emails: [{ to: [to], subject: `${run.name}: ${step?.title ?? ""}`, text: `${name(ctx, by)} ti ha assegnato l'attività "${step?.title ?? ""}" del workflow "${run.name}".` }], effects: [] };
  return {
    run: {
      ...run,
      participants: [...new Set([...run.participants, to])],
      current: { ...c, assignees },
      history: [...run.history, { stepId: c.stepId, kind: "riassegnato", title: step?.title ?? "", by, at: ctx.now, sentTo: [to], ...(note?.trim() && { note: note.trim() }) }],
    },
    ...out,
  };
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
    for (const u of users)
      if (u.managerId === m && !out.has(u.id) && u.id !== id) {
        out.add(u.id);
        stack.push(u.id);
      }
  }
  return out;
}

/** Active people matching a filter (bulk and automatic starts); an empty filter = everyone active. */
export function filterPeople<T extends EngineUser>(users: T[], f: PeopleFilter | undefined): T[] {
  const managers = new Set(users.filter((u) => u.status !== "disattivato").map((u) => u.managerId).filter(Boolean));
  return users.filter(
    (u) =>
      u.status !== "disattivato" &&
      (!f?.companies?.length || f.companies.includes(u.company ?? "")) &&
      (!f?.teams?.length || f.teams.includes(u.team ?? "")) &&
      (!f?.roles?.length || f.roles.includes(u.role ?? "")) &&
      (!f?.managersOnly || managers.has(u.id)),
  );
}

/**
 * Automatic starts due now (daily cron): per trigger the people to start it for, and the new
 * `lastAuto`. A trigger seen for the first time counts from the publication. `people`: yearly / dated
 * starts; `fresh`: people added in Spark, who may already have a run (the route skips them).
 */
export function dueStarts(def: Pick<WorkflowDef, "triggers" | "lastAuto" | "publishedAt" | "status">, users: EngineUser[], now: string): { people: string[]; fresh: string[]; lastAuto: Record<string, string> } {
  const lastAuto = { ...(def.lastAuto ?? {}) };
  const people = new Set<string>();
  const fresh = new Set<string>();
  if (def.status !== "pubblicato") return { people: [], fresh: [], lastAuto };
  const today = now.slice(0, 10);
  for (const t of def.triggers ?? []) {
    const since = (lastAuto[t.id] ?? def.publishedAt ?? now).slice(0, 10);
    const inWindow = (d: string) => d > since && d <= today;
    const match = filterPeople(users, t.filter);
    if (t.kind === "nuovo_utente") for (const u of match) if (u.createdAt && u.createdAt.slice(0, 10) >= since && u.createdAt.slice(0, 10) <= today) fresh.add(u.id);
    if (t.kind === "annuale") {
      const y = Number(today.slice(0, 4));
      const days = [y - 1, y].map((yy) => `${yy}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`);
      if (days.some(inWindow)) for (const u of match) people.add(u.id);
    }
    if (t.kind === "data" && inWindow(t.date.slice(0, 10))) for (const u of match) people.add(u.id);
    lastAuto[t.id] = now;
  }
  return { people: [...people], fresh: [...fresh].filter((id) => !people.has(id)), lastAuto };
}

/** Reserved fields of a run's steps. */
export const privateFieldIds = (steps: WfStep[]) => allFields(steps).filter((f) => f.private).map((f) => f.id);

/** May `viewer` see the reserved fields of a run? Not the person concerned / who started, unless they acted on a task. */
export function seesPrivate(run: Pick<WorkflowRun, "subjectId" | "startedBy" | "history">, viewer: string, isHr: boolean): boolean {
  if (isHr) return true;
  if (run.history.some((h) => h.by === viewer && h.kind !== "avvio" && h.kind !== "annullato" && h.kind !== "riassegnato")) return true;
  return viewer !== run.subjectId && viewer !== run.startedBy;
}

/** A run without its reserved values (stored apart, server-only), and those values. */
export function splitPrivate(run: WorkflowRun): { run: WorkflowRun; reserved: Record<string, FieldValue> } {
  const ids = privateFieldIds(run.steps);
  if (!ids.length) return { run, reserved: {} };
  const values = { ...run.values };
  const reserved: Record<string, FieldValue> = {};
  for (const id of ids)
    if (id in values) {
      reserved[id] = values[id];
      delete values[id];
    }
  return { run: { ...run, values }, reserved };
}

/** Per workflow: runs by status, average days to complete, average time spent on each task, late tasks. */
export interface WfStats {
  workflowId: string;
  name: string;
  total: number;
  open: number;
  completed: number;
  rejected: number;
  cancelled: number;
  avgDays?: number;
  late: number;
  steps: { stepId: string; title: string; done: number; avgDays?: number; open: number }[];
}

const daysBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 86400000;

export function runStats(runs: WorkflowRun[], now: string): WfStats[] {
  const by = new Map<string, WorkflowRun[]>();
  for (const r of runs) by.set(r.workflowId, [...(by.get(r.workflowId) ?? []), r]);
  return [...by.entries()].map(([workflowId, list]) => {
    const latest = [...list].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    const completed = list.filter((r) => r.status === "completato");
    const steps = new Map<string, { title: string; times: number[]; open: number; order: number }>();
    allSteps(latest.steps).forEach((s, i) => isTask(s) && steps.set(s.id, { title: s.title, times: [], open: 0, order: i }));
    for (const r of list) {
      r.history.forEach((h, i) => {
        const s = steps.get(h.stepId);
        if (s && h.decision && h.by && i > 0) s.times.push(daysBetween(r.history[i - 1].at, h.at));
      });
      const c = r.status === "in_corso" ? r.current : null;
      if (c && !c.until && steps.has(c.stepId)) steps.get(c.stepId)!.open++;
    }
    const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : undefined);
    return {
      workflowId,
      name: latest.name,
      total: list.length,
      open: list.filter((r) => r.status === "in_corso").length,
      completed: completed.length,
      rejected: list.filter((r) => r.status === "respinto").length,
      cancelled: list.filter((r) => r.status === "annullato").length,
      avgDays: avg(completed.filter((r) => r.endedAt).map((r) => daysBetween(r.startedAt, r.endedAt!))),
      late: list.filter((r) => r.status === "in_corso" && r.current?.due && r.current.due < now).length,
      steps: [...steps.entries()].sort((a, b) => a[1].order - b[1].order).map(([stepId, s]) => ({ stepId, title: s.title, done: s.times.length, avgDays: avg(s.times), open: s.open })),
    };
  });
}

/** Letter variable of a form field: {{label_in_snake_case}} (accents dropped). */
export const fieldKey = (label: string) =>
  label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

/** Values of a run's form fields as letter variables. */
export function runLetterValues(run: Pick<WorkflowRun, "steps" | "values">, nameOf?: (id: string) => string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of allFields(run.steps)) {
    const k = fieldKey(f.label);
    if (k) out[k] = valueText(f, run.values[f.id], nameOf);
  }
  return out;
}
