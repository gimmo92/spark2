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
