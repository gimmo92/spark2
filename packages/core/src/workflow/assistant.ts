/**
 * Workflow assistant (edit a workflow in natural language): the chat kept per workflow and the flat
 * shape of a workflow the model reads and writes (a list of blocks, each naming the condition and
 * branch it sits in), converted to and from the tree of steps. Pure: shared by the route and tests.
 */
import {
  OPS,
  ROLES,
  STARTERS,
  STEP_KINDS,
  FIELD_TYPES,
  isTask,
  wfId,
  allSteps,
  type CondOp,
  type CondRule,
  type FieldType,
  type WfColumn,
  type WfTrigger,
  type Starter,
  type StepKind,
  type WfField,
  type WfRole,
  type WfStep,
  type WorkflowDef,
} from "./model";

/** Server-only collections: one chat per workflow (id = workflow id), files apart (id = chat:file). */
export const WF_CHATS = "_wfChats";
export const WF_CHAT_FILES = "_wfChatFiles";

/** Files the chat takes: PDF and images as they are, Word / text as text (read in the browser). */
export const CHAT_FILE_TYPES = ".pdf,.docx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp";
export const CHAT_FILE_MAX = 3 * 1024 * 1024;
export const CHAT_FILES_PER_CHAT = 12;

export type WfContent = Pick<WorkflowDef, "name" | "description" | "aboutPerson" | "starters" | "steps" | "triggers">;

export interface ChatFileMeta {
  id: string;
  name: string;
  /** "pdf" | "image/png"… | "text" */
  kind: string;
  size: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: string;
  by?: string;
  files?: ChatFileMeta[];
  /** Assistant: the workflow it proposes (applied by the user, never by itself). */
  proposal?: WfContent;
  /** Proposal outcome, set by the user. */
  outcome?: "applicata" | "scartata";
}

export interface WorkflowChat {
  id: string;
  workflowId: string;
  messages: ChatMessage[];
  files: ChatFileMeta[];
  updatedAt: string;
}

/** A stored file: base64 (pdf, images) or extracted text. */
export interface ChatFile extends ChatFileMeta {
  chatId: string;
  data: string;
}

// ----- flat shape (what the model reads and writes) -----

export interface FlatField {
  id: string;
  etichetta: string;
  tipo: FieldType;
  obbligatorio: boolean;
  opzioni: string[];
  /** "team" | "societa": choices from the company's data. */
  opzioni_da: "team" | "societa" | null;
  /** Person data the field is prefilled with (nome, email, ruolo, team, societa, responsabile, livello, extra:<key>). */
  precompila: string | null;
  formula: string | null;
  colonne: { etichetta: string; tipo: WfColumn["type"]; opzioni: string[] }[];
  righe_da_riporti: boolean;
  riservato: boolean;
}

export interface FlatBlock {
  id: string;
  tipo: StepKind;
  titolo: string;
  /** Id of the condition holding it, null at the top level. */
  dentro: string | null;
  ramo: "si" | "no" | null;
  ruolo: WfRole | null;
  giorni_per_completare: number | null;
  descrizione: string | null;
  campi: FlatField[];
  ruoli_aggiuntivi: WfRole[];
  consenso: "uno" | "tutti" | null;
  escalation_giorni: number | null;
  escalation_verso: "responsabile" | "hr" | "approva" | null;
  se_respinto: "fine" | "indietro" | "passo" | null;
  torna_a: string | null;
  campi_da_modificare: string[];
  condizione_campo: string | null;
  condizione_operatore: CondOp | null;
  condizione_valore: string | null;
  condizioni_extra: { campo: string; operatore: CondOp; valore: string }[];
  corrispondenza: "tutte" | "una" | null;
  attesa_modo: "giorni" | "data" | null;
  attesa_giorni: number | null;
  attesa_campo: string | null;
  destinatari: WfRole[];
  oggetto: string | null;
  testo: string | null;
  modello_lettera: string | null;
  url: string | null;
  /** "<module>:<action>" of a module action block. */
  azione: string | null;
}

