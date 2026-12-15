import { skillsPerson } from "./lib/person";
import { PROFILE_DEFAULTS, PROFILE_GROUP, SCOPES, type Doc, type PermissionDef, type SparkModule } from "@spark/core";
import { EN } from "./i18n/en";
import { skillsAsk } from "./lib/ask";

const G = "Competenze";

/** Permissions of the skills module (Impostazioni → Permessi). Ids are stored in levels: never rename. */
export const SKILL_PERMISSIONS: PermissionDef[] = [
  { id: "skills.profile.view", group: PROFILE_GROUP, label: "Vedere piani di carriera e successione", hint: "Nella pagina della persona", scopes: SCOPES, defaults: PROFILE_DEFAULTS, },
  { id: "skills.manage", group: G, label: "Gestire la libreria competenze", hint: "Creare, assegnare e generare con AI le competenze; categorie e scala" },
  { id: "skills.succession", group: G, label: "Gestire i piani di successione", hint: "Vedere e valutare i livelli di competenza delle persone, designare i successori dei ruoli" },
  {
    id: "skills.careers.view",
    group: G,
    label: "Vedere i piani di carriera",
    hint: "Ruolo obiettivo, gap di competenze e azioni di sviluppo delle persone",
    scopes: SCOPES,
    defaults: { MANAGER: ["self", "reports"], UTENTE: ["self"] },
  },
  {
    id: "skills.careers.edit",
    group: G,
    label: "Gestire i piani di carriera",
    hint: "Creare e modificare i piani di carriera delle persone",
    scopes: SCOPES,
    defaults: { MANAGER: ["reports"] },
  },
];

/**
 * Skills module (Competenze): the library (`skills`, readable by everyone logged in, written with
 * skills.manage), its settings (doc "skills": categories, levels, default behaviours) and the succession
 * plans (`successionPlans`, `skillAssessments`: skills.succession only), the career paths (`careerPaths`,
 * readable by everyone, written with skills.manage) and the career plans (`careerPlans`, owned by the
 * person: skills.careers.view / skills.careers.edit scoped).
 */
export const skillsModule: SparkModule = {
  id: "skills",
  label: "Competenze",
  collections: ["skills", "successionPlans", "skillAssessments", "careerPaths", "careerPlans"],
  permissions: SKILL_PERMISSIONS,
  messages: { en: EN },
  ask: skillsAsk,
  person: { permission: "skills.profile.view", sections: skillsPerson },
  access: {
    skills: { edit: ["skills.manage"] },
    // people's levels and successors: only who manages succession
    successionPlans: { view: "skills.succession", edit: ["skills.succession"] },
    skillAssessments: { view: "skills.succession", edit: ["skills.succession"] },
    careerPaths: { edit: ["skills.manage"] },
    careerPlans: { owners: (d: Doc) => [(d as Doc & { userId?: string }).userId ?? ""], view: "skills.careers.view", edit: ["skills.careers.edit"] },
  },
  settingsAccess: { skills: ["skills.manage"] },
};
