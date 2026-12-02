/**
 * Appraisals (Valutazioni): a campaign where reviewers rate behaviours of the people evaluated. Each
 * evaluated person has a network of reviewers by direction (top-down = manager, bottom-up = direct
 * reports, peer = colleagues, self); every reviewer fills one form; the forms make a synthetic index
 * (0-100) per person, weighted by direction and behaviour. Pure logic, shared by pages and server routes.
 */

export type Direction = "top_down" | "bottom_up" | "peer" | "self";
export type AppraisalStatus = "bozza" | "attiva" | "chiusa";
export type FormStatus = "da_iniziare" | "in_corso" | "completata";
export type SectionKind = "text" | "yesno" | "choice";

export const DIRECTIONS: { value: Direction; label: string; hint: string }[] = [
  { value: "top_down", label: "Top-down", hint: "Dal manager al collaboratore" },
  { value: "bottom_up", label: "Bottom-up", hint: "Dai collaboratori al manager" },
  { value: "peer", label: "Tra pari", hint: "Tra colleghi" },
  { value: "self", label: "Autovalutazione", hint: "La persona valuta sé stessa" },
];
export const directionLabel = (d: Direction) => DIRECTIONS.find((x) => x.value === d)?.label ?? d;

export interface Behaviour {
  id: string;
  name: string;
  description?: string;
  /** Relative weight in the index (any positive number, normalised). */
  weight: number;
  /** Skill of the Competenze library it comes from. */
  skillId?: string;
  /** Expected behaviour at each level (from the skill), shown while rating. */
  levels?: string[];
}

export interface Section {
  id: string;
  title: string;
  kind: SectionKind;
  options?: string[];
  /** Directions whose reviewers answer it. */
  directions: Direction[];
  /** "Potenziale": its answer (Basso / Medio / Alto) feeds the 9-box. */
  potential?: boolean;
}

export interface Reviewer {
  reviewerId: string;
  direction: Direction;
}

export interface NotificationSettings {
  start: { enabled: boolean; subject: string; message: string };
  reminder: { enabled: boolean; everyDays: number; subject: string; message: string };
}

