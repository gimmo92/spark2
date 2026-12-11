// Demo of the locked modules: example data of every module, on the people of people.ts.
import {
  WF_DEFINITIONS,
  WF_RUNS,
  WF_TEMPLATES,
  completeStep,
  demoRun,
  exampleWorkflows,
  findStep,
  formFields,
  startRun,
  type Doc,
  type EngineCtx,
  type FieldValue,
  type User,
  type WfField,
  type WorkflowDef,
  type WorkflowRun,
} from "@spark/core";
import { mboModule } from "@spark/mbo";
import { demoCompensation } from "@spark/transparency";
import { demoAppraisal } from "@spark/appraisal";
import { DEFAULT_SKILL_SETTINGS, expectedLevel, planId, sampleSkills, type SkillAssessment, type SuccessionPlan } from "@spark/skills";
import { sampleTraining } from "@spark/training";
import { sampleOkrs } from "@spark/okr";
import { BUSINESS_UNITS, COMPANY, DEMO_ROLES, ME, SECTOR, SERVICE, TEAMS, buildPeople } from "./people";
import { SEED_OBJECTIVES, SEED_PRESETS, SEED_WORKFLOWS, buildSeedSchede } from "./mbo";
import { SEED_LETTERS } from "./letters";

export const PROFILE = { activity: "Produzione di valvole e componenti meccanici", size: "media" as const, region: "Lombardia", city: "Monza", ccnl: ["Metalmeccanico"] };

