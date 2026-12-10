import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { requireCaller, type Caller, type CallerConfig } from "../caller";
import { getSupabaseAdmin } from "../../supabase/admin";
import { sendNotificationEmail, sendgridConfigured } from "../../email/sendgrid";
import { publicOrigin } from "../publicUrl";
import { loadViewer } from "../../auth/viewer";
import { logActivity } from "../activity";
import { ADMIN_LEVEL, type Can } from "../../access/permissions";
import { fullName, type User } from "../../people/data";
import {
  WF_DEFINITIONS,
  WF_RUNS,
  canStart,
  cancelRun,
  completeStep,
  findStep,
  reportsOf,
  startRun,
  tick,
  wfId,
  type EngineCtx,
  type StepInput,
  type WfEmail,
  type WorkflowDef,
  type WorkflowRun,
} from "../../workflow/model";

type Db = ReturnType<typeof getSupabaseAdmin>;
const tenantCol = (tenant?: string) => (tenant === undefined ? {} : { tenant });

async function readAll<T>(db: Db, collection: string, tenant?: string, id?: string): Promise<T[]> {
  let q = db.from("app_data").select("data").eq("collection", collection);
  if (tenant !== undefined) q = q.eq("tenant", tenant);
  if (id) q = q.eq("id", id);
  const { data, error } = await q.limit(id ? 1 : 100000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => r.data as T);
}

async function saveRuns(db: Db, runs: WorkflowRun[], tenant: string | undefined, by: string) {
  if (!runs.length) return;
  const now = new Date().toISOString();
  const rows = runs.map((r) => ({ collection: WF_RUNS, id: r.id, data: r, updated_at: now, updated_by: by, ...tenantCol(tenant) }));
  const { error } = await db.from("app_data").upsert(rows, { onConflict: tenant === undefined ? "collection,id" : "tenant,collection,id" });
  if (error) throw new Error(error.message);
}

/** HR of the workflows: active non-admin users with "workflow.hr", else the admins. */
export function hrOf(users: User[], can: Can): string[] {
  const active = users.filter((u) => u.status !== "disattivato");
  const hr = active.filter((u) => u.level !== ADMIN_LEVEL && can(u, "workflow.hr"));
  return (hr.length ? hr : active.filter((u) => u.level === ADMIN_LEVEL)).map((u) => u.id);
}

const ctxOf = (users: User[], can: Can, orgName?: string): EngineCtx => ({ users, hr: hrOf(users, can), now: new Date().toISOString(), orgName });

/** Sends the emails of a move (best effort: a failed email never undoes the move). */
async function sendEmails(emails: WfEmail[], users: User[], link: (runId: string) => string, runId: string, skip?: string) {
  if (!sendgridConfigured()) return;
  const byId = new Map(users.map((u) => [u.id, u]));
  const jobs: Promise<unknown>[] = [];
  for (const e of emails)
    for (const id of new Set(e.to)) {
      const u = byId.get(id);
      if (!u?.email || id === skip || u.status === "disattivato") continue;
      jobs.push(sendNotificationEmail({ to: u.email, name: fullName(u), subject: e.subject, text: e.text, button: { label: "Apri in Spark", href: link(runId) } }).catch((err) => console.error("workflow email", err)));
    }
  await Promise.all(jobs);
}

/**
 * POST /api/workflow (module "workflow"): the only way runs change.
 * `{ start: { workflowId, subjectIds? } }` → one run per person (or one without a person),
 * `{ complete: { runId, values?, decision?, note? } }` → the current task of the caller,
 * `{ cancel: { runId, note? } }` → "workflow.manage", or who started it while nobody else acted yet.
 * Answers `{ runs }` (the runs written) for the browser store.
 */