export interface Appraisal {
  id: string;
  title: string;
  description?: string;
  startDate: string; // yyyy-mm-dd
  endDate: string;
  status: AppraisalStatus;
  directions: Direction[];
  anonymous: Partial<Record<Direction, boolean>>;
  /** Weight of each direction in the index (normalised over the directions a person actually has). */
  directionWeights: Partial<Record<Direction, number>>;
  /** Types weighted in the score (`directionWeights`); off = every type counts the same. */
  weighted?: boolean;
  /** `directions` is in priority order; with `sequential` a type opens only when the earlier ones are completed (per person). */
  sequential?: boolean;
  evaluateeIds: string[];
  /** Reviewers of each evaluated person. */
  network: Record<string, Reviewer[]>;
  maxPeers: number;
  behaviours: Behaviour[];
  /** Rating scale 1…max with a label per point. */
  scale: string[];
  commentsRequired: boolean;
  sections: Section[];
  notifications: NotificationSettings;
  /** When the start email went out, and the last reminder. */
  startSentAt?: string;
  lastReminderAt?: string;
  /** Sample data ("Dati di esempio"): invented people, never emailed. */
  sample?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppraisalForm {
  id: string;
  appraisalId: string;
  evaluateeId: string;
  reviewerId: string;
  direction: Direction;
  status: FormStatus;
  scores: Record<string, number>;
  comments: Record<string, string>;
  answers: Record<string, string>;
  completedAt?: string;
  reopenedAt?: string;
  remindedAt?: string[];
}

/** HR calibration of one person in one appraisal (id `${appraisalId}:${evaluateeId}`). */
export interface Calibration {
  id: string;
  appraisalId: string;
  evaluateeId: string;
  index?: number;
  potential?: Potential;
  note?: string;
  updatedAt: string;
}

export type Potential = "Basso" | "Medio" | "Alto";
export const POTENTIALS: Potential[] = ["Basso", "Medio", "Alto"];

export const DEFAULT_SCALE = ["Insufficiente", "Da migliorare", "In linea", "Sopra le attese", "Eccellente"];

/** Behaviour library offered when creating an appraisal (the client edits names, descriptions, weights). */
export const BEHAVIOUR_LIBRARY: Omit<Behaviour, "id">[] = [
  { name: "Orientamento al risultato", description: "Raggiunge gli obiettivi con costanza e qualità, anche sotto pressione.", weight: 1 },
  { name: "Collaborazione", description: "Lavora con gli altri, condivide informazioni e supporta i colleghi.", weight: 1 },
  { name: "Comunicazione", description: "Si esprime in modo chiaro, ascolta e adatta il messaggio all'interlocutore.", weight: 1 },
  { name: "Leadership", description: "Dà direzione, motiva le persone e si assume la responsabilità delle decisioni.", weight: 1 },
  { name: "Problem solving", description: "Analizza i problemi, propone soluzioni concrete e le porta a termine.", weight: 1 },
  { name: "Orientamento al cliente", description: "Comprende i bisogni del cliente interno ed esterno e risponde con qualità.", weight: 1 },
  { name: "Innovazione", description: "Propone miglioramenti e accoglie il cambiamento.", weight: 1 },
  { name: "Affidabilità", description: "Rispetta impegni e scadenze, agisce con integrità.", weight: 1 },
];

/** Extra sections offered in the wizard (the "Potenziale" one feeds the 9-box). */
export const SECTION_LIBRARY: Omit<Section, "id">[] = [
  { title: "Potenziale", kind: "choice", options: ["Basso", "Medio", "Alto"], directions: ["top_down"], potential: true },
  { title: "Punti di forza", kind: "text", directions: ["top_down", "peer", "bottom_up"] },
  { title: "Aree di sviluppo", kind: "text", directions: ["top_down", "peer", "bottom_up"] },
  { title: "Mobilità interna", kind: "yesno", directions: ["top_down"] },
  { title: "Mobilità geografica", kind: "yesno", directions: ["top_down", "self"] },
  { title: "Suggerimenti per la formazione", kind: "text", directions: ["top_down", "self"] },
];

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  start: {
    enabled: true,
    subject: "Al via la valutazione {valutazione}",
    message:
      "Ciao {nome},\nè iniziata la valutazione {valutazione}. Hai {da_compilare} schede da compilare entro il {scadenza}.\nLe trovi in Spark, sezione Valutazioni → Da compilare.",
  },
  reminder: {
    enabled: true,
    everyDays: 7,
    subject: "Promemoria: valutazione {valutazione}",
    message: "Ciao {nome},\nti mancano ancora {da_compilare} schede della valutazione {valutazione}. La scadenza è il {scadenza}.",
  },
};

let seq = 0;
export const uid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
export const today = () => new Date().toISOString().slice(0, 10);

export function newAppraisal(): Appraisal {
  const start = today();
  const end = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  return {
    id: uid("ap"),
    title: "",
    startDate: start,
    endDate: end,
    status: "bozza",
    directions: ["top_down", "peer", "bottom_up"],
    anonymous: { peer: true, bottom_up: true },
    directionWeights: { top_down: 50, peer: 30, bottom_up: 20, self: 0 },
    evaluateeIds: [],
    network: {},
    maxPeers: 3,
    behaviours: BEHAVIOUR_LIBRARY.slice(0, 5).map((b) => ({ ...b, id: uid("bh") })),
    scale: [...DEFAULT_SCALE],
    commentsRequired: false,
    sections: [],
    notifications: structuredClone(DEFAULT_NOTIFICATIONS),
    createdAt: start,
    updatedAt: start,
  };
}

/** The people a user's network is built from (the user records Spark already has). */
export interface PersonLite {
  id: string;
  managerId?: string;
  team?: string;
  status?: string;
}

/**
 * Default reviewers of one person: manager (top-down), active direct reports (bottom-up), colleagues
 * with the same manager, else of the same team (peers, at most `maxPeers`), the person (self).
 */
