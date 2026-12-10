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
import type { Doc } from "../../config";
import {
  ATTACHMENT_MAX,
  WF_DEFINITIONS,
  WF_RUNS,
  allFields,
  canStart,
  cancelRun,
  completeStep,
  dueStarts,
  findStep,
  isFile,
  privateFieldIds,
  reassignTask,
  reportsOf,
  seesPrivate,
  splitPrivate,
  startRun,
  tick,
  wfId,
  type EngineCtx,
  type FieldValue,
  type Move,
  type RunEvent,
  type StepInput,
  type WfEffect,
  type WfEmail,
  type WorkflowDef,
  type WorkflowRun,
} from "../../workflow/model";

/** Server-only: reserved values of a run (id = run id) and attached files (id = run:file). */
const WF_PRIVATE = "_wfPrivate";
const WF_FILES = "_wfFiles";

type Db = ReturnType<typeof getSupabaseAdmin>;
type WorkflowRouteConfig = CallerConfig & { org?: { name: string } };
const tenantCol = (tenant?: string) => (tenant === undefined ? {} : { tenant });
const conflict = (tenant?: string) => (tenant === undefined ? "collection,id" : "tenant,collection,id");

async function readAll<T>(db: Db, collection: string, tenant?: string, id?: string): Promise<T[]> {
  let q = db.from("app_data").select("data").eq("collection", collection);
  if (tenant !== undefined) q = q.eq("tenant", tenant);
  if (id) q = q.eq("id", id);
  const { data, error } = await q.limit(id ? 1 : 100000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => r.data as T);
}

async function writeDocs(db: Db, collection: string, docs: readonly Doc[] | WorkflowDef[], tenant: string | undefined, by: string) {
  if (!docs.length) return;
  const now = new Date().toISOString();
  const rows = docs.map((d) => ({ collection, id: d.id, data: d, updated_at: now, updated_by: by, ...tenantCol(tenant) }));
  const { error } = await db.from("app_data").upsert(rows, { onConflict: conflict(tenant) });
  if (error) throw new Error(error.message);
}

/** Saves runs: reserved values go to `_wfPrivate`, the run itself (served by /api/data) without them. */
async function saveRuns(db: Db, runs: WorkflowRun[], tenant: string | undefined, by: string) {
  const open: WorkflowRun[] = [];
  const reserved: Doc[] = [];
  for (const r of runs) {
    const split = splitPrivate(r);
    open.push(split.run);
    if (privateFieldIds(r.steps).length) reserved.push({ id: r.id, values: split.reserved } as Doc);
  }
  await writeDocs(db, WF_PRIVATE, reserved, tenant, by);
  await writeDocs(db, WF_RUNS, open, tenant, by);
}

