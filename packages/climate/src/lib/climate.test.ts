import { describe, expect, it } from "vitest";
import { handleClimate, memoryStore, type ClimateCaller, type ClimateState } from "./api";
import { audienceOf, cleanValues, computeResults, enpsOf, hiddenGroups, hiddenTeams, inDays, scoreOf, statusOf, type Answer, type Person, type Survey } from "./climate";
import { sampleClimate } from "./library";

const person = (i: number, team = "A", company = "X"): Person => ({ id: `u${i}`, firstName: "N", lastName: String(i), email: `n${i}@example.com`, team, company, status: "attivo" });
const survey = (p: Partial<Survey> = {}): Survey => ({
  id: "s",
  title: "Clima",
  status: "bozza",
  audience: { kind: "tutti", values: [] },
  questions: [
    { id: "a", kind: "scala", text: "a", dimension: "D" },
    { id: "e", kind: "enps", text: "e" },
    { id: "t", kind: "testo", text: "t" },
  ],
  endDate: inDays(5),
  createdAt: inDays(-1),
  ...p,
});
const answer = (i: number, team: string, company: string, v = 4): Answer => ({ id: `s|${i}`, surveyId: "s", team, company, values: { a: v, e: 9 } });
const many = (n: number, team: string, company = "X", v = 4) => Array.from({ length: n }, (_, i) => answer(i, team, company, v));

describe("climate results", () => {
  it("computes scores", () => {
    expect(scoreOf([5, 4, 3, 2])).toEqual({ mean: 3.5, favorable: 50 });
    expect(scoreOf([])).toBeNull();
    expect(enpsOf([10, 9, 8, 6])).toBe(25);
  });
  it("shows nothing under 5 answers", () => {
    const r = computeResults(survey(), many(4, "A"), 10);
    expect(r).toMatchObject({ hidden: true, answers: 4, overall: null, questions: [], teams: [] });
  });
  it("hides small groups, and the ones that would give them away", () => {
    expect([...hiddenGroups(new Map([["A", 9], ["B", 6]]))]).toEqual([]);
    expect([...hiddenGroups(new Map([["A", 9], ["B", 6], ["C", 2]]))].sort()).toEqual(["B", "C"]);
    expect([...hiddenGroups(new Map([["A", 9], ["B", 3], ["C", 2]]))].sort()).toEqual(["B", "C"]);
  });
  it("looks inside each company too", () => {
    // hidden teams add up to 5, but in each company the missing one could be worked out
    const list = [...many(6, "A", "X"), ...many(3, "B", "X"), ...many(7, "C", "Y"), ...many(2, "D", "Y")];
    expect([...hiddenTeams(list)].sort()).toEqual(["A", "B", "C", "D"]);
  });
  it("groups by role, hiding small roles", () => {
    const withRole = (list: Answer[], role: string) => list.map((a) => ({ ...a, id: `${a.id}${role}`, role }));
    const list = [...withRole(many(6, "A"), "Buyer"), ...withRole(many(7, "A"), "Analista"), ...withRole(many(2, "A"), "Direttore")];
    const r = computeResults(survey(), list, 20);
    // Direttore (2) is too small, and Buyer (6, the smallest left) goes too or it would give it away
    expect(r.roles.map((g) => g.name)).toEqual(["Analista"]);
    expect(r.hiddenRoles).toBe(2);
  });
  it("keeps few free texts to itself", () => {
    const list = many(8, "A").map((a, i) => (i < 3 ? { ...a, values: { ...a.values, t: "ciao" } } : a));
    expect(computeResults(survey(), list, 10).questions.find((q) => q.id === "t")!.texts).toBeUndefined();
  });
  it("compares with the survey before", () => {
    const r = computeResults(survey(), many(6, "A", "X", 4), 10, { survey: survey({ id: "p", title: "Prima" }), answers: many(6, "A", "X", 2) });
    expect(r.dimensions[0]).toMatchObject({ name: "D", score: { mean: 4 }, before: { mean: 2 } });
    expect(r.previous).toBe("Prima");
  });
});

