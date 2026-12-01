import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseAdmin, requireCaller, type CallerConfig } from "@spark/core/server";
import type { User } from "@spark/core";
import { formIndex, personResult, type Appraisal, type AppraisalForm, type Calibration } from "../../lib/appraisal";
import type { ManagerRow, ReportDTO, ReportListDTO, ReportPerson } from "../../lib/report";
import { skillExpected, type LinkedSkill } from "../../lib/skillLink";
import { rows } from "../notify";

const full = (u?: User) => (u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email : "");

/**
 * GET /api/appraisal/report: the appraisals the caller can see reports of; `?id=<appraisal>`: results of
 * the people the caller may see (appraisal.manage = everybody; appraisal.reports.view = people in its
 * scope). Computed here so forms of other reviewers never reach the browser; reviewers of anonymous
 * directions are not named. The managers' heatmap (calibration) only for appraisal.manage.
 */
export function createAppraisalReportRoute(config: CallerConfig) {
  async function GET(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("appraisal")) return NextResponse.json({ error: "module" }, { status: 403 });
    const manage = caller.isAdmin || caller.can(caller.person, "appraisal.manage");
    const users = caller.users as User[];
    const visible = (id: string) => {
      if (manage) return true;
      const u = caller.byId.get(id);
      return !!u && caller.can(caller.person, "appraisal.reports.view", u);
    };
    if (!manage && !caller.can(caller.person, "appraisal.reports.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const db = getSupabaseAdmin();
    const id = request.nextUrl.searchParams.get("id");
    try {
      const appraisals = (await rows<Appraisal>(db, "appraisals", caller.tenant)).filter((a) => a.status !== "bozza");
      if (!id) {
        const body: ReportListDTO = {
          appraisals: appraisals
            .map((a) => ({ id: a.id, title: a.title, status: a.status, startDate: a.startDate, endDate: a.endDate, people: a.evaluateeIds.filter(visible).length }))
            .filter((a) => a.people > 0)
            .sort((a, b) => b.startDate.localeCompare(a.startDate)),
        };
        return NextResponse.json(body);
      }
      const a = appraisals.find((x) => x.id === id);
      if (!a) return NextResponse.json({ error: "missing" }, { status: 404 });
      const [forms, calibrations, skills] = await Promise.all([
        rows<AppraisalForm>(db, "appraisalForms", caller.tenant),
        rows<Calibration>(db, "appraisalCalibrations", caller.tenant),
        a.behaviours.some((b) => b.skillId) ? rows<LinkedSkill>(db, "skills", caller.tenant) : Promise.resolve([] as LinkedSkill[]),
      ]);
      const mine = forms.filter((f) => f.appraisalId === a.id);
      const people: ReportPerson[] = a.evaluateeIds.filter(visible).map((pid) => {
        const u = caller.byId.get(pid) as User | undefined;
        const cal = calibrations.find((c) => c.id === `${a.id}:${pid}`);
        const feedback: ReportPerson["feedback"] = [];
        for (const f of mine.filter((x) => x.evaluateeId === pid && x.status === "completata")) {
          const reviewer = a.anonymous[f.direction] ? undefined : full(caller.byId.get(f.reviewerId) as User | undefined);
          for (const [behaviourId, text] of Object.entries(f.comments ?? {})) if (text?.trim()) feedback.push({ direction: f.direction, reviewer, behaviourId, text: text.trim() });
          for (const s of a.sections) {
            const text = f.answers?.[s.id];
            if (text?.trim() && !s.potential) feedback.push({ direction: f.direction, reviewer, sectionId: s.id, text: text.trim() });
          }
        }
        const manager = u?.managerId ? (caller.byId.get(u.managerId) as User | undefined) : undefined;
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
          return { id: mid, name: full(users.find((u) => u.id === mid)) || mid, forms: list.length, byBehaviour, index: idx.reduce((s, x) => s + x, 0) / (idx.length || 1) };
        });
        managers.sort((x, y) => y.index - x.index);
      }
      const body: ReportDTO = {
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
      return NextResponse.json(body);
    } catch {
      return NextResponse.json({ error: "table" }, { status: 503 });
    }
  }
  return { GET };
}