export function createWorkflowRoute(config: CallerConfig & { org?: { name: string } }) {
  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("workflow")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    if (caller.impersonating) return NextResponse.json({ error: "readonly" }, { status: 403 });
    const body = (await request.json().catch(() => null)) as {
      start?: { workflowId?: string; subjectIds?: string[] };
      complete?: { runId?: string } & StepInput;
      cancel?: { runId?: string; note?: string };
    } | null;
    if (!body) return NextResponse.json({ error: "input" }, { status: 400 });
    const me = caller.person!.id;
    const db = getSupabaseAdmin();
    const ctx = ctxOf(caller.users, caller.can, config.org?.name);
    const origin = publicOrigin(request);
    const link = (id: string) => `${origin}/workflow/dettaglio?id=${encodeURIComponent(id)}`;
    try {
      if (body.start) return await start(caller, db, ctx, body.start, link);
      const runId = body.complete?.runId ?? body.cancel?.runId;
      if (typeof runId !== "string") return NextResponse.json({ error: "input" }, { status: 400 });
      const [stored] = await readAll<WorkflowRun>(db, WF_RUNS, caller.tenant, runId);
      if (!stored) return NextResponse.json({ error: "not_found" }, { status: 404 });
      // a wait already due moves on first
      const run = tick(stored, ctx)?.run ?? stored;
      if (body.cancel) {
        const own = run.startedBy === me && run.history.every((h) => !h.by || h.by === me);
        if (!caller.can(caller.person, "workflow.manage") && !own) return NextResponse.json({ error: "forbidden" }, { status: 403 });
        if (run.status !== "in_corso") return NextResponse.json({ error: "closed" }, { status: 409 });
        const next = cancelRun(run, me, body.cancel.note, ctx.now);
        await saveRuns(db, [next], caller.tenant, caller.email);
        const others = next.participants.filter((id) => id !== me);
        await sendEmails([{ to: others, subject: `${next.name}: annullato`, text: `Il workflow "${next.name}" è stato annullato.` }], caller.users, link, next.id);
        return NextResponse.json({ runs: [next] });
      }
      const { values, decision, note } = body.complete!;
      let moved;
      try {
        moved = completeStep(run, me, { values, decision, note }, ctx);
      } catch (e) {
        const code = (e as Error).message;
        return NextResponse.json({ error: code }, { status: code === "forbidden" ? 403 : code === "input" ? 400 : 409 });
      }
      await saveRuns(db, [moved.run], caller.tenant, caller.email);
      await sendEmails(moved.emails, caller.users, link, moved.run.id, me);
      logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "workflow:step", detail: moved.run.name });
      return NextResponse.json({ runs: [moved.run] });
    } catch (e) {
      console.error("workflow", e);
      return NextResponse.json({ error: "table" }, { status: 503 });
    }
  }

  async function start(caller: Caller, db: Db, ctx: EngineCtx, input: { workflowId?: string; subjectIds?: string[] }, link: (id: string) => string) {
    if (typeof input.workflowId !== "string") return NextResponse.json({ error: "input" }, { status: 400 });
    const [def] = await readAll<WorkflowDef>(db, WF_DEFINITIONS, caller.tenant, input.workflowId);
    if (!def) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const me = caller.person!.id;
    const isHr = caller.isAdmin || ctx.hr.includes(me) || caller.can(caller.person, "workflow.hr");
    const reports = reportsOf(me, caller.users);
    const subjects = def.aboutPerson ? [...new Set((input.subjectIds ?? []).filter((id) => typeof id === "string"))].slice(0, 500) : [undefined];
    if (!subjects.length) return NextResponse.json({ error: "input" }, { status: 400 });
    if (subjects.some((s) => (s && !caller.users.some((u) => u.id === s && u.status !== "disattivato")) || !canStart(def, me, s, isHr, reports)))
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const moves = subjects.map((s) => startRun(def, me, s, ctx, wfId("run")));
    await saveRuns(db, moves.map((m) => m.run), caller.tenant, caller.email);
    for (const m of moves) await sendEmails(m.emails, caller.users, link, m.run.id, me);
    logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "workflow:start", detail: `${def.name} · ${moves.length}` });
    return NextResponse.json({ runs: moves.map((m) => m.run) });
  }

  return { POST };
}

/**
 * GET /api/cron/workflow, daily (Vercel Cron, `Authorization: Bearer $CRON_SECRET`): waits whose date
 * has come move on (and send their emails), and one reminder for every task past its due date.
 */
export function createWorkflowCronRoute(config: CallerConfig & { org?: { name: string } }) {
  async function GET(request: NextRequest) {
    const secret = process.env.CRON_SECRET;
    if (!secret) return NextResponse.json({ error: "config", missing: ["CRON_SECRET"] }, { status: 503 });
    if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "forbidden" }, { status: 401 });
    const db = getSupabaseAdmin();
    // select("*"): single-tenant databases have no tenant column
    const { data, error } = await db.from("app_data").select("*").eq("collection", WF_RUNS).limit(100000);
    if (error) return NextResponse.json({ error: "table" }, { status: 503 });
    const open = (data ?? []).filter((r) => (r.data as WorkflowRun).status === "in_corso");
    const tenants = [...new Set(open.map((r) => (typeof r.tenant === "string" ? r.tenant : undefined)))];
    const origin = publicOrigin(request);
    const link = (id: string) => `${origin}/workflow/dettaglio?id=${encodeURIComponent(id)}`;
    let moved = 0;
    let reminded = 0;
    for (const tenant of tenants) {
      // permissions of the company (HR of the workflows) from a system viewer
      const v = await loadViewer("cron@spark", config, tenant);
      if ("error" in v) continue;
      const ctx = ctxOf(v.users, v.can, config.org?.name);
      const changed: WorkflowRun[] = [];
      for (const row of open.filter((r) => (typeof r.tenant === "string" ? r.tenant : undefined) === tenant)) {
        let run = row.data as WorkflowRun;
        const t = tick(run, ctx);
        if (t) {
          run = t.run;
          moved++;
          await sendEmails(t.emails, v.users, link, run.id);
        }
        const c = run.current;
        if (c?.due && !c.reminded && c.due < ctx.now && c.assignees.length) {
          run = { ...run, current: { ...c, reminded: true } };
          reminded++;
          const step = findStep(run.steps, c.stepId);
          await sendEmails([{ to: c.assignees, subject: `Promemoria: ${run.name}`, text: `L'attività "${step?.title ?? ""}" del workflow "${run.name}" è scaduta.` }], v.users, link, run.id);
        }
        if (run !== row.data) changed.push(run);
      }
      await saveRuns(db, changed, tenant, "cron");
    }
    return NextResponse.json({ ok: true, moved, reminded });
  }
  return { GET };
}