describe("climate survey", () => {
  it("closes after its end date, and knows who is invited", () => {
    expect(statusOf({ status: "aperta", endDate: inDays(-1) })).toBe("chiusa");
    expect(statusOf({ status: "aperta", endDate: inDays(0) })).toBe("aperta");
    const users = [person(1, "A"), person(2, "B"), { ...person(3, "A"), status: "disattivato" }];
    expect(audienceOf({ audience: { kind: "team", values: ["A"] } }, users).map((u) => u.id)).toEqual(["u1"]);
  });
  it("checks the answers", () => {
    const s = survey();
    expect(cleanValues(s, { a: 3, e: 10, t: " x ", other: 1 })).toEqual({ a: 3, e: 10, t: "x" });
    expect(cleanValues(s, { a: 6, e: 10 })).toBeNull();
    expect(cleanValues(s, { a: 3 })).toBeNull();
  });
});

describe("climate api", () => {
  const users = Array.from({ length: 8 }, (_, i) => person(i));
  const hr: ClimateCaller = { userId: "u0", users, manage: true, results: true };
  const call = (store: ReturnType<typeof memoryStore>, c: ClimateCaller, body: Record<string, unknown>) => handleClimate({ method: "POST", params: new URLSearchParams(), body }, c, store);
  const get = (store: ReturnType<typeof memoryStore>, c: ClimateCaller, q = "") => handleClimate({ method: "GET", params: new URLSearchParams(q), body: {} }, c, store);
  const as = (i: number): ClimateCaller => ({ userId: `u${i}`, users, manage: false, results: false });

  it("runs a survey from draft to results, one answer each, and never reopens it", async () => {
    const store = memoryStore();
    await call(store, hr, { save: survey() });
    expect((await call(store, as(1), { open: "s" })).status).toBe(403);
    await call(store, hr, { open: "s" });
    expect((await call(store, hr, { save: survey({ title: "altro" }) })).status).toBe(409);
    for (let i = 1; i < 7; i++) expect((await call(store, as(i), { answer: { id: "s", values: { a: 5, e: 9 } } })).status).toBeUndefined();
    expect((await call(store, as(1), { answer: { id: "s", values: { a: 5, e: 9 } } })).body).toEqual({ error: "done" });
    expect((await get(store, hr, "results=s")).body).toEqual({ error: "open" });
    const st = (await get(store, hr)).body as ClimateState;
    expect(st.surveys![0]).toMatchObject({ invited: 8, answers: 6 });
    await call(store, hr, { close: "s" });
    expect((await call(store, hr, { extend: "s", endDate: inDays(9) })).status).toBe(409);
    expect((await call(store, hr, { open: "s" })).status).toBe(409);
    expect((await call(store, as(7), { answer: { id: "s", values: { a: 5, e: 9 } } })).body).toEqual({ error: "closed" });
    expect((await get(store, as(1), "results=s")).status).toBe(403);
    expect((await get(store, hr, "results=s")).body).toMatchObject({ hidden: false, answers: 6, overall: { mean: 5 } });
  });
  it("stores no identity in an answer", async () => {
    const store = memoryStore({ surveys: [survey({ status: "aperta" })], answers: [] });
    await call(store, as(3), { answer: { id: "s", values: { a: 1, e: 0, t: "x" } } });
    const [a] = await store.answers("s");
    expect(Object.keys(a!).sort()).toEqual(["company", "id", "role", "surveyId", "team", "values"]);
    expect(JSON.stringify(a)).not.toContain("u3");
  });
  it("changes nothing while impersonating", async () => {
    const store = memoryStore({ surveys: [survey({ status: "aperta" })], answers: [] });
    expect((await call(store, { ...hr, readOnly: true }, { answer: { id: "s", values: { a: 5, e: 9 } } })).body).toEqual({ error: "readonly" });
  });
  it("has sample data", async () => {
    const s = sampleClimate(Array.from({ length: 60 }, (_, i) => person(i, `T${i % 4}`)));
    const r = computeResults(s.surveys[1]!, s.answers.filter((a) => a.surveyId === s.surveys[1]!.id), 60);
    expect(r.hidden).toBe(false);
    expect(r.dimensions.length).toBe(7);
  });
});
