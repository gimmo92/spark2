/**
 * The behaviours rated in an appraisal are the skills of the Competenze module, when it's on: a
 * behaviour copied from a skill keeps its id (`skillId`) and the expected behaviour of each level. The
 * module's records are read by shape only (collection "skills"), without importing its code.
 */

export interface LinkedSkill {
  id: string;
  name: string;
  description?: string;
  category: string;
  behaviours: string[];
  transversal: boolean;
  transversalLevel?: number;
  assignments: { kind: "ruolo" | "team" | "utente"; target: string; level: number }[];
}

/** Expected level of a skill for a person (own > role > team > transversal), as the Competenze module does. */
export function skillExpected(skill: LinkedSkill, p: { id: string; role?: string; team?: string }): number | undefined {
  const find = (kind: LinkedSkill["assignments"][number]["kind"], target?: string) => (target ? skill.assignments?.find((a) => a.kind === kind && a.target === target) : undefined);
  const own = find("utente", p.id) ?? find("ruolo", p.role) ?? find("team", p.team);
  if (own) return own.level;
  return skill.transversal ? (skill.transversalLevel ?? 1) : undefined;
}