export interface FlatTrigger {
  tipo: "nuovo_utente" | "annuale" | "data";
  mese: number | null;
  giorno: number | null;
  data: string | null;
}

export interface FlatWorkflow {
  nome: string;
  descrizione: string;
  riguarda_persona: boolean;
  chi_avvia: Starter[];
  avvii_automatici: FlatTrigger[];
  blocchi: FlatBlock[];
}

export const KIND_VALUES = STEP_KINDS.map((k) => k.kind) as [StepKind, ...StepKind[]];
export const ROLE_VALUES = ROLES.map((r) => r.value) as [WfRole, ...WfRole[]];
export const FIELD_VALUES = FIELD_TYPES.map((f) => f.value) as [FieldType, ...FieldType[]];
export const OP_VALUES = OPS.map((o) => o.value) as [CondOp, ...CondOp[]];
export const STARTER_VALUES = STARTERS.map((s) => s.value) as [Starter, ...Starter[]];

const empty = (id: string, tipo: StepKind, titolo: string, dentro: string | null, ramo: "si" | "no" | null): FlatBlock => ({
  id,
  tipo,
  titolo,
  dentro,
  ramo,
  ruolo: null,
  giorni_per_completare: null,
  descrizione: null,
  campi: [],
  ruoli_aggiuntivi: [],
  consenso: null,
  escalation_giorni: null,
  escalation_verso: null,
  se_respinto: null,
  torna_a: null,
  campi_da_modificare: [],
  condizione_campo: null,
  condizione_operatore: null,
  condizione_valore: null,
  condizioni_extra: [],
  corrispondenza: null,
  attesa_modo: null,
  attesa_giorni: null,
  attesa_campo: null,
  destinatari: [],
  oggetto: null,
  testo: null,
  modello_lettera: null,
  url: null,
  azione: null,
});

export function toFlat(w: WfContent): FlatWorkflow {
  const blocchi: FlatBlock[] = [];
  const walk = (list: WfStep[], dentro: string | null, ramo: "si" | "no" | null) => {
    for (const s of list) {
      const b = empty(s.id, s.kind, s.title, dentro, ramo);
      if (isTask(s)) {
        b.ruolo = s.role;
        b.giorni_per_completare = s.dueDays ?? null;
        b.ruoli_aggiuntivi = s.also ?? [];
        b.consenso = s.consensus ?? null;
        b.escalation_giorni = s.escalateDays ?? null;
        b.escalation_verso = s.escalateTo ?? null;
      }
      if (s.kind === "modulo") {
        b.descrizione = s.description ?? null;
        b.campi = s.fields.map((f) => ({
          id: f.id,
          etichetta: f.label,
          tipo: f.type,
          obbligatorio: !!f.required,
          opzioni: f.options ?? [],
          opzioni_da: f.optionsFrom ?? null,
          precompila: f.prefill ?? null,
          formula: f.formula ?? null,
          colonne: (f.columns ?? []).map((c) => ({ etichetta: c.label, tipo: c.type, opzioni: c.options ?? [] })),
          righe_da_riporti: f.rowsFrom === "riporti",
          riservato: !!f.private,
        }));
        b.campi_da_modificare = s.editFields ?? [];
      }
      if (s.kind === "approvazione") {
        b.descrizione = s.description ?? null;
        b.se_respinto = s.onReject;
        b.torna_a = s.backTo ?? null;
      }
      if (s.kind === "gestionale") b.descrizione = s.description ?? null;
      if (s.kind === "condizione") {
        b.condizione_campo = s.field || null;
        b.condizione_operatore = s.op;
        b.condizione_valore = s.value;
        b.condizioni_extra = (s.rules ?? []).map((r) => ({ campo: r.field, operatore: r.op, valore: r.value }));
        b.corrispondenza = s.match ?? null;
      }
      if (s.kind === "scadenza") {
        b.attesa_modo = s.mode;
        b.attesa_giorni = s.days ?? null;
        b.attesa_campo = s.field ?? null;
      }
      if (s.kind === "notifica") {
        b.destinatari = s.to;
        b.oggetto = s.subject;
        b.testo = s.text;
      }
      if (s.kind === "lettera") b.modello_lettera = s.template ?? null;
      if (s.kind === "webhook") b.url = s.url;
      if (s.kind === "azione") b.azione = s.module && s.action ? `${s.module}:${s.action}` : null;
      blocchi.push(b);
      if (s.kind === "condizione") {
        walk(s.yes, s.id, "si");
        walk(s.no, s.id, "no");
      }
    }
  };
  walk(w.steps, null, null);
  const avvii_automatici: FlatTrigger[] = (w.triggers ?? []).map((t) => ({
    tipo: t.kind,
    mese: t.kind === "annuale" ? t.month : null,
    giorno: t.kind === "annuale" ? t.day : null,
    data: t.kind === "data" ? t.date : null,
  }));
  return { nome: w.name, descrizione: w.description ?? "", riguarda_persona: w.aboutPerson, chi_avvia: w.starters, avvii_automatici, blocchi };
}

