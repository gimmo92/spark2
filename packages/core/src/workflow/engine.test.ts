import { describe, expect, it } from "vitest";
import {
  completeStep,
  computeFields,
  dueStarts,
  evalFormula,
  filterPeople,
  reassignTask,
  runStats,
  seesPrivate,
  splitPrivate,
  startRun,
  testCondition,
  tick,
  validate,
  type EngineCtx,
  type WfField,
  type WfStep,
  type WorkflowDef,
} from "./model";

const users = [
  { id: "hr", firstName: "Giulia", lastName: "Neri", status: "attivo" as const, company: "Valmec S.p.A.", team: "HR", role: "HR Manager", createdAt: "2026-01-01" },
  { id: "boss", firstName: "Marco", lastName: "Bianchi", status: "attivo" as const, company: "Valmec S.p.A.", team: "Direzione", role: "Direttore", createdAt: "2026-01-01" },
  { id: "mgr", firstName: "Sara", lastName: "Rossi", managerId: "boss", status: "attivo" as const, company: "Valmec S.p.A.", team: "Vendite", role: "Responsabile vendite", createdAt: "2026-01-01", extra: { ral: 52000 } },
  { id: "emp", firstName: "Luca", lastName: "Verdi", managerId: "mgr", status: "attivo" as const, company: "Valmec Service S.r.l.", team: "Vendite", role: "Commerciale", createdAt: "2027-01-09", extra: { ral: 34000 } },
  { id: "emp2", firstName: "Anna", lastName: "Galli", managerId: "mgr", status: "attivo" as const, company: "Valmec S.p.A.", team: "Vendite", role: "Commerciale", createdAt: "2026-05-01" },
];
const ctx = (now = "2027-01-10T09:00:00.000Z"): EngineCtx => ({ users, hr: ["hr"], now, orgName: "Valmec" });
const def = (steps: WfStep[], extra: Partial<WorkflowDef> = {}): WorkflowDef => ({ id: "wf1", name: "Test", status: "pubblicato", aboutPerson: true, starters: ["hr"], steps, createdAt: "2027-01-01", ...extra });
const field = (id: string, label: string, type: WfField["type"], more: Partial<WfField> = {}): WfField => ({ id, label, type, ...more });

