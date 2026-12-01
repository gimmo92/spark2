import type { PermissionDef, SparkModule } from "@spark/core";
import { EN } from "./i18n/en";

const G = "Competenze";

/** Permissions of the skills module (Impostazioni → Permessi). Ids are stored in levels: never rename. */
export const SKILL_PERMISSIONS: PermissionDef[] = [
  { id: "skills.manage", group: G, label: "Gestire la libreria competenze", hint: "Creare, assegnare e generare con AI le competenze; categorie e scala" },
];

/**
 * Skills module (Competenze): the library (`skills`, readable by everyone logged in, written with
 * skills.manage) and its settings (doc "skills": categories, levels, default behaviours).
 */
export const skillsModule: SparkModule = {
  id: "skills",
  label: "Competenze",
  collections: ["skills"],
  permissions: SKILL_PERMISSIONS,
  messages: { en: EN },
  access: { skills: { edit: ["skills.manage"] } },
  settingsAccess: { skills: ["skills.manage"] },
};
