import { audienceOf, cleanValues, computeResults, statusOf, surveyErrors, today, uid, type Answer, type Person, type Question, type Results, type Survey } from "./climate";
import { sampleClimate } from "./library";

/**
 * /api/climate, apart from where the records are kept: the server route and the demo mode both run it.
 * Surveys and answers never go through /api/data (its rules don't bind admins, these must).
 */
export interface ClimateStore {
  surveys(): Promise<Survey[]>;
  saveSurvey(s: Survey): Promise<void>;
  /** Survey, answers and the list of who answered. */
  removeSurvey(id: string): Promise<void>;
  answers(surveyId: string): Promise<Answer[]>;
  /** Users who answered (not linked to their answers). */
  answeredBy(surveyId: string): Promise<string[]>;
  /** false = this user had already answered. */
  addAnswer(s: Survey, userId: string, a: Answer): Promise<boolean>;
  addSample?(surveys: Survey[], answers: Answer[]): Promise<void>;
  /** Emails these people; undefined = not available. */
  email?(s: Survey, people: Person[]): Promise<{ sent: number; failed: number }>;
}

export interface ClimateCaller {
  userId?: string;
  users: Person[];
  /** climate.manage */
  manage: boolean;
  /** climate.results (or manage) */
  results: boolean;
  /** Viewing the app as somebody else: nothing can be changed. */
  readOnly?: boolean;
}

export interface ClimateRequest {
  method: string;
  params: URLSearchParams;
  body: Record<string, unknown>;
}

/** A survey to fill in. */
export interface MySurvey {
  id: string;
  title: string;
  intro?: string;
  endDate: string;
  questions: Question[];
  done: boolean;
}
export interface SurveyRow extends Survey {
  invited: number;
  answers: number;
}
export interface ClimateState {
  mine: MySurvey[];
  /** For who manages surveys. */
  surveys?: SurveyRow[];
  /** Surveys with results to read. */
  closed?: { id: string; title: string; endDate: string }[];
}

type Reply = { status?: number; body: unknown };
const fail = (status: number, error: string): Reply => ({ status, body: { error } });
const recent = (a: Survey, b: Survey) => (b.startDate ?? b.createdAt).localeCompare(a.startDate ?? a.createdAt);

async function state(c: ClimateCaller, store: ClimateStore): Promise<ClimateState> {
  const all = (await store.surveys()).map((s) => ({ ...s, status: statusOf(s) })).sort(recent);
  const mine: MySurvey[] = [];
  for (const s of all.filter((x) => x.status === "aperta")) {
    if (!c.userId || !audienceOf(s, c.users).some((u) => u.id === c.userId)) continue;
    const done = (await store.answeredBy(s.id)).includes(c.userId);
    mine.push({ id: s.id, title: s.title, intro: s.intro, endDate: s.endDate, questions: s.questions, done });
  }
  return {
    mine,
    ...(c.manage && { surveys: await Promise.all(all.map(async (s) => ({ ...s, invited: audienceOf(s, c.users).length, answers: s.status === "bozza" ? 0 : (await store.answers(s.id)).length }))) }),
    ...(c.results && { closed: all.filter((s) => s.status === "chiusa").map((s) => ({ id: s.id, title: s.title, endDate: s.endDate })) }),
  };
}

/** The fields of a draft the browser may write. */
function draft(raw: unknown): Survey | null {
  const s = raw as Survey | null;
  if (!s || typeof s.id !== "string" || !/^[\w-]{1,60}$/.test(s.id) || !Array.isArray(s.questions) || typeof s.title !== "string" || typeof s.endDate !== "string") return null;
  const kind = s.audience?.kind;
  return {
    id: s.id,
    title: s.title.slice(0, 200),
    intro: String(s.intro ?? "").slice(0, 2000),
    status: "bozza",
    audience: { kind: kind === "team" || kind === "societa" ? kind : "tutti", values: Array.isArray(s.audience?.values) ? s.audience.values.map(String) : [] },
    questions: s.questions.slice(0, 100).map((q) => ({
      id: String(q.id),
      kind: q.kind,
      text: String(q.text ?? "").slice(0, 500),
      ...(q.dimension && { dimension: String(q.dimension).slice(0, 80) }),
      ...(q.kind === "scelta" && { options: [...new Set((q.options ?? []).map((o) => String(o).trim()).filter(Boolean))].slice(0, 20) }),
      ...(q.optional && { optional: true }),
    })),
    endDate: s.endDate.slice(0, 10),
    createdAt: String(s.createdAt ?? today()).slice(0, 10),
  };
}

