import type { AskContext } from "../ask/model";
import type { User } from "./data";

/**
 * Sections a module adds to a person's page (La mia azienda → Lista Utenti → user; `SparkModule.person`):
 * MBO schede and bonus, appraisal results, training, OKR, career, pay. Built in the browser from the
 * records the viewer may read (`data`), so permissions hold; modules translate their own strings (`tr`).
 */
export interface PersonItem {
  label: string;
  /** Figure on the right. */
  value?: string;
  /** Second line under the label. */
  sub?: string;
  href?: string;
  /** 0–100: a small bar under the row. */
  bar?: number;
  tone?: "green" | "amber" | "red" | "grey";
}

export interface PersonSection {
  id: string;
  title: string;
  /** "Vedi tutto" link of the section. */
  href?: string;
  items: PersonItem[];
}

export interface PersonContext extends AskContext {
  user: User;
  /** The module's own options (`SparkModule.options`). */
  options?: Record<string, unknown>;
}

export type PersonSource = (ctx: PersonContext) => PersonSection[] | Promise<PersonSection[]>;

/** A module's sections of the person page and the permission (scoped on the person) needed to see them. */
export interface PersonPlugin {
  /** Usually in the group `PROFILE_GROUP` of Impostazioni → Permessi. */
  permission: string;
  sections: PersonSource;
}

/** Group of the permissions that say what a person page shows beyond personal and organisational data. */
export const PROFILE_GROUP = "Pagina della persona";
/** Default of those permissions: managers see it for themselves and their reports, users not even for themselves. */
export const PROFILE_DEFAULTS = { MANAGER: ["self", "reports"] as ("self" | "reports")[] };
