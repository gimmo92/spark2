/**
 * Succession plans (Competenze → Piani di successione): a role's profile is the skills of the library
 * assigned to that role plus the transversal ones, each with its expected level. A person's level on a
 * skill comes from HR's assessment (`skillAssessments`) or, else, from the latest appraisal that rated
 * it (Valutazioni module: behaviour linked by `skillId`, or with the same name). Match = mean over the
 * profile of min(actual / expected, 1); a skill with no level counts 0.
 */
import type { Skill } from "./skills";

export type Readiness = "ora" | "1-2" | "3+";

export const READINESS: { value: Readiness; label: string }[] = [
  { value: "ora", label: "Pronto ora" },
  { value: "1-2", label: "Pronto in 1-2 anni" },
  { value: "3+", label: "Pronto in 3+ anni" },
];
export const readinessLabel = (r: Readiness) => READINESS.find((x) => x.value === r)?.label ?? r;

export interface Successor {
  userId: string;
  readiness: Readiness;
  note?: string;
}

/** One record per role (collection `successionPlans`, id = `planId(role)`). */
export interface SuccessionPlan {
  id: string;
  role: string;
  /** Key role: its coverage is highlighted. */
  critical?: boolean;
  /** Designated successors, in order of preference. */
  successors: Successor[];
  updatedAt: string;
}

/** Levels assessed by HR (collection `skillAssessments`, id = user id): skill id → level. */
export interface SkillAssessment {
  id: string;
  levels: Record<string, number>;
  updatedAt: string;
}

export const planId = (role: string) => `role:${role.trim().toLowerCase()}`;

export interface ProfileSkill {
  skill: Skill;
  expected: number;
}

/** Skills required by a role: assigned to it, or transversal. */
export function roleProfile(skills: Skill[], role: string): ProfileSkill[] {
  const out: ProfileSkill[] = [];
  for (const skill of skills) {
    const a = skill.assignments.find((x) => x.kind === "ruolo" && x.target === role);
    if (a) out.push({ skill, expected: a.level });
    else if (skill.transversal) out.push({ skill, expected: skill.transversalLevel ?? 1 });
  }
  return out.sort((a, b) => b.expected - a.expected || a.skill.name.localeCompare(b.skill.name, "it"));
}

export interface Observed {
  level: number;
  source: "hr" | "valutazione";
  /** Appraisal title, for "valutazione". */
  from?: string;
}

/** What succession needs of an appraisal report (`/api/appraisal/report?id=`). */
export interface ReportLite {
  appraisal: { title: string; startDate: string; scale: string[]; behaviours: { id: string; name: string; skillId?: string }[] };
  people: { id: string; result: { final?: number; potential?: string; behaviours: Record<string, { mean?: number }> } }[];
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/**
 * Levels from appraisals: per person and skill the mean of the latest appraisal that rated it, moved
 * from the appraisal's scale to the skills' scale (one decimal).
 */
export function appraisalLevels(reports: ReportLite[], skills: Skill[], scaleLen: number): Map<string, Record<string, Observed>> {
  const out = new Map<string, Record<string, Observed>>();
  const sorted = [...reports].sort((a, b) => b.appraisal.startDate.localeCompare(a.appraisal.startDate));
  for (const r of sorted) {
    const max = r.appraisal.scale.length;
    if (max < 2) continue;
    for (const b of r.appraisal.behaviours) {
      const skill = skills.find((s) => s.id === b.skillId) ?? skills.find((s) => norm(s.name) === norm(b.name));
      if (!skill) continue;
      for (const p of r.people) {
        const mean = p.result.behaviours[b.id]?.mean;
        if (mean == null) continue;
        const mine = out.get(p.id) ?? {};
        if (mine[skill.id]) continue; // a later appraisal already gave it
        const level = 1 + ((mean - 1) * (scaleLen - 1)) / (max - 1);
        mine[skill.id] = { level: Math.round(level * 10) / 10, source: "valutazione", from: r.appraisal.title };
        out.set(p.id, mine);
      }
    }
  }
  return out;
}

/** Latest appraisal result of each person: final index (0-100) and potential. */
export function appraisalSummary(reports: ReportLite[]): Map<string, { performance?: number; potential?: string }> {
  const out = new Map<string, { performance?: number; potential?: string }>();
  const sorted = [...reports].sort((a, b) => b.appraisal.startDate.localeCompare(a.appraisal.startDate));
  for (const r of sorted)
    for (const p of r.people) {
      const cur = out.get(p.id) ?? {};
      out.set(p.id, { performance: cur.performance ?? p.result.final, potential: cur.potential ?? p.result.potential });
    }
  return out;
}

/** A person's levels: HR's assessment first, else the appraisals'. */
export function observedLevels(assessment: SkillAssessment | undefined, fromAppraisals: Record<string, Observed> | undefined): Record<string, Observed> {
  const out: Record<string, Observed> = { ...(fromAppraisals ?? {}) };
  for (const [id, level] of Object.entries(assessment?.levels ?? {})) if (level > 0) out[id] = { level, source: "hr" };
  return out;
}

export interface Gap {
  skill: Skill;
  expected: number;
  actual?: Observed;
  /** expected − actual (0 when met; expected when no level). */
  gap: number;
}

export interface MatchResult {
  /** 0-100. */
  match: number;
  rows: Gap[];
  /** Skills of the profile with a level. */
  measured: number;
  /** Suggested readiness (undefined = no level on any skill). */
  readiness?: Readiness;
}

export function matchCandidate(profile: ProfileSkill[], levels: Record<string, Observed>): MatchResult {
  if (!profile.length) return { match: 0, rows: [], measured: 0 };
  let sum = 0;
  let measured = 0;
  const rows = profile.map(({ skill, expected }) => {
    const actual = levels[skill.id];
    if (actual) measured++;
    const lv = actual?.level ?? 0;
    sum += expected > 0 ? Math.min(lv / expected, 1) : 1;
    return { skill, expected, actual, gap: Math.max(0, Math.round((expected - lv) * 10) / 10) };
  });
  const match = Math.round((sum / profile.length) * 100);
  return { match, rows, measured, readiness: measured ? suggestedReadiness(match, rows) : undefined };
}

/** Ready now: ≥ 85% and no skill more than one level short; 1-2 years: ≥ 65%; else 3+ years. */
export function suggestedReadiness(match: number, rows: Gap[]): Readiness {
  if (match >= 85 && rows.every((r) => r.gap <= 1)) return "ora";
  return match >= 65 ? "1-2" : "3+";
}

export type Coverage = "coperto" | "parziale" | "scoperto";

/** Covered = a successor ready now; partial = successors, none ready now; uncovered = none. */
export function coverage(plan: SuccessionPlan | undefined): Coverage {
  const s = plan?.successors ?? [];
  return s.some((x) => x.readiness === "ora") ? "coperto" : s.length ? "parziale" : "scoperto";
}
