/**
 * Skills library (Competenze): each skill has a category, the behaviour expected at each level of the
 * scale (default 1-5, set in Impostazioni → Competenze) and is either transversal (everybody, one
 * expected level) or assigned to roles, teams or people, each with its own expected level.
 */

export type AssignmentKind = "ruolo" | "team" | "utente";

export interface Assignment {
  kind: AssignmentKind;
  /** Role title, team name or user id. */
  target: string;
  /** Expected level (1…levels). */
  level: number;
}

export interface Skill {
  id: string;
  name: string;
  description?: string;
  category: string;
  /** Expected behaviour at each level (index 0 = level 1). */
  behaviours: string[];
  transversal: boolean;
  /** Expected level of everybody, for a transversal skill. */
  transversalLevel?: number;
  assignments: Assignment[];
  source?: "ai" | "manuale";
  updatedAt: string;
}

/** Settings doc "skills": categories and the default scale. */
export interface SkillSettings {
  categories: string[];
  /** Level names (their count is the scale, default 5). */
  levels: string[];
  /** Default expected behaviour of each level, used for new skills ({competenza} = the skill's name). */
  defaultBehaviours: string[];
}

export const DEFAULT_SKILL_SETTINGS: SkillSettings = {
  categories: ["Hard skill", "Soft skill", "Manageriale", "Digitale", "Lingue"],
  levels: ["Base", "In sviluppo", "Autonomo", "Avanzato", "Esperto"],
  defaultBehaviours: [
    "Conosce i concetti di base di {competenza} e li applica con supervisione.",
    "Applica {competenza} in situazioni semplici, chiedendo supporto nei casi nuovi.",
    "Applica {competenza} in autonomia nelle situazioni abituali del ruolo.",
    "Gestisce con {competenza} situazioni complesse e supporta i colleghi.",
    "È riferimento per {competenza} in azienda: la fa evolvere e la insegna agli altri.",
  ],
};

export const KIND_LABEL: Record<AssignmentKind, string> = { ruolo: "Ruolo", team: "Team", utente: "Utente" };

let seq = 0;
export const uid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
export const today = () => new Date().toISOString().slice(0, 10);

/** Default behaviours of a new skill, from the settings. */
export const defaultBehaviours = (s: SkillSettings, name: string) =>
  s.levels.map((_, i) => (s.defaultBehaviours[i] ?? "").replace(/\{competenza\}/g, name.trim() || "la competenza"));

export function newSkill(s: SkillSettings, category?: string): Skill {
  return {
    id: uid("sk"),
    name: "",
    category: category ?? s.categories[0] ?? "",
    behaviours: defaultBehaviours(s, ""),
    transversal: false,
    transversalLevel: Math.ceil(s.levels.length / 2),
    assignments: [],
    source: "manuale",
    updatedAt: today(),
  };
}

export interface PersonLite {
  id: string;
  role?: string;
  team?: string;
}

/**
 * Expected level of a skill for a person: their own assignment, else their role's, else their team's,
 * else the transversal level. Undefined = the skill doesn't apply to them.
 */
export function expectedLevel(skill: Skill, p: PersonLite): { level: number; via: AssignmentKind | "trasversale" } | undefined {
  const find = (kind: AssignmentKind, target?: string) => (target ? skill.assignments.find((a) => a.kind === kind && a.target === target) : undefined);
  const own = find("utente", p.id) ?? find("ruolo", p.role) ?? find("team", p.team);
  if (own) return { level: own.level, via: own.kind };
  if (skill.transversal) return { level: skill.transversalLevel ?? 1, via: "trasversale" };
  return undefined;
}

/**
 * Sample library for demos: soft skills transversal to everybody, managerial ones assigned to the roles
 * that look like managers, hard skills to the most common roles. Built on the installation's own roles.
 */
export function sampleSkills(s: SkillSettings, roles: string[]): Skill[] {
  const mid = Math.ceil(s.levels.length / 2);
  const managers = roles.filter((r) => /manager|responsabile|direttore|head|lead|capo/i.test(r));
  const others = roles.filter((r) => !managers.includes(r)).slice(0, 6);
  const make = (name: string, category: string, description: string, p: Partial<Skill>): Skill => ({
    ...newSkill(s, category),
    name,
    description,
    behaviours: defaultBehaviours(s, name),
    ...p,
  });
  return [
    make("Comunicazione efficace", s.categories[1] ?? "Soft skill", "Si esprime in modo chiaro e adatta il messaggio all'interlocutore.", { transversal: true, transversalLevel: mid }),
    make("Collaborazione", s.categories[1] ?? "Soft skill", "Lavora con gli altri, condivide informazioni e supporta i colleghi.", { transversal: true, transversalLevel: mid }),
    make("Orientamento al risultato", s.categories[1] ?? "Soft skill", "Raggiunge gli obiettivi con costanza e qualità.", { transversal: true, transversalLevel: mid }),
    make("Problem solving", s.categories[1] ?? "Soft skill", "Analizza i problemi e porta a termine soluzioni concrete.", { transversal: true, transversalLevel: mid }),
    make("Leadership", s.categories[2] ?? "Manageriale", "Dà direzione, motiva il team e si assume le decisioni.", { assignments: managers.map((r) => ({ kind: "ruolo" as const, target: r, level: Math.min(mid + 1, s.levels.length) })) }),
    make("Gestione del team", s.categories[2] ?? "Manageriale", "Organizza il lavoro, delega e sviluppa le persone.", { assignments: managers.map((r) => ({ kind: "ruolo" as const, target: r, level: mid })) }),
    make("Strumenti digitali", s.categories[3] ?? "Digitale", "Usa con efficacia gli strumenti digitali del proprio lavoro.", { assignments: others.map((r) => ({ kind: "ruolo" as const, target: r, level: mid })) }),
    make("Inglese professionale", s.categories[4] ?? "Lingue", "Comunica in inglese in contesti di lavoro.", { assignments: [...managers, ...others].map((r) => ({ kind: "ruolo" as const, target: r, level: managers.includes(r) ? mid + 1 : mid - 1 })).map((a) => ({ ...a, level: Math.max(1, Math.min(a.level, s.levels.length)) })) }),
  ].map((x) => ({ ...x, id: uid("sk") }));
}
