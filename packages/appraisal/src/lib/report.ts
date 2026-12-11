import type { User } from "@spark/core";
import { formIndex, personResult, type Appraisal, type AppraisalForm, type Calibration, type Direction, type PersonResult } from "./appraisal";
import { skillExpected, type LinkedSkill } from "./skillLink";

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

const full = (u?: User) => (u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email : "");

/** Appraisals (drafts left out) with people the caller may see. */
export function reportList(appraisals: Appraisal[], visible: (userId: string) => boolean): ReportListDTO {
  return {
    appraisals: appraisals
      .map((a) => ({ id: a.id, title: a.title, status: a.status, startDate: a.startDate, endDate: a.endDate, people: a.evaluateeIds.filter(visible).length }))
      .filter((a) => a.people > 0)
      .sort((a, b) => b.startDate.localeCompare(a.startDate)),
  };
}

/** Results of an appraisal for a caller: only `visible` people, reviewers of anonymous directions not named. */
export function buildReport({
  appraisal: a,
  forms,
  calibrations,
  skills,
  users,
  visible,
  manage,
}: {
  appraisal: Appraisal;
  forms: AppraisalForm[];
  calibrations: Calibration[];
  skills: LinkedSkill[];
  users: User[];
  visible: (userId: string) => boolean;
  /** Who manages appraisals: calibration notes and the managers' heatmap. */
  manage: boolean;
}): ReportDTO {
  const byId = new Map(users.map((u) => [u.id, u]));
  const mine = forms.filter((f) => f.appraisalId === a.id);
  const people: ReportPerson[] = a.evaluateeIds.filter(visible).map((pid) => {
    const u = byId.get(pid);
    const cal = calibrations.find((c) => c.id === `${a.id}:${pid}`);
    const feedback: ReportPerson["feedback"] = [];
    for (const f of mine.filter((x) => x.evaluateeId === pid && x.status === "completata")) {
      const reviewer = a.anonymous[f.direction] ? undefined : full(byId.get(f.reviewerId));
      for (const [behaviourId, text] of Object.entries(f.comments ?? {})) if (text?.trim()) feedback.push({ direction: f.direction, reviewer, behaviourId, text: text.trim() });
      for (const s of a.sections) {
        const text = f.answers?.[s.id];
        if (text?.trim() && !s.potential) feedback.push({ direction: f.direction, reviewer, sectionId: s.id, text: text.trim() });
      }
    }
    const manager = u?.managerId ? byId.get(u.managerId) : undefined;
    const expected: Record<string, number> = {};
    for (const b of a.behaviours) {
      const skill = b.skillId ? skills.find((s) => s.id === b.skillId) : undefined;
      const lv = skill && u ? skillExpected(skill, u) : undefined;
      if (lv != null) expected[b.id] = lv;
    }
    return {
      id: pid,
      name: full(u) || pid,
      email: u?.email ?? "",
      role: u?.role ?? "",
      team: u?.team ?? "",
      company: u?.company ?? "",
      managerId: u?.managerId,
      managerName: manager ? full(manager) : undefined,
      result: personResult(a, forms, pid, cal),
      ...(Object.keys(expected).length && { expected }),
      ...(manage && cal?.note && { note: cal.note }),
      feedback,
    };
  });
  let managers: ManagerRow[] | undefined;
  if (manage) {
    const byManager = new Map<string, AppraisalForm[]>();
    for (const f of mine) if (f.direction === "top_down" && f.status === "completata") byManager.set(f.reviewerId, [...(byManager.get(f.reviewerId) ?? []), f]);
    managers = [...byManager].map(([mid, list]) => {
      const byBehaviour: Record<string, number> = {};
      for (const b of a.behaviours) {
        const xs = list.map((f) => f.scores[b.id]).filter((x): x is number => !!x);
        if (xs.length) byBehaviour[b.id] = xs.reduce((s, x) => s + x, 0) / xs.length;
      }
      const idx = list.map((f) => formIndex(a, f)).filter((x): x is number => x != null);
      return { id: mid, name: full(byId.get(mid)) || mid, forms: list.length, byBehaviour, index: idx.reduce((s, x) => s + x, 0) / (idx.length || 1) };
    });
    managers.sort((x, y) => y.index - x.index);
  }
  return {
    appraisal: {
      id: a.id,
      title: a.title,
      description: a.description,
      startDate: a.startDate,
      endDate: a.endDate,
      status: a.status,
      directions: a.directions,
      anonymous: a.anonymous,
      directionWeights: a.directionWeights,
      weighted: a.weighted,
      behaviours: a.behaviours,
      scale: a.scale,
      sections: a.sections,
    },
    people,
    ...(managers && { managers }),
    canCalibrate: manage,
  };
}
