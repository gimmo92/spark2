import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseAdmin, requireCaller, type CallerConfig } from "@spark/core/server";
import type { User } from "@spark/core";
import { isSampleAppraisal, type Appraisal, type AppraisalForm } from "../../lib/appraisal";
import { notifyReviewers, rows } from "../notify";

/**
 * POST /api/appraisal/notify `{ appraisalId, kind: "start" | "reminder", formIds? }` (appraisal.manage):
 * emails the reviewers with forms still to fill (all, or just `formIds`). The page then records the
 * date on the appraisal / forms. Answers `{ sent, failed, formIds, at }`.
 */
export function createAppraisalNotifyRoute(config: CallerConfig) {
  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("appraisal")) return NextResponse.json({ error: "module" }, { status: 403 });
    if (!caller.isAdmin && !caller.can(caller.person, "appraisal.manage")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const body = (await request.json().catch(() => null)) as { appraisalId?: unknown; kind?: unknown; formIds?: unknown } | null;
    const id = typeof body?.appraisalId === "string" ? body.appraisalId : "";
    const kind = body?.kind === "start" ? "start" : "reminder";
    const only = Array.isArray(body?.formIds) ? body.formIds.filter((x): x is string => typeof x === "string").slice(0, 5000) : undefined;
    if (!id) return NextResponse.json({ error: "body" }, { status: 400 });
    const db = getSupabaseAdmin();
    try {
      const [appraisal] = await rows<Appraisal>(db, "appraisals", caller.tenant, id);
      if (!appraisal) return NextResponse.json({ error: "missing" }, { status: 404 });
      if (isSampleAppraisal(appraisal)) return NextResponse.json({ error: "sample" }, { status: 409 });
      const forms = await rows<AppraisalForm>(db, "appraisalForms", caller.tenant);
      const result = await notifyReviewers({ appraisal, forms, users: caller.users as User[], kind, origin: request.nextUrl.origin, only });
      return NextResponse.json({ ...result, at: new Date().toISOString().slice(0, 10) });
    } catch (e) {
      const code = (e as { code?: string }).code;
      return NextResponse.json({ error: code === "email_config" ? "email_config" : "table" }, { status: 503 });
    }
  }
  return { POST };
}