/** A run with its reserved values back (what the engine works on). */
async function loadRun(db: Db, tenant: string | undefined, id: string): Promise<WorkflowRun | undefined> {
  const [run] = await readAll<WorkflowRun>(db, WF_RUNS, tenant, id);
  if (!run || !privateFieldIds(run.steps).length) return run;
  const [p] = await readAll<{ values?: Record<string, FieldValue> }>(db, WF_PRIVATE, tenant, id);
  return { ...run, values: { ...run.values, ...(p?.values ?? {}) } };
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
 * Webhooks and module actions of a move. A failure never undoes the move: it is written in the run's
 * history (and the run saved again) so HR sees it.
 */
async function runEffects(effects: WfEffect[], run: WorkflowRun, config: WorkflowRouteConfig, modules: string[], db: Db, tenant: string | undefined, users: User[], by: string): Promise<WorkflowRun> {
  if (!effects.length) return run;
  const notes: RunEvent[] = [];
  const now = () => new Date().toISOString();
  for (const e of effects) {
    try {
      if (e.kind === "webhook") {
        const res = await fetch(e.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(e.body), signal: AbortSignal.timeout(10000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        continue;
      }
      const mod = config.modules.find((m) => m.id === e.module && modules.includes(m.id));
      const action = mod?.workflow?.actions?.find((a) => a.id === e.action);
      if (!action) throw new Error("azione non disponibile");
      const result = await action.run({
        runId: e.runId,
        workflowName: run.name,
        subjectId: e.subjectId,
        startedBy: e.startedBy,
        values: e.values,
        fields: e.fields,
        params: e.params,
        users,
        now: now(),
        read: (collection) => readAll(db, collection, tenant),
        write: (collection, docs) => writeDocs(db, collection, docs, tenant, by),
      });
      if (result) notes.push({ stepId: "azione", kind: "azione", title: action.label, at: now(), note: result });
    } catch (err) {
      console.error("workflow effect", e.kind, err);
      notes.push({ stepId: e.kind, kind: e.kind, title: e.kind === "webhook" ? "Invio al sistema non riuscito" : "Azione non riuscita", at: now(), note: err instanceof Error ? err.message.slice(0, 300) : "errore" });
    }
  }
  if (!notes.length) return run;
  const next = { ...run, history: [...run.history, ...notes] };
  await saveRuns(db, [next], tenant, by);
  return next;
}

/** Uploaded attachments of a step's values: bytes to `_wfFiles`, the value keeps name and size. */
async function storeFiles(db: Db, run: WorkflowRun, values: Record<string, FieldValue> | undefined, tenant: string | undefined, by: string): Promise<Record<string, FieldValue> | null> {
  if (!values) return values ?? {};
  const files = new Map(allFields(run.steps).filter((f) => f.type === "allegato").map((f) => [f.id, f]));
  const out: Record<string, FieldValue> = { ...values };
  const docs: Doc[] = [];
  for (const [id, v] of Object.entries(values)) {
    if (!files.has(id)) {
      if (isFile(v)) delete out[id];
      continue;
    }
    if (!isFile(v)) {
      delete out[id];
      continue;
    }
    if (!v.data) {
      // an attachment already stored: only its own value may be sent back
      const old = run.values[id];
      if (!isFile(old) || old.fileId !== v.fileId) delete out[id];
      else out[id] = old;
      continue;
    }
    const m = /^data:([\w./+-]+);base64,/.exec(v.data);
    const size = Math.round(((v.data.length - (m?.[0].length ?? 0)) * 3) / 4);
    if (!m || size > ATTACHMENT_MAX) return null;
    const fileId = wfId("file");
    docs.push({ id: `${run.id}:${fileId}`, name: String(v.name).slice(0, 200), data: v.data, size } as Doc);
    out[id] = { fileId, name: String(v.name).slice(0, 200), size };
  }
  await writeDocs(db, WF_FILES, docs, tenant, by);
  return out;
}

/** May the caller read this run (participants, HR, workflow managers, who sees the person)? */
function readsRun(caller: Caller, run: WorkflowRun, isHr: boolean) {
  const me = caller.person?.id ?? "";
  if (isHr || caller.isAdmin || caller.can(caller.person, "workflow.manage") || run.participants.includes(me)) return true;
  const subject = caller.users.find((u) => u.id === (run.subjectId ?? run.startedBy));
  return !!subject && caller.can(caller.person, "workflow.view", subject);
}

/**
 * /api/workflow (module "workflow"): the only way runs change.
 * POST `{ start: { workflowId, subjectIds? } }` → one run per person (or one without a person),
 * `{ complete: { runId, values?, decision?, note? } }` → the current task of the caller,
 * `{ reassign: { runId, to, note? } }` → an assignee delegates, HR / managers reassign,
 * `{ cancel: { runId, note? } }` → "workflow.manage", or who started it while nobody else acted yet.
 * Answers `{ runs }` (the runs written, reserved values left out) for the browser store.
 * GET `?private=<runId>` → `{ values }` reserved values the caller may see; `?file=<runId>:<fileId>` → the file.
 */
export function createWorkflowRoute(config: WorkflowRouteConfig) {
  async function guard() {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("workflow")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    return caller;
  }
  const hrIn = (caller: Caller, ctx: EngineCtx) => caller.isAdmin || ctx.hr.includes(caller.person?.id ?? "") || caller.can(caller.person, "workflow.hr");

  async function GET(request: NextRequest) {
    const caller = await guard();
    if (caller instanceof NextResponse) return caller;
    const db = getSupabaseAdmin();
    const ctx = ctxOf(caller.users, caller.can, config.org?.name);
    const isHr = hrIn(caller, ctx) || caller.can(caller.person, "workflow.manage");
    const url = new URL(request.url);
    try {
      const runId = url.searchParams.get("private") ?? url.searchParams.get("file")?.split(":")[0] ?? "";
      const run = runId ? await loadRun(db, caller.tenant, runId) : undefined;
      if (!run || !readsRun(caller, run, isHr)) return NextResponse.json({ error: "not_found" }, { status: 404 });
      const me = caller.person?.id ?? "";
      if (url.searchParams.has("private")) {
        const ids = privateFieldIds(run.steps);
        const values = seesPrivate(run, me, isHr) ? Object.fromEntries(ids.filter((id) => id in run.values).map((id) => [id, run.values[id]])) : {};
        return NextResponse.json({ values });
      }
      const fileId = url.searchParams.get("file")!.slice(runId.length + 1);
      const field = allFields(run.steps).find((f) => isFile(run.values[f.id]) && (run.values[f.id] as { fileId: string }).fileId === fileId);
      if (!field || (field.private && !seesPrivate(run, me, isHr))) return NextResponse.json({ error: "not_found" }, { status: 404 });
      const [file] = await readAll<{ name: string; data: string }>(db, WF_FILES, caller.tenant, `${runId}:${fileId}`);
      if (!file) return NextResponse.json({ error: "not_found" }, { status: 404 });
      return NextResponse.json({ name: file.name, data: file.data });
    } catch (e) {
      console.error("workflow get", e);
      return NextResponse.json({ error: "table" }, { status: 503 });
    }
  }

  async function POST(request: NextRequest) {
    const caller = await guard();
    if (caller instanceof NextResponse) return caller;
    if (caller.impersonating) return NextResponse.json({ error: "readonly" }, { status: 403 });
    const body = (await request.json().catch(() => null)) as {
      start?: { workflowId?: string; subjectIds?: string[] };
      complete?: { runId?: string } & StepInput;
      reassign?: { runId?: string; to?: string; note?: string };
      cancel?: { runId?: string; note?: string };
    } | null;
    if (!body) return NextResponse.json({ error: "input" }, { status: 400 });
    const me = caller.person!.id;
    const db = getSupabaseAdmin();
    const ctx = ctxOf(caller.users, caller.can, config.org?.name);
    const isHr = hrIn(caller, ctx);
    const origin = publicOrigin(request);
    const link = (id: string) => `${origin}/workflow/dettaglio?id=${encodeURIComponent(id)}`;
    // the browser never gets reserved values back from a move
    const answer = (runs: WorkflowRun[]) => NextResponse.json({ runs: runs.map((r) => splitPrivate(r).run) });
    const finish = async (moved: Move) => {
      await saveRuns(db, [moved.run], caller.tenant, caller.email);
      await sendEmails(moved.emails, caller.users, link, moved.run.id, me);
      return runEffects(moved.effects, moved.run, config, caller.modules, db, caller.tenant, caller.users, caller.email);
    };
    try {
      if (body.start) return await start(caller, db, ctx, isHr, body.start, link, answer);
      const runId = body.complete?.runId ?? body.cancel?.runId ?? body.reassign?.runId;
      if (typeof runId !== "string") return NextResponse.json({ error: "input" }, { status: 400 });
      const stored = await loadRun(db, caller.tenant, runId);
      if (!stored) return NextResponse.json({ error: "not_found" }, { status: 404 });
      // a wait or an escalation already due happens first
      const due = tick(stored, ctx);
      let run = due ? await finish(due) : stored;
      if (body.cancel) {
        const own = run.startedBy === me && run.history.every((h) => !h.by || h.by === me);
        if (!caller.can(caller.person, "workflow.manage") && !own) return NextResponse.json({ error: "forbidden" }, { status: 403 });
        if (run.status !== "in_corso") return NextResponse.json({ error: "closed" }, { status: 409 });
        const next = cancelRun(run, me, body.cancel.note, ctx.now);
        await saveRuns(db, [next], caller.tenant, caller.email);
        const others = next.participants.filter((id) => id !== me);
        await sendEmails([{ to: others, subject: `${next.name}: annullato`, text: `Il workflow "${next.name}" è stato annullato.` }], caller.users, link, next.id);
        return answer([next]);
      }
      let moved: Move;
      try {
        if (body.reassign) {
          if (typeof body.reassign.to !== "string") return NextResponse.json({ error: "input" }, { status: 400 });
          moved = reassignTask(run, me, body.reassign.to, ctx, isHr || caller.can(caller.person, "workflow.manage"), body.reassign.note);
        } else {
          const values = await storeFiles(db, run, body.complete!.values, caller.tenant, caller.email);
          if (!values) return NextResponse.json({ error: "file" }, { status: 400 });
          const { decision, note } = body.complete!;
          moved = completeStep(run, me, { values, decision, note }, ctx);
        }
      } catch (e) {
        const code = (e as Error).message;
        return NextResponse.json({ error: code }, { status: code === "forbidden" ? 403 : code === "input" ? 400 : 409 });
      }
      run = await finish(moved);
      logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "workflow:step", detail: run.name });
      return answer([run]);
    } catch (e) {
      console.error("workflow", e);
      return NextResponse.json({ error: "table" }, { status: 503 });
    }
  }

  async function start(
    caller: Caller,
    db: Db,
    ctx: EngineCtx,
    isHr: boolean,
    input: { workflowId?: string; subjectIds?: string[] },
    link: (id: string) => string,
    answer: (runs: WorkflowRun[]) => NextResponse,
  ) {
    if (typeof input.workflowId !== "string") return NextResponse.json({ error: "input" }, { status: 400 });
    const [def] = await readAll<WorkflowDef>(db, WF_DEFINITIONS, caller.tenant, input.workflowId);
    if (!def) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const me = caller.person!.id;
    const reports = reportsOf(me, caller.users);
    const subjects = def.aboutPerson ? [...new Set((input.subjectIds ?? []).filter((id) => typeof id === "string"))].slice(0, 1000) : [undefined];
    if (!subjects.length) return NextResponse.json({ error: "input" }, { status: 400 });
    if (subjects.some((s) => (s && !caller.users.some((u) => u.id === s && u.status !== "disattivato")) || !canStart(def, me, s, isHr, reports)))
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const moves = subjects.map((s) => startRun(def, me, s, ctx, wfId("run")));
    await saveRuns(db, moves.map((m) => m.run), caller.tenant, caller.email);
    const runs: WorkflowRun[] = [];
    for (const m of moves) {
      await sendEmails(m.emails, caller.users, link, m.run.id, me);
      runs.push(await runEffects(m.effects, m.run, config, caller.modules, db, caller.tenant, caller.users, caller.email));
    }
    logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "workflow:start", detail: `${def.name} · ${moves.length}` });
    return answer(runs);
  }

  return { GET, POST };
}