export async function handleClimate(r: ClimateRequest, c: ClimateCaller, store: ClimateStore): Promise<Reply> {
  const all = await store.surveys();
  const find = (id: unknown) => all.find((s) => s.id === id);

  if (r.method === "GET") {
    const id = r.params.get("results");
    if (!id) return { body: await state(c, store) };
    if (!c.results) return fail(403, "forbidden");
    const s = find(id);
    if (!s) return fail(404, "missing");
    if (statusOf(s) !== "chiusa") return fail(409, "open");
    const previous = all.filter((x) => x.id !== s.id && statusOf(x) === "chiusa" && (x.startDate ?? "") < (s.startDate ?? "")).sort(recent)[0];
    const results: Results = computeResults(s, await store.answers(s.id), audienceOf(s, c.users).length, previous && { survey: previous, answers: await store.answers(previous.id) });
    return { body: results };
  }

  if (c.readOnly) return fail(403, "readonly");
  const b = r.body;

  // anyone invited: one answer each
  if (b.answer) {
    const { id, values } = b.answer as { id?: unknown; values?: unknown };
    const s = find(id);
    const u = c.users.find((x) => x.id === c.userId);
    if (!s || !u || !audienceOf(s, [u]).length) return fail(403, "forbidden");
    if (statusOf(s) !== "aperta") return fail(409, "closed");
    const clean = cleanValues(s, values);
    if (!clean) return fail(400, "input");
    const ok = await store.addAnswer(s, u.id, { id: `${s.id}|${uid("a")}`, surveyId: s.id, team: u.team, company: u.company, role: u.role, values: clean });
    return ok ? { body: await state(c, store) } : fail(409, "done");
  }

  if (!c.manage) return fail(403, "forbidden");
  if (b.save) {
    const next = draft(b.save);
    if (!next) return fail(400, "input");
    const old = find(next.id);
    if (old && old.status !== "bozza") return fail(409, "state");
    await store.saveSurvey(next);
  } else if (b.sample) {
    if (all.length || !store.addSample) return fail(409, "state");
    const s = sampleClimate(c.users);
    await store.addSample(s.surveys, s.answers);
  } else {
    const s = find(b.open ?? b.close ?? b.extend ?? b.remove ?? b.notify);
    if (!s) return fail(404, "missing");
    const now = statusOf(s);
    if (b.open) {
      if (now !== "bozza") return fail(409, "state");
      if (surveyErrors(s, audienceOf(s, c.users).length).length) return fail(400, "input");
      await store.saveSurvey({ ...s, status: "aperta", startDate: today() });
    } else if (b.close) {
      if (now !== "aperta") return fail(409, "state");
      await store.saveSurvey({ ...s, status: "chiusa", endDate: today() });
    } else if (b.extend) {
      // never a closed one: see "Anonymity" in climate.ts
      const end = String(b.endDate ?? "");
      if (now !== "aperta") return fail(409, "state");
      if (!/^\d{4}-\d\d-\d\d$/.test(end) || end < today()) return fail(400, "input");
      await store.saveSurvey({ ...s, endDate: end });
    } else if (b.remove) {
      await store.removeSurvey(s.id);
    } else if (b.notify) {
      if (now !== "aperta") return fail(409, "state");
      if (!store.email) return fail(503, "email_config");
      const done = new Set(await store.answeredBy(s.id));
      const sent = await store.email(
        s,
        audienceOf(s, c.users).filter((u) => !done.has(u.id)),
      );
      await store.saveSurvey({ ...s, notifiedAt: today() });
      return { body: { ...(await state(c, store)), ...sent } };
    }
  }
  return { body: await state(c, store) };
}

/** In-memory store (demo mode, tests). */
export function memoryStore(init: { surveys: Survey[]; answers: Answer[] } = { surveys: [], answers: [] }): ClimateStore {
  let { surveys, answers } = init;
  const done = new Map<string, Set<string>>();
  return {
    surveys: async () => surveys,
    saveSurvey: async (s) => {
      surveys = [s, ...surveys.filter((x) => x.id !== s.id)];
    },
    removeSurvey: async (id) => {
      surveys = surveys.filter((s) => s.id !== id);
      answers = answers.filter((a) => a.surveyId !== id);
      done.delete(id);
    },
    answers: async (id) => answers.filter((a) => a.surveyId === id),
    answeredBy: async (id) => [...(done.get(id) ?? [])],
    addAnswer: async (s, userId, a) => {
      const set = done.get(s.id) ?? new Set<string>();
      if (set.has(userId)) return false;
      done.set(s.id, set.add(userId));
      answers = [...answers, a];
      return true;
    },
  };
}
