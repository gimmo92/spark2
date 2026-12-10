import { describe, expect, it } from "vitest";
import { startRun, completeStep, validate, type Doc, type EngineCtx, type User, type WorkflowDef } from "@spark/core";
import { mboWorkflow } from "./workflowPlugin";
import type { Scheda } from "./mbo";

const u = (id: string, first: string, managerId?: string): User => ({ id, firstName: first, lastName: "Test", email: `${id}@tryspark.co`, level: "UTENTE", managerId, team: "Vendite", company: "Valmec S.p.A.", role: "Commerciale", status: "attivo", createdAt: "2026-01-01" });
const users = [u("hr", "Giulia"), u("boss", "Marco"), u("mgr", "Sara", "boss"), u("a", "Luca", "mgr"), u("b", "Anna", "mgr")];
const ctx: EngineCtx = { users, hr: ["hr"], now: "2027-01-10T09:00:00.000Z" };

describe("MBO on the workflow engine", () => {
  it("the cascade template is valid and its table rows become draft schede", async () => {
    const t = mboWorkflow.templates![0].build();
    expect(validate(t)).toEqual([]);
    const def: WorkflowDef = { ...t, id: "wf", status: "pubblicato", createdAt: "2027-01-01" };
    let run = startRun(def, "hr", "mgr", ctx).run;
    const form = run.steps[0] as Extract<(typeof run.steps)[number], { kind: "modulo" }>;
    const table = form.fields[0];
    const [name, weight, target] = table.columns!.map((c) => c.id);
    expect(run.values[table.id]).toEqual([{ _person: "a" }, { _person: "b" }]);
    run = completeStep(run, "mgr", { values: { [table.id]: [{ _person: "a", [name]: "Fatturato", [weight]: 60, [target]: "1.200.000" }, { _person: "b", [name]: "Nuovi clienti", [weight]: "40", [target]: "almeno 5 grandi clienti" }] } }, ctx).run;
    const out = completeStep(run, "boss", { decision: "approvato" }, ctx);
    const effect = out.effects.find((e) => e.kind === "azione");
    expect(effect && effect.kind === "azione" && effect.params.ciclo).toBe(String(new Date().getFullYear()));

    const saved: Doc[] = [];
    const action = mboWorkflow.actions![0];
    const note = await action.run({
      runId: run.id,
      workflowName: run.name,
      subjectId: "mgr",
      startedBy: "hr",
      values: out.run.values,
      fields: [table],
      params: { ciclo: "2027" },
      users,
      now: ctx.now,
      read: async <T extends Doc>() => [{ id: "old", assigneeIds: ["b"], cycle: "2027", status: "bozza", items: [], name: "x", updatedAt: "" }] as unknown as T[],
      write: async (_c, docs) => void saved.push(...docs),
    });
    const [scheda] = saved as unknown as Scheda[];
    expect(saved).toHaveLength(1);
    expect(scheda).toMatchObject({ assigneeIds: ["a"], cycle: "2027", status: "bozza" });
    expect(scheda.items[0]).toMatchObject({ weight: 60, custom: { name: "Fatturato", type: "quantitativo", levels: [{ target: 1200000, payout: 100 }] } });
    expect(note).toBe("Creata 1 scheda in bozza (ciclo 2027); già presenti: Anna Test.");
  });
});
