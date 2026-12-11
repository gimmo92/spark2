import type { SparkModule } from "../config";
import { ADMIN_LEVEL } from "../access/permissions";
import type { User } from "../people/data";
import {
  WF_DEFINITIONS,
  WF_RUNS,
  cancelRun,
  completeStep,
  isFile,
  reassignTask,
  splitPrivate,
  startRun,
  wfId,
  type EngineCtx,
  type FieldValue,
  type Move,
  type StepInput,
  type WorkflowDef,
  type WorkflowRun,
} from "../workflow/model";
import type { DemoAnswer, DemoRequest } from "./demo";

/** Reserved values of the demo's runs, as `_wfPrivate` on the server. */
const reserved = new Map<string, Record<string, FieldValue>>();
const files = new Map<string, { name: string; data: string }>();

/** A seeded run as the browser gets it (reserved values kept apart). */
export function demoRun(run: WorkflowRun): WorkflowRun {
  const s = splitPrivate(run);
  reserved.set(run.id, s.reserved);
  return s.run;
}

/** /api/workflow in the demo: the same engine, in the browser; no email and no outside call. */
export async function demoWorkflow(r: DemoRequest, modules: SparkModule[], orgName: string): Promise<DemoAnswer> {
  if (r.method === "GET") {
    const file = files.get(r.params.get("file") ?? "");
    if (r.params.has("file")) return file ? { body: file } : { status: 404, body: { error: "not_found" } };
    return { body: { values: reserved.get(r.params.get("private") ?? "") ?? {} } };
  }
  const users = (r.data.users ?? []) as User[];
  const me = r.viewer.userId ?? "";
  const ctx: EngineCtx = { users, hr: users.filter((u) => u.level === ADMIN_LEVEL && u.status === "attivo").map((u) => u.id), now: new Date().toISOString(), orgName };
  const body = r.body as {
    start?: { workflowId: string; subjectIds?: string[] };
    complete?: { runId: string } & StepInput;
    reassign?: { runId: string; to: string; note?: string };
    cancel?: { runId: string; note?: string };
  };
  const finish = async (m: Move): Promise<WorkflowRun> => {
    let run = m.run;
    for (const e of m.effects) {
      const action = e.kind === "azione" ? modules.find((x) => x.id === e.module)?.workflow?.actions?.find((a) => a.id === e.action) : undefined;
      if (e.kind !== "azione" || !action) continue;
      const note = await action.run({
        runId: e.runId,
        workflowName: run.name,
        subjectId: e.subjectId,
        startedBy: e.startedBy,
        values: e.values,
        fields: e.fields,
        params: e.params,
        users,
        now: ctx.now,
        read: async (c) => (r.data[c] ?? []) as never,
        write: async (c, docs) => r.write(c, docs),
      });
      if (note) run = { ...run, history: [...run.history, { stepId: "azione", kind: "azione", title: action.label, at: ctx.now, note }] };
    }
    return demoRun(run);
  };
  try {
    if (body.start) {
      const def = (r.data[WF_DEFINITIONS] as WorkflowDef[] | undefined)?.find((d) => d.id === body.start!.workflowId);
      if (!def) return { status: 404, body: { error: "not_found" } };
      const subjects = def.aboutPerson ? (body.start.subjectIds ?? []) : [undefined];
      if (!subjects.length) return { status: 400, body: { error: "input" } };
      return { body: { runs: await Promise.all(subjects.map((s) => finish(startRun(def, me, s, ctx)))) } };
    }
    const runId = body.complete?.runId ?? body.reassign?.runId ?? body.cancel?.runId;
    const stored = (r.data[WF_RUNS] as WorkflowRun[] | undefined)?.find((x) => x.id === runId);
    if (!stored) return { status: 404, body: { error: "not_found" } };
    const run = { ...stored, values: { ...stored.values, ...reserved.get(stored.id) } };
    if (body.cancel) return { body: { runs: [demoRun(cancelRun(run, me, body.cancel.note, ctx.now))] } };
    if (body.reassign) return { body: { runs: [await finish(reassignTask(run, me, body.reassign.to, ctx, true, body.reassign.note))] } };
    const { values = {}, decision, note } = body.complete!;
    const kept: Record<string, FieldValue> = {};
    for (const [id, v] of Object.entries(values)) {
      if (isFile(v) && v.data) {
        const fileId = wfId("file");
        files.set(`${run.id}:${fileId}`, { name: v.name, data: v.data });
        kept[id] = { fileId, name: v.name, size: v.size };
      } else kept[id] = v;
    }
    return { body: { runs: [await finish(completeStep(run, me, { values: kept, decision, note }, ctx))] } };
  } catch (e) {
    return { status: 409, body: { error: (e as Error).message } };
  }
}