/**
 * GET /api/cron/workflow, daily (Vercel Cron, `Authorization: Bearer $CRON_SECRET`): automatic starts
 * of published workflows, waits whose date has come, escalations, and one reminder for every task past
 * its due date.
 */
export function createWorkflowCronRoute(config: WorkflowRouteConfig) {
  async function GET(request: NextRequest) {
    const secret = process.env.CRON_SECRET;
    if (!secret) return NextResponse.json({ error: "config", missing: ["CRON_SECRET"] }, { status: 503 });
    if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "forbidden" }, { status: 401 });
    const db = getSupabaseAdmin();
    // select("*"): single-tenant databases have no tenant column
    const [runRows, defRows] = await Promise.all([
      db.from("app_data").select("*").eq("collection", WF_RUNS).limit(100000),
      db.from("app_data").select("*").eq("collection", WF_DEFINITIONS).limit(10000),
    ]);
    if (runRows.error || defRows.error) return NextResponse.json({ error: "table" }, { status: 503 });
    const tenantOf = (r: { tenant?: unknown }) => (typeof r.tenant === "string" ? r.tenant : undefined);
    const allRuns = runRows.data ?? [];
    const open = allRuns.filter((r) => (r.data as WorkflowRun).status === "in_corso");
    const auto = (defRows.data ?? []).filter((r) => (r.data as WorkflowDef).status === "pubblicato" && (r.data as WorkflowDef).triggers?.length);
    const tenants = [...new Set([...open, ...auto].map(tenantOf))];
    const origin = publicOrigin(request);
    const link = (id: string) => `${origin}/workflow/dettaglio?id=${encodeURIComponent(id)}`;
    let moved = 0;
    let reminded = 0;
    let started = 0;
    for (const tenant of tenants) {
      // permissions of the company (HR of the workflows) from a system viewer
      const v = await loadViewer("cron@spark", config, tenant);
      if ("error" in v) continue;
      const ctx = ctxOf(v.users, v.can, config.org?.name);
      const modules = config.modules.map((m) => m.id);
      try {
        // automatic starts
        for (const row of auto.filter((r) => tenantOf(r) === tenant)) {
          const def = row.data as WorkflowDef;
          const due = dueStarts(def, v.users, ctx.now);
          const had = new Set(allRuns.filter((r) => tenantOf(r) === tenant && (r.data as WorkflowRun).workflowId === def.id).map((r) => (r.data as WorkflowRun).subjectId ?? (r.data as WorkflowRun).startedBy));
          // a new user gets the workflow once; yearly / dated starts always run
          const people = [...due.people, ...due.fresh.filter((id) => !had.has(id))];
          const by = ctx.hr[0];
          const moves = by ? people.map((id) => (def.aboutPerson ? startRun(def, by, id, ctx, wfId("run"), true) : startRun(def, id, undefined, ctx, wfId("run"), true))) : [];
          await saveRuns(db, moves.map((m) => m.run), tenant, "cron");
          for (const m of moves) {
            await sendEmails(m.emails, v.users, link, m.run.id);
            await runEffects(m.effects, m.run, config, modules, db, tenant, v.users, "cron");
          }
          started += moves.length;
          await writeDocs(db, WF_DEFINITIONS, [{ ...def, lastAuto: due.lastAuto } as WorkflowDef], tenant, "cron");
        }
        // waits, escalations, reminders
        const changed: WorkflowRun[] = [];
        for (const row of open.filter((r) => tenantOf(r) === tenant)) {
          let run = (await loadRun(db, tenant, (row.data as WorkflowRun).id)) ?? (row.data as WorkflowRun);
          const t = tick(run, ctx);
          if (t) {
            run = t.run;
            moved++;
            await sendEmails(t.emails, v.users, link, run.id);
            await saveRuns(db, [run], tenant, "cron");
            run = await runEffects(t.effects, run, config, modules, db, tenant, v.users, "cron");
          }
          const c = run.current;
          if (c?.due && !c.reminded && c.due < ctx.now && c.assignees.length) {
            run = { ...run, current: { ...c, reminded: true } };
            reminded++;
            const step = findStep(run.steps, c.stepId);
            const pending = c.assignees.filter((a) => !(c.done ?? []).includes(a));
            await sendEmails([{ to: pending, subject: `Promemoria: ${run.name}`, text: `L'attività "${step?.title ?? ""}" del workflow "${run.name}" è scaduta.` }], v.users, link, run.id);
            changed.push(run);
          }
        }
        await saveRuns(db, changed, tenant, "cron");
      } catch (e) {
        console.error("workflow cron", tenant, e);
      }
    }
    return NextResponse.json({ ok: true, started, moved, reminded });
  }
  return { GET };
}
