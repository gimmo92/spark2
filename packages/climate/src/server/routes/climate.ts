import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseAdmin, logActivity, requireCaller, sendNotificationEmail, sendgridConfigured, type CallerConfig } from "@spark/core/server";
import { handleClimate, type ClimateStore } from "../../lib/api";
import type { Answer, Survey } from "../../lib/climate";

/** Server-only collections (never served by /api/data). */
const SURVEYS = "_climateSurveys";
/** id = survey|random: no user, no time (`updated_by` empty, `updated_at` = the survey's start). */
const ANSWERS = "_climateAnswers";
/** id = survey|user: who answered, not what. */
const DONE = "_climateDone";

const esc = (s: string) => s.replace(/[\\%_]/g, "\\$&");

function dbStore(tenant: string | undefined, by: string, origin: string, company: string): ClimateStore {
  const db = getSupabaseAdmin();
  const tenantCol = tenant === undefined ? {} : { tenant };
  const onConflict = tenant === undefined ? "collection,id" : "tenant,collection,id";
  const check = (error: { message: string } | null) => {
    if (error) throw new Error(error.message);
  };
  const select = async (collection: string, prefix?: string) => {
    const out: { id: string; data: unknown }[] = [];
    // PostgREST returns at most 1000 rows at a time
    for (let from = 0; ; from += 1000) {
      let q = db.from("app_data").select("id, data").eq("collection", collection);
      if (tenant !== undefined) q = q.eq("tenant", tenant);
      if (prefix) q = q.like("id", `${esc(prefix)}%`);
      const { data, error } = await q.order("id").range(from, from + 999);
      check(error);
      out.push(...((data ?? []) as typeof out));
      if ((data ?? []).length < 1000) return out;
    }
  };
  const remove = async (collection: string, filter: { id: string } | { prefix: string }) => {
    let q = db.from("app_data").delete().eq("collection", collection);
    if (tenant !== undefined) q = q.eq("tenant", tenant);
    const { error } = await ("id" in filter ? q.eq("id", filter.id) : q.like("id", `${esc(filter.prefix)}%`));
    check(error);
  };
  const upsert = async (collection: string, docs: { id: string }[], updated_by: string | null, updated_at = new Date().toISOString()) => {
    for (let i = 0; i < docs.length; i += 500) {
      const { error } = await db.from("app_data").upsert(
        docs.slice(i, i + 500).map((d) => ({ collection, id: d.id, data: d, updated_at, updated_by, ...tenantCol })),
        { onConflict },
      );
      check(error);
    }
  };
  const still = (s: Survey) => `${s.startDate ?? s.createdAt}T00:00:00Z`;
  return {
    surveys: async () => (await select(SURVEYS)).map((r) => r.data as Survey),
    saveSurvey: (s) => upsert(SURVEYS, [s], by),
    removeSurvey: async (id) => {
      // the survey goes last: if something fails it can be deleted again
      await remove(ANSWERS, { prefix: `${id}|` });
      await remove(DONE, { prefix: `${id}|` });
      await remove(SURVEYS, { id });
    },
    answers: async (id) => (await select(ANSWERS, `${id}|`)).map((r) => r.data as Answer),
    answeredBy: async (id) => (await select(DONE, `${id}|`)).map((r) => r.id.slice(id.length + 1)),
    addAnswer: async (s, userId, a) => {
      const id = `${s.id}|${userId}`;
      // plain insert: the primary key refuses a second answer
      const { error } = await db.from("app_data").insert({ collection: DONE, id, data: { id }, updated_at: still(s), updated_by: null, ...tenantCol });
      if (error?.code === "23505") return false;
      check(error);
      try {
        await upsert(ANSWERS, [a], null, still(s));
      } catch (e) {
        await remove(DONE, { id }).catch(() => {});
        throw e;
      }
      return true;
    },
    addSample: async (surveys, answers) => {
      await upsert(ANSWERS, answers, null, still(surveys[0]!));
      await upsert(SURVEYS, surveys, by);
    },
    ...(sendgridConfigured() && {
      email: async (s: Survey, people) => {
        let sent = 0;
        let failed = 0;
        const list = people.filter((p) => p.email);
        for (let i = 0; i < list.length; i += 10) {
          const done = await Promise.allSettled(
            list.slice(i, i + 10).map((p) =>
              sendNotificationEmail({
                to: p.email,
                name: `${p.firstName} ${p.lastName}`,
                subject: `${s.title}: la tua opinione`,
                text: `Ciao ${p.firstName},\n\n${company} ti chiede di rispondere a "${s.title}" entro il ${s.endDate.split("-").reverse().join("/")}. Le risposte sono anonime.`,
                button: { label: "Rispondi", href: `${origin}/clima/compila` },
              }),
            ),
          );
          sent += done.filter((d) => d.status === "fulfilled").length;
          failed += done.filter((d) => d.status === "rejected").length;
        }
        return { sent, failed };
      },
    }),
  };
}

/** /api/climate: GET surveys (or ?results=<id>), POST one action (see `handleClimate`). */
export function createClimateRoute(config: CallerConfig & { org?: { name: string } }) {
  const run = async (request: NextRequest, body: Record<string, unknown>) => {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("climate")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const manage = caller.isAdmin || caller.can(caller.person, "climate.manage");
    const results = manage || caller.can(caller.person, "climate.results");
    const origin = process.env.APP_URL?.trim().replace(/\/+$/, "") || request.nextUrl.origin;
    try {
      const store = dbStore(caller.tenant, caller.email, origin, caller.tenantName ?? config.org?.name ?? "La tua azienda");
      const { status, body: out } = await handleClimate(
        { method: request.method, params: request.nextUrl.searchParams, body },
        { userId: caller.userId, users: caller.users, manage, results, readOnly: !!caller.impersonating },
        store,
      );
      // who answered, and when, is never logged
      const action = body.open ? "climate:open" : body.close ? "climate:close" : body.notify ? "climate:notify" : undefined;
      if (action && !status) logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action });
      return NextResponse.json(out, { status: status ?? 200 });
    } catch (e) {
      console.error("climate", (e as Error).message);
      return NextResponse.json({ error: "failed" }, { status: 500 });
    }
  };
  return {
    GET: (request: NextRequest) => run(request, {}),
    POST: async (request: NextRequest) => run(request, ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>),
  };
}