const cleanId = (v: string) => v.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
const str = (v: string | null | undefined, max = 2000) => (v ?? "").trim().slice(0, max);
const days = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(Math.round(v), 365) : undefined);

/**
 * Tree of steps from the model's flat list. Ids of the previous version are kept (so open runs and
 * references stay valid), duplicates get new ones; a person picked by hand ("utente") is kept only
 * on the block that already had it, else the task goes to HR.
 */
export function fromFlat(flat: FlatWorkflow, previous?: WfContent, letterIds?: Set<string>, actionIds?: Set<string>): WfContent {
  const before = new Map(previous ? allSteps(previous.steps).map((s) => [s.id, s]) : []);
  const used = new Set<string>();
  const unique = (raw: string, prefix: string) => {
    let id = cleanId(raw);
    if (!id || used.has(id)) id = wfId(prefix);
    used.add(id);
    return id;
  };
  const ids = new Map<FlatBlock, string>();
  for (const b of flat.blocchi) ids.set(b, unique(b.id, "s"));
  const fieldIds = new Map<string, string>(); // model id → kept id

  const build = (b: FlatBlock): WfStep => {
    const id = ids.get(b)!;
    const prev = before.get(id);
    const title = str(b.titolo, 120) || STEP_KINDS.find((k) => k.kind === b.tipo)?.label || "Blocco";
    const role = (r: WfRole | null): WfRole => {
      if (r === "utente") return prev && isTask(prev) && prev.role === "utente" && prev.userId ? "utente" : "hr";
      return r ?? "hr";
    };
    const assignment = () => {
      const r = role(b.ruolo);
      const userId = r === "utente" && prev && isTask(prev) ? prev.userId : undefined;
      const also = [...new Set((b.ruoli_aggiuntivi ?? []).filter((x) => x !== r && x !== "utente"))];
      const esc = days(b.escalation_giorni);
      return {
        role: r,
        ...(userId && { userId }),
        ...(days(b.giorni_per_completare) && { dueDays: days(b.giorni_per_completare) }),
        ...(also.length && { also }),
        ...(also.length && b.consenso === "tutti" && { consensus: "tutti" as const }),
        ...(esc && { escalateDays: esc, escalateTo: b.escalation_verso ?? "hr" }),
      };
    };
    switch (b.tipo) {
      case "modulo": {
        const fields: WfField[] = b.campi.slice(0, 40).map((f) => {
          const fid = unique(f.id, "f");
          if (f.id) fieldIds.set(cleanId(f.id), fid);
          const from = f.tipo === "scelta" && (f.opzioni_da === "team" || f.opzioni_da === "societa") ? f.opzioni_da : undefined;
          const options = f.tipo === "scelta" && !from ? f.opzioni.map((o) => str(o, 80)).filter(Boolean).slice(0, 30) : undefined;
          const prevField = prev?.kind === "modulo" ? prev.fields.find((x) => x.id === fid) : undefined;
          const columns: WfColumn[] | undefined =
            f.tipo === "tabella"
              ? (f.colonne ?? []).slice(0, 12).map((c, i) => ({
                  id: prevField?.columns?.[i]?.id ?? wfId("c"),
                  label: str(c.etichetta, 80),
                  type: c.tipo,
                  ...(c.tipo === "scelta" && { options: c.opzioni.map((o) => str(o, 80)).filter(Boolean).slice(0, 30) }),
                }))
              : undefined;
          const prefill = f.precompila && /^(nome|email|ruolo|team|societa|responsabile|livello|extra:[\w-]+)$/.test(f.precompila) ? (f.precompila as WfField["prefill"]) : undefined;
          return {
            id: fid,
            label: str(f.etichetta, 120),
            type: f.tipo,
            ...(f.obbligatorio && { required: true }),
            ...(options && { options }),
            ...(from && { optionsFrom: from }),
            ...(prefill && { prefill }),
            ...(f.tipo === "calcolato" && str(f.formula, 400) && { formula: str(f.formula, 400) }),
            ...(columns && { columns }),
            ...(f.tipo === "tabella" && f.righe_da_riporti && { rowsFrom: "riporti" as const }),
            ...(f.riservato && { private: true }),
          };
        });
        const editFields = (b.campi_da_modificare ?? []).map(cleanId).filter(Boolean);
        return { id, kind: "modulo", title, fields, ...(editFields.length && { editFields }), ...(str(b.descrizione) && { description: str(b.descrizione) }), ...assignment() };
      }
      case "approvazione":
        return {
          id,
          kind: "approvazione",
          title,
          onReject: b.se_respinto === "indietro" || b.se_respinto === "passo" ? b.se_respinto : "fine",
          ...(b.se_respinto === "passo" && b.torna_a && { backTo: cleanId(b.torna_a) }),
          ...(str(b.descrizione) && { description: str(b.descrizione) }),
          ...assignment(),
        };
      case "gestionale":
        return { id, kind: "gestionale", title, description: str(b.descrizione), ...assignment() };
      case "lettera": {
        const t = b.modello_lettera && (!letterIds || letterIds.has(b.modello_lettera)) ? b.modello_lettera : undefined;
        return { id, kind: "lettera", title, ...(t && { template: t }), ...assignment() };
      }
      case "condizione":
      {
        const field = (c: string | null) => (c?.startsWith("p:") ? `p:${c.slice(2).replace(/[^\w:-]/g, "").slice(0, 60)}` : cleanId(c ?? ""));
        const rules: CondRule[] = (b.condizioni_extra ?? []).slice(0, 10).map((r) => ({ field: field(r.campo), op: r.operatore, value: str(r.valore, 200) }));
        return {
          id,
          kind: "condizione",
          title,
          field: field(b.condizione_campo),
          op: b.condizione_operatore ?? "eq",
          value: str(b.condizione_valore, 200),
          ...(rules.length && { rules, match: b.corrispondenza === "una" ? ("una" as const) : ("tutte" as const) }),
          yes: [],
          no: [],
        };
      }
      case "scadenza":
        return b.attesa_modo === "data"
          ? { id, kind: "scadenza", title, mode: "data", field: cleanId(b.attesa_campo ?? "") }
          : { id, kind: "scadenza", title, mode: "giorni", days: days(b.attesa_giorni) ?? 7 };
      case "notifica": {
        const to = [...new Set(b.destinatari.filter((r) => r !== "utente" || (prev?.kind === "notifica" && prev.userId)))];
        const userId = to.includes("utente") && prev?.kind === "notifica" ? prev.userId : undefined;
        return { id, kind: "notifica", title, to: to.length ? to : ["persona"], ...(userId && { userId }), subject: str(b.oggetto, 200) || "{workflow}", text: str(b.testo, 4000) };
      }
      case "webhook":
        return { id, kind: "webhook", title, url: str(b.url, 500) };
      case "azione": {
        const [module = "", action = ""] = (b.azione && (!actionIds || actionIds.has(b.azione)) ? b.azione : "").split(":");
        const params = prev?.kind === "azione" && prev.module === module && prev.action === action ? prev.params : undefined;
        return { id, kind: "azione", title, module, action, ...(params && { params }) };
      }
    }
  };

  const steps = new Map<FlatBlock, WfStep>(flat.blocchi.map((b) => [b, build(b)]));
  const byModelId = new Map<string, WfStep>();
  for (const b of flat.blocchi) byModelId.set(cleanId(b.id), steps.get(b)!);
  const root: WfStep[] = [];
  for (const b of flat.blocchi) {
    const step = steps.get(b)!;
    const parent = b.dentro ? byModelId.get(cleanId(b.dentro)) : undefined;
    // a block can't sit inside itself or inside a block of its own branches
    if (parent && parent !== step && parent.kind === "condizione" && !allSteps([step]).includes(parent)) (b.ramo === "no" ? parent.no : parent.yes).push(step);
    else root.push(step);
  }
  // conditions and waits refer to fields by the ids the model used
  for (const s of allSteps(root)) {
    if (s.kind === "condizione") {
      s.field = fieldIds.get(s.field) ?? s.field;
      for (const r of s.rules ?? []) r.field = fieldIds.get(r.field) ?? r.field;
    }
    if (s.kind === "scadenza" && s.field) s.field = fieldIds.get(s.field) ?? s.field;
    if (s.kind === "modulo" && s.editFields) s.editFields = s.editFields.map((f) => fieldIds.get(f) ?? f);
    if (s.kind === "approvazione" && s.backTo) s.backTo = byModelId.get(s.backTo)?.id ?? s.backTo;
  }
  const oldTriggers = previous?.triggers ?? [];
  const triggers: WfTrigger[] = (flat.avvii_automatici ?? []).slice(0, 10).flatMap((t, i): WfTrigger[] => {
    const old = oldTriggers.find((o, j) => o.kind === t.tipo && j >= i) ?? oldTriggers.find((o) => o.kind === t.tipo);
    const base = { id: old?.id ?? wfId("t"), ...(old?.filter && { filter: old.filter }) };
    if (t.tipo === "nuovo_utente") return [{ ...base, kind: "nuovo_utente" }];
    if (t.tipo === "annuale" && t.mese && t.giorno) return [{ ...base, kind: "annuale", month: Math.min(12, Math.max(1, Math.round(t.mese))), day: Math.min(31, Math.max(1, Math.round(t.giorno))) }];
    if (t.tipo === "data" && t.data && /^\d{4}-\d{2}-\d{2}/.test(t.data)) return [{ ...base, kind: "data", date: t.data.slice(0, 10) }];
    return [];
  });
  const starters = [...new Set(flat.chi_avvia)];
  return {
    name: str(flat.nome, 120) || previous?.name || "Nuovo workflow",
    description: str(flat.descrizione, 600) || undefined,
    aboutPerson: !!flat.riguarda_persona,
    starters: starters.length ? starters : ["hr"],
    steps: root,
    ...(triggers.length && { triggers }),
  };
}

/** A step as comparable text: branches by id, keys sorted, empty values left out. */
export const canon = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canon)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([, x]) => x !== undefined && x !== "" && x !== false)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, x]) => [k, canon(x)]),
        )
      : v;
const shape = (s: WfStep) => JSON.stringify(canon(s.kind === "condizione" ? { ...s, yes: s.yes.map((x) => x.id), no: s.no.map((x) => x.id) } : s));

/** Blocks of `after` that are new or changed against `before`, and how many were removed. */
export function changes(before: WfContent | undefined, after: WfContent) {
  const a = new Map(before ? allSteps(before.steps).map((s) => [s.id, shape(s)]) : []);
  const marks = new Map<string, "nuovo" | "modificato">();
  const ids = new Set<string>();
  for (const s of allSteps(after.steps)) {
    ids.add(s.id);
    if (!a.has(s.id)) marks.set(s.id, "nuovo");
    else if (a.get(s.id) !== shape(s)) marks.set(s.id, "modificato");
  }
  const removed = [...a.keys()].filter((id) => !ids.has(id)).length;
  const values = [...marks.values()];
  return { marks, added: values.filter((v) => v === "nuovo").length, changed: values.filter((v) => v === "modificato").length, removed };
}
