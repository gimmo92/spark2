import type { PermissionDef, SparkModule } from "@spark/core";
import { EN } from "./i18n/en";
import { skillsAsk } from "./lib/ask";

const G = "Competenze";

/** Permissions of the skills module (Impostazioni → Permessi). Ids are stored in levels: never rename. */
export const SKILL_PERMISSIONS: PermissionDef[] = [
  { id: "skills.manage", group: G, label: "Gestire la libreria competenze", hint: "Creare, assegnare e generare con AI le competenze; categorie e scala" },
  { id: "skills.succession", group: G, label: "Gestire i piani di successione", hint: "Vedere e valutare i livelli di competenza delle persone, designare i successori dei ruoli" },
];

/**
 * Skills module (Competenze): the library (`skills`, readable by everyone logged in, written with
 * skills.manage), its settings (doc "skills": categories, levels, default behaviours) and the succession
 * plans (`successionPlans`, `skillAssessments`: skills.succession only).
 */
export const skillsModule: SparkModule = {
  id: "skills",
  label: "Competenze",
  collections: ["skills", "successionPlans", "skillAssessments"],
  permissions: SKILL_PERMISSIONS,
  messages: { en: EN },
  ask: skillsAsk,
  access: {
    skills: { edit: ["skills.manage"] },
    // people's levels and successors: only who manages succession
    successionPlans: { view: "skills.succession", edit: ["skills.succession"] },
    skillAssessments: { view: "skills.succession", edit: ["skills.succession"] },
  },
  settingsAccess: { skills: ["skills.manage"] },
};