/** Stable 0..1 from a string. */
function rnd(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

/** A plausible answer to a form field. */
function answer(f: WfField, key: string): FieldValue {
  const l = f.label.toLowerCase();
  if (f.type === "importo") return l.includes("ral") ? 36_000 : 1_450;
  if (f.type === "percentuale") return rnd(key) < 0.5 ? 4 : 6;
  if (f.type === "numero") return l.includes("mesi") ? 12 : 1;
  if (f.type === "data") return daysAgo(-45).slice(0, 10);
  if (f.type === "si_no") return rnd(key) < 0.5;
  if (f.type === "scelta") return f.options?.[Math.floor(rnd(key) * f.options.length)] ?? "";
  if (f.type === "persona") return ME;
  if (f.type === "tabella")
    return [
      Object.fromEntries(
        (f.columns ?? []).map((c) => [c.id, c.type === "testo" ? "Migliorare i tempi di consegna" : c.type === "data" ? daysAgo(-60).slice(0, 10) : c.type === "scelta" ? (c.options?.[0] ?? "") : 100]),
      ),
    ];
  if (f.type === "testo_lungo") return "Come concordato nell'ultimo colloquio: buoni risultati e nuove responsabilità.";
  if (l.includes("corso")) return "Excel avanzato";
  if (l.includes("ente")) return "Academy esterna";
  if (l.includes("ruolo")) return "Capo reparto";
  if (l.includes("livello")) return "B3";
  return "Da definire";
}

/** Example runs: each one started some days ago and moved on by a few steps. */
function exampleRuns(defs: WorkflowDef[], users: User[]): WorkflowRun[] {
  const of = (role: string, i = 0) => users.filter((u) => u.role === role)[i]?.id;
  const PLAN: [template: string, subject: string | undefined, days: number, steps: number][] = [
    ["salary-review", of("Progettista meccanico"), 24, 9],
    ["salary-review", of("Operaio specializzato", 2), 12, 1],
    ["salary-review", of("Tecnico commerciale", 1), 6, 0],
    ["role-change", of("Operaio specializzato", 4), 30, 9],
    ["role-change", of("Addetto controllo qualità", 1), 10, 1],
    ["training-request", of("HR specialist", 1), 5, 1],
    ["training-request", of("Controller"), 40, 9],
    ["onboarding", of("Customer service specialist", 5), 8, 1],
    ["fixed-term-extension", of("Operaio di produzione", 7), 18, 2],
    ["offboarding", of("Magazziniere", 3), 9, 1],
    ["pay-transparency-request", of("Impiegato amministrativo", 2), 7, 1],
  ];
  const runs: WorkflowRun[] = [];
  PLAN.forEach(([template, subject, days, steps], i) => {
    const def = defs.find((d) => d.template === template && d.status === "pubblicato");
    if (!def || !subject) return;
    const ctx = (ago: number): EngineCtx => ({ users, hr: [ME], now: daysAgo(Math.max(0, ago)), orgName: COMPANY });
    // a workflow about a person is started by HR, the others by the person
    let run = startRun(def, def.aboutPerson ? ME : subject, def.aboutPerson ? subject : undefined, ctx(days), `run-demo-${i}`).run;
    for (let k = 1; k <= steps && run.status === "in_corso" && run.current?.assignees.length; k++) {
      const step = findStep(run.steps, run.current.stepId);
      if (!step) break;
      const values = Object.fromEntries(
        formFields(run, step)
          .filter((f) => f.type !== "calcolato" && f.type !== "allegato")
          .map((f) => [f.id, answer(f, `${i}:${f.label}`)]),
      );
      try {
        run = completeStep(run, run.current.assignees[0]!, { values, decision: "approvato" }, ctx(days - k * 3)).run;
      } catch {
        break;
      }
    }
    runs.push(demoRun(run));
  });
  return runs;
}

/** Every collection of the demo company. Built when the demo is opened, never on the server. */
export function buildData(): Partial<Record<string, Doc[]>> & { users: User[] } {
  const { users, payroll } = buildPeople();
  const now = new Date().toISOString();

  // skills, their assessed levels, succession plans
  const skills = sampleSkills(DEFAULT_SKILL_SETTINGS, [...new Set(users.map((u) => u.role))]);
  const assessments: SkillAssessment[] = users
    .filter((u) => u.level !== "UTENTE" || rnd(`as${u.id}`) < 0.3)
    .map((u) => ({
      id: u.id,
      levels: Object.fromEntries(skills.map((s) => [s.id, Math.min(5, Math.max(1, (expectedLevel(s, u)?.level ?? 2) + Math.round(rnd(`${u.id}${s.name}`) * 2.4 - 1.2)))])),
      updatedAt: now,
    }));
  const named = (role: string) => users.find((u) => u.role === role)!.id;
  const plans: SuccessionPlan[] = (
    [
      ["Direttore generale", true, [["Responsabile produzione", "1-2"], ["Responsabile commerciale", "3+"]]],
      ["Responsabile produzione", true, [["Capo reparto", "ora"], ["Manutentore meccanico", "3+"]]],
      ["Responsabile risorse umane", false, [["HR specialist", "1-2"]]],
      ["Responsabile ricerca e sviluppo", true, [["Progettista meccanico", "1-2"]]],
      ["Responsabile amministrativo", false, [["Controller", "ora"]]],
    ] as [string, boolean, [string, "ora" | "1-2" | "3+"][]][]
  ).map(([role, critical, list]) => ({ id: planId(role), role, critical, successors: list.map(([from, readiness]) => ({ userId: named(from), readiness })), updatedAt: now }));

  const training = sampleTraining(users);

  // some forms still to fill for the visitor
  const appraisal = demoAppraisal(users);
  const todo = new Set(
    appraisal.forms
      .filter((f) => f.reviewerId === ME)
      .slice(0, 4)
      .map((f) => f.id),
  );
  const forms = appraisal.forms.map((f) => (todo.has(f.id) ? { ...f, status: "da_iniziare" as const, scores: {}, comments: {}, answers: {}, completedAt: undefined } : f));

  // workflows: one of each kind, one waiting for approval
  const templates = [...WF_TEMPLATES, ...(mboModule.workflow?.templates ?? []).map((t) => ({ ...t, module: mboModule.id }))];
  const defs = exampleWorkflows(templates, SEED_LETTERS, [], daysAgo(60)).defs.map((d) =>
    d.template === "market-adjustment" ? { ...d, status: "bozza" as const, review: { at: daysAgo(1), by: ME } } : d,
  );

  return {
    users,
    letters: SEED_LETTERS,
    settings: [
      { id: "org", companies: [COMPANY, SERVICE], teams: TEAMS, businessUnits: BUSINESS_UNITS, sector: SECTOR, profile: { ...PROFILE, employees: users.length, completedAt: now } } as Doc,
      { id: "mbo", globalThresholdId: "ob-ebitda" } as Doc,
    ],
    schede: buildSeedSchede(users),
    objectives: SEED_OBJECTIVES,
    presets: SEED_PRESETS,
    workflows: SEED_WORKFLOWS,
    skills,
    skillAssessments: assessments,
    successionPlans: plans,
    trainingCourses: training.courses,
    trainingSessions: training.sessions,
    trainingCertificates: training.certificates,
    trainingPlans: [training.plan],
    okrs: sampleOkrs(users),
    appraisals: [appraisal.appraisal],
    appraisalForms: forms,
    appraisalCalibrations: appraisal.calibrations,
    [WF_DEFINITIONS]: defs,
    [WF_RUNS]: exampleRuns(defs, users),
    ...demoCompensation({ users, payroll, roles: DEMO_ROLES, sector: SECTOR, profile: PROFILE }),
  };
}
