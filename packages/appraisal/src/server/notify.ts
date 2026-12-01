import "server-only";
import { getSupabaseAdmin, sendNotificationEmail, sendgridConfigured } from "@spark/core/server";
import type { User } from "@spark/core";
import { fillTemplate, itDate, waitingFor, type Appraisal, type AppraisalForm } from "../lib/appraisal";

type Db = ReturnType<typeof getSupabaseAdmin>;

/** Records of one collection (multi-tenant apps: of one tenant; `tenant` undefined = single-tenant database). */
export async function rows<T>(db: Db, collection: string, tenant: string | undefined, id?: string): Promise<T[]> {
  let q = db.from("app_data").select("data").eq("collection", collection);
  if (tenant !== undefined) q = q.eq("tenant", tenant);
  if (id) q = q.eq("id", id);
  const { data, error } = await q.limit(100000);
  if (error) throw error;
  return (data ?? []).map((r) => r.data as T);
}

/** Saves records back (same tenant), e.g. reminder timestamps written by the server. */
export async function save(db: Db, collection: string, tenant: string | undefined, docs: { id: string }[], by: string) {
  if (!docs.length) return;
  const now = new Date().toISOString();
  const { error } = await db
    .from("app_data")
    .upsert(
      docs.map((d) => ({ collection, id: d.id, data: d, updated_at: now, updated_by: by, ...(tenant !== undefined && { tenant }) })),
      { onConflict: tenant === undefined ? "collection,id" : "tenant,collection,id" },
    );
  if (error) throw error;
}

/**
 * Emails the reviewers of an appraisal who still have forms to fill (one email each, with how many):
 * the start notice or a reminder, with the texts set in the appraisal. `only`: just these forms.
 * Returns the forms each email covered.
 */
export async function notifyReviewers({
  appraisal,
  forms,
  users,
  kind,
  origin,
  only,
}: {
  appraisal: Appraisal;
  forms: AppraisalForm[];
  users: User[];
  kind: "start" | "reminder";
  origin: string;
  only?: string[];
}): Promise<{ sent: number; failed: number; formIds: string[] }> {
  if (!sendgridConfigured()) throw Object.assign(new Error("email_config"), { code: "email_config" });
  // forms still waiting for an earlier type (sequential appraisals) are not due yet
  const pending = forms.filter((f) => f.appraisalId === appraisal.id && f.status !== "completata" && (!only || only.includes(f.id)) && !waitingFor(appraisal, forms, f));
  const byReviewer = new Map<string, AppraisalForm[]>();
  for (const f of pending) byReviewer.set(f.reviewerId, [...(byReviewer.get(f.reviewerId) ?? []), f]);
  const text = kind === "start" ? appraisal.notifications.start : appraisal.notifications.reminder;
  let sent = 0;
  let failed = 0;
  const formIds: string[] = [];
  for (const [reviewerId, list] of byReviewer) {
    const u = users.find((x) => x.id === reviewerId);
    if (!u?.email || u.status === "disattivato") continue;
    const vars = { nome: u.firstName || u.email, valutazione: appraisal.title, scadenza: itDate(appraisal.endDate), da_compilare: list.length };
    try {
      await sendNotificationEmail({
        to: u.email,
        name: `${u.firstName} ${u.lastName}`.trim(),
        subject: fillTemplate(text.subject, vars),
        text: fillTemplate(text.message, vars),
        button: { label: "Compila le valutazioni", href: `${origin}/valutazioni/compila` },
      });
      sent++;
      formIds.push(...list.map((f) => f.id));
    } catch {
      failed++;
    }
  }
  return { sent, failed, formIds };
}
