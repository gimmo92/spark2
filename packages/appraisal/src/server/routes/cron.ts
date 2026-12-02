import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseAdmin, sendgridConfigured } from "@spark/core/server";
import type { User } from "@spark/core";
import { isSampleAppraisal, today, type Appraisal, type AppraisalForm } from "../../lib/appraisal";
import { notifyReviewers, rows, save } from "../notify";

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/**
 * GET /api/cron/appraisal, daily (Vercel Cron, `Authorization: Bearer $CRON_SECRET`): for every active
 * appraisal of every company, the start email on its start date and the reminders every N days until
 * the end date, as set in its notification step. Writes the dates on the appraisal and the forms.
 */
export function createAppraisalCronRoute() {
  async function GET(request: NextRequest) {
    const secret = process.env.CRON_SECRET;
    if (!secret) return NextResponse.json({ error: "config", missing: ["CRON_SECRET"] }, { status: 503 });
    if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "forbidden" }, { status: 401 });
    if (!sendgridConfigured()) return NextResponse.json({ error: "email_config" }, { status: 503 });
    const db = getSupabaseAdmin();
    const now = today();
    // select("*"): single-tenant databases have no tenant column
    const { data, error } = await db.from("app_data").select("*").eq("collection", "appraisals").limit(10000);
    if (error) return NextResponse.json({ error: "table" }, { status: 503 });
    const log: { appraisal: string; kind: string; sent: number }[] = [];
    for (const row of data ?? []) {
      const a = row.data as Appraisal;
      const tenant = typeof row.tenant === "string" ? row.tenant : undefined;
      if (a.status !== "attiva" || a.startDate > now || a.endDate < now || isSampleAppraisal(a)) continue;
      const n = a.notifications;
      const kind = n.start.enabled && !a.startSentAt ? "start" : n.reminder.enabled && n.reminder.everyDays > 0 && days(a.lastReminderAt ?? a.startSentAt ?? a.startDate, now) >= n.reminder.everyDays ? "reminder" : null;
      if (!kind) continue;
      try {
        const [forms, users] = await Promise.all([rows<AppraisalForm>(db, "appraisalForms", tenant), rows<User>(db, "users", tenant)]);
        const r = await notifyReviewers({ appraisal: a, forms, users, kind, origin: request.nextUrl.origin });
        await save(db, "appraisals", tenant, [{ ...a, ...(kind === "start" ? { startSentAt: now } : { lastReminderAt: now }) }], "cron");
        const touched = forms.filter((f) => r.formIds.includes(f.id)).map((f) => ({ ...f, remindedAt: [...(f.remindedAt ?? []), now] }));
        await save(db, "appraisalForms", tenant, touched, "cron");
        log.push({ appraisal: a.id, kind, sent: r.sent });
      } catch {
        log.push({ appraisal: a.id, kind, sent: -1 });
      }
    }
    return NextResponse.json({ ok: true, log });
  }
  return { GET };
}
