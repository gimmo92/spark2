import { describe, expect, it } from "vitest";
import { WF_TEMPLATES } from "./templates";
import { canStart, completeStep, fillText, reportsOf, startRun, stepAfter, tick, validate, type EngineCtx, type WfStep, type WorkflowDef } from "./model";

const users = [
  { id: "hr", firstName: "Giulia", lastName: "Neri", status: "attivo" as const },
  { id: "boss", firstName: "Marco", lastName: "Bianchi", status: "attivo" as const },
  { id: "mgr", firstName: "Sara", lastName: "Rossi", managerId: "boss", status: "attivo" as const },
  { id: "emp", firstName: "Luca", lastName: "Verdi", managerId: "mgr", status: "attivo" as const },
];
const ctx = (now = "2027-01-10T09:00:00.000Z"): EngineCtx => ({ users, hr: ["hr"], now, orgName: "Valmec" });

const def = (steps: WfStep[], aboutPerson = true): WorkflowDef => ({ id: "wf1", name: "Salary review", status: "pubblicato", aboutPerson, starters: ["hr", "responsabile"], steps, createdAt: "2027-01-01" });

const salaryReview = () => {
  const t = WF_TEMPLATES.find((x) => x.id === "salary-review")!.build();
  return { ...def(t.steps), ...t };
};

describe("workflow engine", () => {
  it("templates are valid apart from the letter template to pick", () => {
    for (const t of WF_TEMPLATES) {
      const issues = validate(t.build()).filter((i) => !i.message.includes("modello di lettera"));
      expect(issues, t.id).toEqual([]);
    }
  });

  it("starts at the manager's form and skips the approval under the threshold", () => {
    const d = salaryReview();
    const { run, emails } = startRun(d, "hr", "emp", ctx());
    expect(run.current?.assignees).toEqual(["mgr"]);
    expect(run.current?.due).toBe("2027-01-24T09:00:00.000Z");
    expect(emails[0].to).toEqual(["mgr"]);
    const pct = (d.steps[0] as Extract<WfStep, { kind: "modulo" }>).fields[0].id;
    const next = completeStep(run, "mgr", { values: { [pct]: 3, [(d.steps[0] as Extract<WfStep, { kind: "modulo" }>).fields[1].id]: "2027-04-01", [(d.steps[0] as Extract<WfStep, { kind: "modulo" }>).fields[2].id]: "Ottimo anno" } }, ctx());
    // condition "no" → straight to the payroll update by HR
    expect(next.run.history.at(-1)?.branch).toBe("no");
    expect(next.run.steps.find((s) => s.id === next.run.current?.stepId)?.kind).toBe("gestionale");
    expect(next.run.current?.assignees).toEqual(["hr"]);
  });

  it("asks HR above the threshold and goes back to the form when rejected", () => {
    const d = salaryReview();
    const form = d.steps[0] as Extract<WfStep, { kind: "modulo" }>;
    const values = { [form.fields[0].id]: 8, [form.fields[1].id]: "2027-04-01", [form.fields[2].id]: "Promozione" };
    let { run } = startRun(d, "hr", "emp", ctx());
    run = completeStep(run, "mgr", { values }, ctx()).run;
    expect(run.current?.assignees).toEqual(["hr"]);
    expect(() => completeStep(run, "mgr", { decision: "approvato" }, ctx())).toThrow("forbidden");
    run = completeStep(run, "hr", { decision: "respinto", note: "Troppo alto" }, ctx()).run;
    expect(run.status).toBe("in_corso");
    expect(run.current?.stepId).toBe(form.id);
    expect(run.values[form.fields[0].id]).toBe(8);
  });

  it("refuses a form without required fields", () => {
    const d = salaryReview();
    const { run } = startRun(d, "hr", "emp", ctx());
    expect(() => completeStep(run, "mgr", { values: {} }, ctx())).toThrow("input");
  });

  it("ends as rejected when the approval closes the workflow", () => {
    const d = def([{ id: "a", kind: "approvazione", title: "Ok?", role: "responsabile", onReject: "fine" }, { id: "n", kind: "notifica", title: "Fatto", to: ["persona"], subject: "x", text: "y" }]);
    const { run } = startRun(d, "mgr", "emp", ctx());
    const out = completeStep(run, "mgr", { decision: "respinto", note: "No" }, ctx());
    expect(out.run.status).toBe("respinto");
    expect(out.emails[0].to).toContain("emp");
  });

  it("waits until a date, then moves on with the daily tick", () => {
    const d = def([
      { id: "f", kind: "modulo", title: "Data", role: "hr", fields: [{ id: "day", label: "Primo giorno", type: "data", required: true }] },
      { id: "w", kind: "scadenza", title: "Attesa", mode: "data", field: "day" },
      { id: "n", kind: "notifica", title: "Benvenuto", to: ["persona"], subject: "Benvenuto in {azienda}", text: "Ciao {persona}, dal {primo giorno}" },
    ]);
    let { run } = startRun(d, "hr", "emp", ctx());
    run = completeStep(run, "hr", { values: { day: "2027-02-01" } }, ctx()).run;
    expect(run.current?.until).toBe("2027-02-01T00:00:00.000Z");
    expect(tick(run, ctx("2027-01-20T06:30:00.000Z"))).toBeNull();
    const moved = tick(run, ctx("2027-02-01T06:30:00.000Z"))!;
    expect(moved.run.status).toBe("completato");
    expect(moved.emails[0]).toMatchObject({ to: ["emp"], subject: "Benvenuto in Valmec", text: "Ciao Luca Verdi, dal 01/02/2027" });
  });

  it("falls back to HR when a role has nobody", () => {
    const d = def([{ id: "a", kind: "approvazione", title: "Ok?", role: "responsabile2", onReject: "fine" }]);
    const { run } = startRun(d, "hr", "mgr", ctx());
    expect(run.current?.assignees).toEqual(["hr"]);
  });

  it("finds the step after a branch", () => {
    const steps: WfStep[] = [
      { id: "c", kind: "condizione", title: "?", field: "x", op: "si", value: "", yes: [{ id: "y1", kind: "gestionale", title: "a", role: "hr" }], no: [] },
      { id: "end", kind: "gestionale", title: "b", role: "hr" },
    ];
    expect(stepAfter(steps, "y1")?.id).toBe("end");
    expect(stepAfter(steps, "end")).toBeUndefined();
  });

  it("checks who may start", () => {
    const d = salaryReview();
    const reports = reportsOf("boss", users);
    expect([...reports].sort()).toEqual(["emp", "mgr"]);
    expect(canStart(d, "boss", "emp", false, reports)).toBe(true);
    expect(canStart(d, "emp", "emp", false, new Set())).toBe(false);
    expect(canStart(d, "hr", "boss", true, new Set())).toBe(true);
    expect(canStart({ ...d, status: "bozza" }, "hr", "boss", true, new Set())).toBe(false);
  });

  it("fills field variables in texts", () => {
    const d = salaryReview();
    const { run } = startRun(d, "hr", "emp", ctx());
    const pct = (d.steps[0] as Extract<WfStep, { kind: "modulo" }>).fields[0].id;
    expect(fillText("{persona}: {Aumento %} · {ignoto}", { ...run, values: { [pct]: 4.5 } }, ctx())).toBe("Luca Verdi: 4,5% · {ignoto}");
  });
});