export function defaultNetwork(person: PersonLite, people: PersonLite[], directions: Direction[], maxPeers: number): Reviewer[] {
  const active = people.filter((p) => p.status !== "disattivato" && p.id !== person.id);
  const out: Reviewer[] = [];
  if (directions.includes("top_down") && person.managerId && active.some((p) => p.id === person.managerId))
    out.push({ reviewerId: person.managerId, direction: "top_down" });
  if (directions.includes("bottom_up"))
    for (const p of active.filter((x) => x.managerId === person.id)) out.push({ reviewerId: p.id, direction: "bottom_up" });
  if (directions.includes("peer")) {
    const siblings = person.managerId ? active.filter((x) => x.managerId === person.managerId) : [];
    const pool = siblings.length ? siblings : active.filter((x) => x.team && x.team === person.team && x.id !== person.managerId && x.managerId !== person.id);
    for (const p of pool.slice(0, maxPeers)) out.push({ reviewerId: p.id, direction: "peer" });
  }
  if (directions.includes("self")) out.push({ reviewerId: person.id, direction: "self" });
  return out;
}

export const formId = (appraisalId: string, r: Reviewer, evaluateeId: string) => `${appraisalId}:${evaluateeId}:${r.reviewerId}:${r.direction}`;

/** The forms an appraisal needs (one per reviewer of each evaluated person), keeping the existing ones. */
export function formsFor(a: Appraisal, existing: AppraisalForm[]): { keep: AppraisalForm[]; add: AppraisalForm[]; remove: AppraisalForm[] } {
  const wanted = new Map<string, AppraisalForm>();
  for (const e of a.evaluateeIds)
    for (const r of a.network[e] ?? []) {
      if (!a.directions.includes(r.direction)) continue;
      const id = formId(a.id, r, e);
      wanted.set(id, { id, appraisalId: a.id, evaluateeId: e, reviewerId: r.reviewerId, direction: r.direction, status: "da_iniziare", scores: {}, comments: {}, answers: {} });
    }
  const mine = existing.filter((f) => f.appraisalId === a.id);
  const keep = mine.filter((f) => wanted.has(f.id));
  // started forms are kept even if the reviewer was removed (nothing typed is lost)
  const remove = mine.filter((f) => !wanted.has(f.id) && f.status === "da_iniziare");
  const add = [...wanted.values()].filter((f) => !mine.some((m) => m.id === f.id));
  return { keep, add, remove };
}

/** A form's score on 0-100: weighted mean of the behaviours rated (1 = 0, max = 100). */
export function formIndex(a: Pick<Appraisal, "behaviours" | "scale">, f: Pick<AppraisalForm, "scores">): number | undefined {
  const max = a.scale.length;
  let sum = 0;
  let w = 0;
  for (const b of a.behaviours) {
    const s = f.scores[b.id];
    if (!s) continue;
    sum += ((s - 1) / (max - 1)) * 100 * b.weight;
    w += b.weight;
  }
  return w ? sum / w : undefined;
}

export interface PersonResult {
  evaluateeId: string;
  /** Index 0-100 from completed forms (undefined = none yet). */
  index?: number;
  /** HR calibration, when set (else the index). */
  calibrated?: number;
  final?: number;
  byDirection: Partial<Record<Direction, number>>;
  /** Mean score (1…max) per behaviour, overall and by direction. */
  behaviours: Record<string, { mean?: number; byDirection: Partial<Record<Direction, number>> }>;
  potential?: Potential;
  completed: number;
  total: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);

