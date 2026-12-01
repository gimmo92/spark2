import type { Appraisal, Direction, PersonResult } from "./appraisal";

/** What GET /api/appraisal/report returns: only people the caller may see, reviewers hidden when anonymous. */
export interface ReportDTO {
  appraisal: Pick<Appraisal, "id" | "title" | "description" | "startDate" | "endDate" | "status" | "directions" | "anonymous" | "directionWeights" | "weighted" | "behaviours" | "scale" | "sections">;
  people: ReportPerson[];
  /** Managers' scores given in top-down forms (calibration heatmap), only for appraisal.manage. */
  managers?: ManagerRow[];
  canCalibrate: boolean;
}

export interface ReportPerson {
  id: string;
  name: string;
  email: string;
  role: string;
  team: string;
  company: string;
  managerId?: string;
  managerName?: string;
  result: PersonResult;
  /** Expected level per behaviour (skills of the Competenze library assigned to the person). */
  expected?: Record<string, number>;
  note?: string;
  /** Comments and section answers, reviewer named only when the direction isn't anonymous. */
  feedback: { direction: Direction; reviewer?: string; behaviourId?: string; sectionId?: string; text: string }[];
}

export interface ManagerRow {
  id: string;
  name: string;
  /** Top-down forms completed. */
  forms: number;
  /** Mean score given per behaviour (1…max). */
  byBehaviour: Record<string, number>;
  /** Mean index given (0-100). */
  index: number;
}

/** Appraisals the caller can see reports of (selector). */
export interface ReportListDTO {
  appraisals: { id: string; title: string; status: string; startDate: string; endDate: string; people: number }[];
}
