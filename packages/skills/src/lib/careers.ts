/**
 * Career plans (Competenze → Piani di carriera).
 * - Career paths (`careerPaths`, readable by everyone, written with skills.manage): ordered roles a
 *   person can grow through (e.g. Tecnico → Tecnico senior → Capo reparto), with indicative years.
 * - Career plans (`careerPlans`, owned by the person: skills.careers.view / .edit scoped): a person's
 *   target role, horizon, mentor and development actions (course, shadowing, project, mentoring).
 *   The gap is the target role's skill profile against the person's levels (see succession.ts).
 */
import type { Gap } from "./succession";
import { today, uid } from "./skills";

export interface PathStep {
  role: string;
  /** Indicative years in the step before moving on. */
  years?: number;
}

export interface CareerPath {
  id: string;
  name: string;
  steps: PathStep[];
  updatedAt: string;
}

export type ActionKind = "corso" | "affiancamento" | "progetto" | "mentoring" | "altro";
export const ACTION_KINDS: { value: ActionKind; label: string }[] = [
  { value: "corso", label: "Corso" },
  { value: "affiancamento", label: "Affiancamento" },
  { value: "progetto", label: "Progetto" },
  { value: "mentoring", label: "Mentoring" },
  { value: "altro", label: "Altro" },
];
export const actionKindLabel = (k: ActionKind) => ACTION_KINDS.find((x) => x.value === k)?.label ?? k;

export type ActionStatus = "da_fare" | "in_corso" | "fatto";
export const ACTION_STATUSES: { value: ActionStatus; label: string }[] = [
  { value: "da_fare", label: "Da fare" },
  { value: "in_corso", label: "In corso" },
  { value: "fatto", label: "Fatto" },
];

export interface CareerAction {
  id: string;
  kind: ActionKind;
  title: string;
  /** Skill of the library the action develops. */
  skillId?: string;
  /** Course of the training catalog (Formazione module), for "corso". */
  courseId?: string;
  due?: string;
  status: ActionStatus;
}

export type PlanStatus = "bozza" | "attivo" | "completato" | "sospeso";
export const PLAN_STATUSES: { value: PlanStatus; label: string }[] = [
  { value: "bozza", label: "Bozza" },
  { value: "attivo", label: "Attivo" },
  { value: "completato", label: "Completato" },
  { value: "sospeso", label: "Sospeso" },
];
export const planStatusLabel = (s: PlanStatus) => PLAN_STATUSES.find((x) => x.value === s)?.label ?? s;

export interface CareerPlan {
  id: string;
  userId: string;
  /** Role the person is growing towards. */
  targetRole: string;
  /** Path the target was picked from. */
  pathId?: string;
  /** Role when the plan was made (the gap is always against the target). */
  fromRole?: string;
  status: PlanStatus;
  /** Expected date to be ready for the target role. */
  targetDate?: string;
  mentorId?: string;
  note?: string;
  actions: CareerAction[];
  createdAt: string;
  updatedAt: string;
}

/** Roles that follow `role` in the paths (the next step of each path holding it). */
export function nextRoles(paths: CareerPath[], role: string): { role: string; path: CareerPath }[] {
  const out: { role: string; path: CareerPath }[] = [];
  for (const p of paths) {
    const i = p.steps.findIndex((s) => s.role === role);
    const next = i >= 0 ? p.steps[i + 1] : undefined;
    if (next && !out.some((o) => o.role === next.role)) out.push({ role: next.role, path: p });
  }
  return out;
}

/** Share of actions done (0-100); undefined without actions. */
export function planProgress(plan: Pick<CareerPlan, "actions">): number | undefined {
  if (!plan.actions.length) return undefined;
  return Math.round((plan.actions.filter((a) => a.status === "fatto").length / plan.actions.length) * 100);
}

/** Actions past their due date and not done. */
export const overdueActions = (plan: Pick<CareerPlan, "actions">, on = today()) => plan.actions.filter((a) => a.status !== "fatto" && !!a.due && a.due < on);

export interface CourseLite {
  id: string;
  title: string;
  skillIds?: string[];
  archived?: boolean;
}

/**
 * Development actions for the skills still short: a course of the catalog that develops the skill when
 * there is one, else shadowing someone who masters it. Biggest gaps first; skills already covered by an
 * action of the plan are skipped.
 */
export function suggestActions(gaps: Gap[], courses: CourseLite[], existing: CareerAction[] = []): CareerAction[] {
  const covered = new Set(existing.map((a) => a.skillId).filter(Boolean));
  return gaps
    .filter((g) => g.gap > 0 && !covered.has(g.skill.id))
    .sort((a, b) => b.gap - a.gap)
    .map((g) => {
      const course = courses.find((c) => !c.archived && c.skillIds?.includes(g.skill.id));
      return course
        ? { id: uid("ca"), kind: "corso" as const, title: course.title, skillId: g.skill.id, courseId: course.id, status: "da_fare" as const }
        : { id: uid("ca"), kind: "affiancamento" as const, title: `Affiancamento su ${g.skill.name}`, skillId: g.skill.id, status: "da_fare" as const };
    });
}

/** Months between two ISO dates (rounded down, ≥ 0). */
export function monthsBetween(from: string, to: string) {
  const a = new Date(from);
  const b = new Date(to);
  return Math.max(0, (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() - (b.getDate() < a.getDate() ? 1 : 0));
}

/** ISO date `months` after `from`. */
export function addMonths(from: string, months: number) {
  const d = new Date(from);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

/**
 * Sample paths for demos, built on the installation's own org chart: for a manager's role, the path goes
 * from the most common role among their direct reports to it (and to their own manager's role, if any).
 */
export function samplePaths(people: { id: string; role: string; managerId?: string }[], max = 4): CareerPath[] {
  const byId = new Map(people.map((p) => [p.id, p]));
  const out: CareerPath[] = [];
  const seen = new Set<string>();
  const managers = people.filter((m) => m.role && people.some((p) => p.managerId === m.id));
  for (const m of managers) {
    if (out.length >= max || seen.has(m.role)) continue;
    const counts = new Map<string, number>();
    for (const p of people) if (p.managerId === m.id && p.role && p.role !== m.role) counts.set(p.role, (counts.get(p.role) ?? 0) + 1);
    const from = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!from) continue;
    const boss = m.managerId ? byId.get(m.managerId) : undefined;
    const steps: PathStep[] = [{ role: from, years: 3 }, { role: m.role, years: 4 }, ...(boss?.role && boss.role !== m.role && boss.role !== from ? [{ role: boss.role }] : [])];
    seen.add(m.role);
    out.push({ id: uid("cpath"), name: `Percorso ${m.role}`, steps, updatedAt: today() });
  }
  return out;
}