/** Results of one person from the completed forms about them. */
export function personResult(a: Appraisal, forms: AppraisalForm[], evaluateeId: string, calibration?: Calibration): PersonResult {
  const mine = forms.filter((f) => f.appraisalId === a.id && f.evaluateeId === evaluateeId);
  const done = mine.filter((f) => f.status === "completata");
  const byDirection: Partial<Record<Direction, number>> = {};
  for (const d of a.directions) {
    const v = mean(done.filter((f) => f.direction === d).map((f) => formIndex(a, f)).filter((x): x is number => x != null));
    if (v != null) byDirection[d] = v;
  }
  // weighted over the directions present; unweighted = all the same (self only when it's the only result)
  let sum = 0;
  let w = 0;
  const present = Object.keys(byDirection) as Direction[];
  for (const [d, v] of Object.entries(byDirection) as [Direction, number][]) {
    const dw = a.weighted ? (a.directionWeights[d] ?? 0) : d === "self" && present.length > 1 ? 0 : 1;
    if (dw <= 0) continue;
    sum += v * dw;
    w += dw;
  }
  const index = w ? sum / w : undefined;
  const behaviours: PersonResult["behaviours"] = {};
  for (const b of a.behaviours) {
    const byDir: Partial<Record<Direction, number>> = {};
    for (const d of a.directions) {
      const v = mean(done.filter((f) => f.direction === d && f.scores[b.id]).map((f) => f.scores[b.id]));
      if (v != null) byDir[d] = v;
    }
    behaviours[b.id] = { mean: mean(done.filter((f) => f.direction !== "self" && f.scores[b.id]).map((f) => f.scores[b.id])), byDirection: byDir };
  }
  const potSection = a.sections.find((s) => s.potential);
  const potAnswers = potSection ? done.map((f) => f.answers[potSection.id]).filter((x): x is Potential => POTENTIALS.includes(x as Potential)) : [];
  // the most frequent answer (ties: the lower one)
  const potential = calibration?.potential ?? (potAnswers.length ? POTENTIALS.reduce((best, p) => (potAnswers.filter((x) => x === p).length > potAnswers.filter((x) => x === best).length ? p : best), potAnswers[0]) : undefined);
  const calibrated = calibration?.index;
  return { evaluateeId, index, calibrated, final: calibrated ?? index, byDirection, behaviours, potential, completed: done.length, total: mine.length };
}

/** Performance band of an index for the 9-box (thresholds on 0-100). */
export const performanceBand = (v: number): 0 | 1 | 2 => (v < 50 ? 0 : v < 75 ? 1 : 2);
export const potentialBand = (p?: Potential): 0 | 1 | 2 => (p === "Alto" ? 2 : p === "Medio" ? 1 : 0);

/** 9-box cell names, [potential][performance]. */
export const NINE_BOX: string[][] = [
  ["Da rivedere", "Contributore affidabile", "Esperto"],
  ["Da sviluppare", "Contributore chiave", "Alto rendimento"],
  ["Potenziale inespresso", "Talento emergente", "Top talent"],
];

/** Form progress of an appraisal. */
export function progress(forms: AppraisalForm[], appraisalId: string) {
  const mine = forms.filter((f) => f.appraisalId === appraisalId);
  const done = mine.filter((f) => f.status === "completata").length;
  return { done, total: mine.length, pct: mine.length ? Math.round((done / mine.length) * 100) : 0 };
}

/** Placeholders of notification texts. */
export function fillTemplate(text: string, v: { nome: string; valutazione: string; scadenza: string; da_compilare: number }) {
  return text.replace(/\{(nome|valutazione|scadenza|da_compilare)\}/g, (_, k: keyof typeof v) => String(v[k]));
}

/** "2026-12-31" → "31/12/2026". */
export const itDate = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");

/**
 * With `sequential`, a form waits until every form of the earlier types (order of `directions`) about the
 * same person is completed. Returns the first type still open before it, if any.
 */
export function waitingFor(a: Pick<Appraisal, "directions" | "sequential">, forms: AppraisalForm[], f: AppraisalForm): Direction | undefined {
  if (!a.sequential) return undefined;
  const before = a.directions.slice(0, Math.max(a.directions.indexOf(f.direction), 0));
  return before.find((d) => forms.some((x) => x.appraisalId === f.appraisalId && x.evaluateeId === f.evaluateeId && x.direction === d && x.status !== "completata"));
}

/** Sample appraisals (also the one loaded before the flag existed) never send emails: their people are invented. */
export const isSampleAppraisal = (a: Pick<Appraisal, "id" | "sample">) => !!a.sample || a.id === "ap-demo-2026";
