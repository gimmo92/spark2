/**
 * Training (Formazione): a catalog of courses, their editions (sessions with participants and
 * attendance), the certificates people hold (from a closed edition or added by hand, with expiry when
 * the course has a validity) and yearly training plans with a budget. Mandatory courses (e.g. health
 * and safety) say who must hold them: the compliance check compares that with the certificates.
 */

export type CourseMode = "aula" | "online" | "e-learning" | "affiancamento";
export const COURSE_MODES: CourseMode[] = ["aula", "online", "e-learning", "affiancamento"];
export const MODE_LABEL: Record<CourseMode, string> = { aula: "Aula", online: "Online", "e-learning": "E-learning", affiancamento: "Affiancamento" };

export const COURSE_CATEGORIES = ["Sicurezza", "Tecnica", "Soft skill", "Manageriale", "Lingue", "Digitale", "Compliance"];

/** Who must hold a mandatory course: everybody, a role or a team. */
export interface Requirement {
  kind: "tutti" | "ruolo" | "team";
  target?: string;
}

export interface Course {
  id: string;
  title: string;
  category: string;
  mode: CourseMode;
  /** Training provider (internal or external). */
  provider?: string;
  hours: number;
  /** Cost per participant (€). */
  costPerPerson?: number;
  description?: string;
  mandatory: boolean;
  /** Months a certificate stays valid; none = no expiry. */
  validityMonths?: number;
  requiredFor: Requirement[];
  /** Skills of the Competenze library the course develops. */
  skillIds?: string[];
  archived?: boolean;
  updatedAt: string;
}

export type SessionStatus = "pianificata" | "completata" | "annullata";

export interface Attendance {
  userId: string;
  present: boolean;
  /** Final test passed (default true for who attended). */
  passed?: boolean;
}

/** An edition of a course. */
export interface Session {
  id: string;
  courseId: string;
  start: string;
  end?: string;
  location?: string;
  trainer?: string;
  /** Total cost of the edition (€); empty = cost per participant × participants. */
  cost?: number;
  status: SessionStatus;
  participants: Attendance[];
  updatedAt: string;
}

export interface Certificate {
  id: string;
  userId: string;
  courseId?: string;
  /** Course title (kept even if the course is deleted) or the external course's name. */
  title: string;
  issuedAt: string;
  expiresAt?: string;
  issuer?: string;
  hours?: number;
  sessionId?: string;
  source: "sessione" | "esterno";
  fileName?: string;
  /** Attached PDF / image as data URL (≤ 1.5 MB). */
  file?: string;
  updatedAt: string;
}

export type PlanReason = "obbligo" | "competenze" | "sviluppo" | "richiesta";
export const REASON_LABEL: Record<PlanReason, string> = { obbligo: "Obbligo formativo", competenze: "Gap di competenze", sviluppo: "Sviluppo", richiesta: "Richiesta" };
export type PlanItemStatus = "da pianificare" | "pianificato" | "svolto";

export interface PlanItem {
  id: string;
  courseId: string;
  userIds: string[];
  quarter: 1 | 2 | 3 | 4;
  reason: PlanReason;
  /** Estimated cost (€). */
  cost: number;
  status: PlanItemStatus;
  sessionId?: string;
  note?: string;
}

export interface TrainingPlan {
  id: string;
  year: number;
  title: string;
  budget: number;
  status: "bozza" | "approvato";
  items: PlanItem[];
  updatedAt: string;
}

let seq = 0;
export const uid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
export const today = () => new Date().toISOString().slice(0, 10);

/** Date + N months (ISO yyyy-mm-dd), day clamped to the month's end. */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Days before expiry when a certificate counts as "in scadenza". */
export const EXPIRING_DAYS = 60;

export type CertStatus = "valido" | "in scadenza" | "scaduto";

export function certStatus(c: Pick<Certificate, "expiresAt">, on = today()): CertStatus {
  if (!c.expiresAt) return "valido";
  const left = days(on, c.expiresAt);
  return left < 0 ? "scaduto" : left <= EXPIRING_DAYS ? "in scadenza" : "valido";
}

export const expiryOf = (course: Pick<Course, "validityMonths"> | undefined, issuedAt: string) =>
  course?.validityMonths ? addMonths(issuedAt, course.validityMonths) : undefined;

export interface PersonLite {
  id: string;
  role?: string;
  team?: string;
  status?: string;
}

/** Does a mandatory course apply to the person? */
export const appliesTo = (course: Course, p: PersonLite) =>
  course.mandatory && !course.archived && course.requiredFor.some((r) => r.kind === "tutti" || (r.kind === "ruolo" && r.target === p.role) || (r.kind === "team" && r.target === p.team));

/** The person's most recent certificate of a course (latest expiry, then latest issue). */
export function latestCert(certs: Certificate[], userId: string, courseId: string): Certificate | undefined {
  return certs
    .filter((c) => c.userId === userId && c.courseId === courseId)
    .sort((a, b) => (b.expiresAt ?? "9999").localeCompare(a.expiresAt ?? "9999") || b.issuedAt.localeCompare(a.issuedAt))[0];
}