describe("workflow engine: data, approvals, starts", () => {
  it("prefills person data and computes formulas", () => {
    const d = def([
      { id: "m", kind: "modulo", title: "Proposta", role: "responsabile", fields: [field("ral", "RAL", "importo", { prefill: "extra:ral" }), field("pct", "Aumento %", "percentuale"), field("new", "Nuova RAL", "calcolato", { formula: "{RAL} * (1 + {Aumento %} / 100)" }), field("team", "Team", "testo", { prefill: "team" })] },
    ]);
    const { run } = startRun(d, "hr", "emp", ctx());
    expect(run.values).toEqual({ ral: 34000, team: "Vendite" });
    const next = completeStep(run, "mgr", { values: { pct: 3 } }, ctx()).run;
    expect(next.values.new).toBe(35020);
    expect(evalFormula("2 * (3 + 4) / 7 - -1", () => 0)).toBe(3);
    expect(evalFormula("{a} +", () => 1)).toBeUndefined();
    expect(computeFields(d.steps, { ral: 1000 })).toEqual({ ral: 1000 });
  });

  it("conditions combine field and person tests with E / O", () => {
    const s = { id: "c", kind: "condizione" as const, title: "C", field: "pct", op: "gt" as const, value: "5", rules: [{ field: "p:societa", op: "eq" as const, value: "Valmec S.p.A." }], yes: [], no: [] };
    const run = { subjectId: "emp", startedBy: "hr" };
    expect(testCondition(s, { pct: 6 }, run, ctx())).toBe(false);
    expect(testCondition({ ...s, match: "una" }, { pct: 6 }, run, ctx())).toBe(true);
    expect(testCondition(s, { pct: 6 }, { subjectId: "emp2", startedBy: "hr" }, ctx())).toBe(true);
  });

  it("everyone must approve, one rejection ends it, and the reject can go back to any task", () => {
    const steps: WfStep[] = [
      { id: "m", kind: "modulo", title: "Richiesta", role: "persona", fields: [field("x", "Nota", "testo")] },
      { id: "a", kind: "approvazione", title: "Approvazione", role: "responsabile", also: ["hr"], consensus: "tutti", onReject: "passo", backTo: "m" },
    ];
    let run = startRun(def(steps), "hr", "emp", ctx()).run;
    run = completeStep(run, "emp", { values: { x: "ciao" } }, ctx()).run;
    expect(run.current?.assignees).toEqual(["mgr", "hr"]);
    run = completeStep(run, "mgr", { decision: "approvato" }, ctx()).run;
    expect(run.current).toMatchObject({ stepId: "a", done: ["mgr"] });
    expect(() => completeStep(run, "mgr", { decision: "approvato" }, ctx())).toThrow("forbidden");
    const rejected = completeStep(run, "hr", { decision: "respinto", note: "Rivedi" }, ctx()).run;
    expect(rejected.current?.stepId).toBe("m");
    const done = completeStep(run, "hr", { decision: "approvato" }, ctx()).run;
    expect(done.status).toBe("completato");
  });

  it("escalates late tasks to the manager, or approves them automatically", () => {
    const steps: WfStep[] = [{ id: "a", kind: "approvazione", title: "Ok", role: "responsabile", onReject: "fine", escalateDays: 3, escalateTo: "responsabile" }];
    const run = startRun(def(steps), "hr", "emp", ctx()).run;
    expect(tick(run, ctx("2027-01-12T09:00:00.000Z"))).toBeNull();
    const up = tick(run, ctx("2027-01-14T09:00:00.000Z"))!;
    expect(up.run.current?.assignees).toEqual(["mgr", "boss"]);
    expect(tick(up.run, ctx("2027-01-20T09:00:00.000Z"))).toBeNull();
    const auto = tick(startRun(def([{ ...steps[0], escalateTo: "approva" } as WfStep]), "hr", "emp", ctx()).run, ctx("2027-01-14T09:00:00.000Z"))!;
    expect(auto.run.status).toBe("completato");
  });

  it("delegates or reassigns the current task", () => {
    const run = startRun(def([{ id: "a", kind: "approvazione", title: "Ok", role: "responsabile", onReject: "fine" }]), "hr", "emp", ctx()).run;
    expect(reassignTask(run, "mgr", "boss", ctx(), false).run.current?.assignees).toEqual(["boss"]);
    expect(() => reassignTask(run, "emp", "boss", ctx(), false)).toThrow("forbidden");
    expect(reassignTask(run, "hr", "emp2", ctx(), true).run.current?.assignees).toEqual(["emp2"]);
  });

  it("builds a row per direct report and runs webhook / module action effects", () => {
    const steps: WfStep[] = [
      { id: "m", kind: "modulo", title: "Obiettivi", role: "persona", fields: [field("t", "Obiettivi", "tabella", { columns: [{ id: "c1", label: "Obiettivo", type: "testo" }], rowsFrom: "riporti" })] },
      { id: "w", kind: "webhook", title: "Gestionale", url: "https://example.com/hook" },
      { id: "z", kind: "azione", title: "Schede", module: "mbo", action: "schede" },
    ];
    const { run } = startRun(def(steps), "hr", "mgr", ctx());
    expect(run.values.t).toEqual([{ _person: "emp" }, { _person: "emp2" }]);
    const out = completeStep(run, "mgr", { values: { t: [{ _person: "emp", c1: "Vendite +10%" }, { _person: "emp2", c1: "Nuovi clienti" }] } }, ctx());
    expect(out.effects.map((e) => e.kind)).toEqual(["webhook", "azione"]);
    expect(out.run.status).toBe("completato");
  });

  it("keeps reserved values apart and hides them from the person concerned", () => {
    const steps: WfStep[] = [{ id: "m", kind: "modulo", title: "Proposta", role: "responsabile", fields: [field("pct", "Aumento %", "percentuale", { private: true }), field("n", "Nota", "testo")] }];
    let run = startRun(def(steps), "hr", "emp", ctx()).run;
    run = completeStep(run, "mgr", { values: { pct: 4, n: "ok" } }, ctx()).run;
    const { run: open, reserved } = splitPrivate(run);
    expect(open.values).toEqual({ n: "ok" });
    expect(reserved).toEqual({ pct: 4 });
    expect(seesPrivate(run, "emp", false)).toBe(false);
    expect(seesPrivate(run, "mgr", false)).toBe(true);
    expect(seesPrivate(run, "emp", true)).toBe(true);
  });

  it("finds automatic starts once and filters people", () => {
    expect(filterPeople(users, { managersOnly: true }).map((u) => u.id)).toEqual(["boss", "mgr"]);
    expect(filterPeople(users, { companies: ["Valmec Service S.r.l."] }).map((u) => u.id)).toEqual(["emp"]);
    const d = def([], { publishedAt: "2027-01-05T10:00:00.000Z", triggers: [{ id: "t1", kind: "nuovo_utente" }, { id: "t2", kind: "annuale", month: 1, day: 10, filter: { teams: ["Direzione"] } }] });
    const first = dueStarts(d, users, "2027-01-10T06:30:00.000Z");
    expect(first).toMatchObject({ people: ["boss"], fresh: ["emp"] });
    expect(dueStarts({ ...d, lastAuto: first.lastAuto }, users, "2027-01-11T06:30:00.000Z").people).toEqual([]);
  });

  it("validates the new blocks and reports per-step times", () => {
    const issues = validate(def([{ id: "m", kind: "modulo", title: "M", role: "hr", fields: [field("c", "C", "calcolato", { formula: "{Ignoto} * 2" })] }, { id: "w", kind: "webhook", title: "W", url: "http://x" }]));
    expect(issues.map((i) => i.message)).toEqual(["{0}: la formula non è valida", "{0}: indica un indirizzo https"]);
    let run = startRun(def([{ id: "a", kind: "approvazione", title: "Ok", role: "responsabile", onReject: "fine", dueDays: 1 }]), "hr", "emp", ctx()).run;
    run = completeStep(run, "mgr", { decision: "approvato" }, ctx("2027-01-12T09:00:00.000Z")).run;
    const [s] = runStats([run], "2027-01-20T09:00:00.000Z");
    expect(s).toMatchObject({ total: 1, completed: 1, avgDays: 2, steps: [{ stepId: "a", done: 1, avgDays: 2 }] });
  });
});
