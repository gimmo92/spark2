import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseAdmin, requireCaller, type CallerConfig } from "@spark/core/server";
import type { User } from "@spark/core";
import type { Appraisal, AppraisalForm, Calibration } from "../../lib/appraisal";
import { buildReport, reportList } from "../../lib/report";
import type { LinkedSkill } from "../../lib/skillLink";
import { rows } from "../notify";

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
        const body = reportList(appraisals, visible);
        return NextResponse.json(body);
      }
      const a = appraisals.find((x) => x.id === id);
      if (!a) return NextResponse.json({ error: "missing" }, { status: 404 });
      const [forms, calibrations, skills] = await Promise.all([
        rows<AppraisalForm>(db, "appraisalForms", caller.tenant),
        rows<Calibration>(db, "appraisalCalibrations", caller.tenant),
        a.behaviours.some((b) => b.skillId) ? rows<LinkedSkill>(db, "skills", caller.tenant) : Promise.resolve([] as LinkedSkill[]),
      ]);
      const body = buildReport({ appraisal: a, forms, calibrations, skills, users, visible, manage });
      return NextResponse.json(body);
    } catch {
      return NextResponse.json({ error: "table" }, { status: 503 });
    }
  }
  return { GET };
}