export type ComplianceStatus = CertStatus | "mancante";

export interface ComplianceCell {
  userId: string;
  courseId: string;
  status: ComplianceStatus;
  cert?: Certificate;
}

/** For every active person and every mandatory course that applies to them: held, expiring, expired or missing. */
export function compliance(courses: Course[], certs: Certificate[], people: PersonLite[], on = today()): ComplianceCell[] {
  const out: ComplianceCell[] = [];
  for (const p of people) {
    if (p.status && p.status !== "attivo") continue;
    for (const c of courses) {
      if (!appliesTo(c, p)) continue;
      const cert = latestCert(certs, p.id, c.id);
      out.push({ userId: p.id, courseId: c.id, status: cert ? certStatus(cert, on) : "mancante", cert });
    }
  }
  return out;
}

/** Share of the obligations covered by a valid certificate (expiring ones still count), 0–100; null = no obligations. */
export function complianceRate(cells: ComplianceCell[]): number | null {
  if (!cells.length) return null;
  return Math.round((cells.filter((c) => c.status === "valido" || c.status === "in scadenza").length / cells.length) * 100);
}

/** Certificates produced by closing an edition: one per participant present who passed. */
export function certificatesFor(session: Session, course: Course, existing: Certificate[]): Certificate[] {
  const issuedAt = session.end || session.start;
  return session.participants
    .filter((a) => a.present && a.passed !== false)
    .filter((a) => !existing.some((c) => c.sessionId === session.id && c.userId === a.userId))
    .map((a) => ({
      id: uid("ct"),
      userId: a.userId,
      courseId: course.id,
      title: course.title,
      issuedAt,
      expiresAt: expiryOf(course, issuedAt),
      issuer: course.provider,
      hours: course.hours,
      sessionId: session.id,
      source: "sessione" as const,
      updatedAt: today(),
    }));
}

/** Cost of an edition: its own total, else cost per participant × people enrolled. */
export const sessionCost = (s: Session, course?: Course) => s.cost ?? (course?.costPerPerson ?? 0) * s.participants.length;

/** Training hours delivered by an edition: course hours × people present (only when completed). */
export const sessionHours = (s: Session, course?: Course) => (s.status === "completata" ? (course?.hours ?? 0) * s.participants.filter((a) => a.present).length : 0);

export interface PlanTotals {
  budget: number;
  planned: number;
  /** Cost of the year's completed editions. */
  spent: number;
  plannedHours: number;
  deliveredHours: number;
  people: number;
}

export function planTotals(plan: TrainingPlan, courses: Course[], sessions: Session[]): PlanTotals {
  const byId = new Map(courses.map((c) => [c.id, c]));
  const year = String(plan.year);
  const done = sessions.filter((s) => s.status === "completata" && (s.end || s.start).startsWith(year));
  return {
    budget: plan.budget,
    planned: plan.items.reduce((a, i) => a + i.cost, 0),
    spent: done.reduce((a, s) => a + sessionCost(s, byId.get(s.courseId)), 0),
    plannedHours: plan.items.reduce((a, i) => a + (byId.get(i.courseId)?.hours ?? 0) * i.userIds.length, 0),
    deliveredHours: done.reduce((a, s) => a + sessionHours(s, byId.get(s.courseId)), 0),
    people: new Set(plan.items.flatMap((i) => i.userIds)).size,
  };
}

export interface PlanSuggestion {
  courseId: string;
  userIds: string[];
  /** Missing certificates vs certificates expiring by the end of the year. */
  missing: number;
  expiring: number;
}

/**
 * Obligations to cover in the plan's year: per mandatory course, people without a valid certificate or
 * whose certificate expires before the year ends, minus people already in the plan for that course.
 */
export function planSuggestions(year: number, courses: Course[], certs: Certificate[], people: PersonLite[], plan?: TrainingPlan): PlanSuggestion[] {
  const end = `${year}-12-31`;
  const planned = new Set((plan?.items ?? []).flatMap((i) => i.userIds.map((u) => `${i.courseId}|${u}`)));
  const out = new Map<string, PlanSuggestion>();
  for (const cell of compliance(courses, certs, people)) {
    if (planned.has(`${cell.courseId}|${cell.userId}`)) continue;
    const missing = cell.status === "mancante" || cell.status === "scaduto";
    const expiring = !missing && !!cell.cert?.expiresAt && cell.cert.expiresAt <= end;
    if (!missing && !expiring) continue;
    const s = out.get(cell.courseId) ?? { courseId: cell.courseId, userIds: [], missing: 0, expiring: 0 };
    s.userIds.push(cell.userId);
    if (missing) s.missing++;
    else s.expiring++;
    out.set(cell.courseId, s);
  }
  return [...out.values()].sort((a, b) => b.userIds.length - a.userIds.length);
}

export function newCourse(): Course {
  return { id: uid("co"), title: "", category: COURSE_CATEGORIES[0], mode: "aula", hours: 4, mandatory: false, requiredFor: [], updatedAt: today() };
}
