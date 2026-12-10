import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { IMPERSONATE_COOKIE } from "../../auth/impersonate";
import { isStaff } from "../../auth/access";
import { requireUser } from "../../auth/require";
import { requireStaff } from "../../auth/staff";
import { requireCaller, type CallerConfig } from "../caller";
import { resolveTenant } from "../../auth/tenant";
import { cookieOptions } from "../../auth/twofa";
import type { SparkConfig } from "../../config";
import type { SparkPanelDTO } from "../../spark/panel";
import type { ActivityDTO, ActivityEvent } from "../../spark/activity";
import { ACTIVITY } from "../activity";
import { TEST_PLAN } from "../customerData";
import { getSupabaseAdmin } from "../../supabase/admin";
import { readModules, writeModules } from "../modules";

type AppConfig = Pick<SparkConfig, "modules" | "multiTenant" | "tenantModules"> & CallerConfig;

const code = (e: unknown) => (e as { code?: string }).code;

/**
 * /api/spark, Spark staff only (SPARK_STAFF_EMAILS): modules switched on for the installation and,
 * in multi-tenant apps, for each company. Applied by /api/data on every request.
 */
export function createSparkRoute(config: AppConfig) {
  const ids = config.modules.map((m) => m.id);

  async function GET(request: NextRequest) {
    const auth = await requireStaff();
    if (auth instanceof NextResponse) return auth;
    const days = Number(request.nextUrl.searchParams.get("activity"));
    if (days) return activity(Math.min(365, Math.max(1, Math.round(days))));
    try {
      const stored = await readModules(!!config.multiTenant);
      const body: SparkPanelDTO = {
        modules: config.modules.map((m) => ({ id: m.id, label: m.label ?? m.id })),
        installation: (stored.installation.enabled ?? ids.filter((id) => !config.modulesOff?.includes(id))).filter((id) => ids.includes(id)),
        multiTenant: !!config.multiTenant,
        tenantModules: Object.fromEntries([...stored.tenants].filter(([, t]) => t.enabled).map(([id, t]) => [id, t.enabled!])),
        tenantDefault: config.tenantModules,
        installationHidden: stored.installation.hidden,
        tenantHidden: Object.fromEntries([...stored.tenants].map(([id, t]) => [id, t.hidden])),
      };
      return NextResponse.json(body);
    } catch (e) {
      return NextResponse.json({ error: "table", detail: code(e) }, { status: 503 });
    }
  }

  /** Product analytics: the events of the last `days` days, with the company and the person's name. */
  async function activity(days: number) {
    const db = getSupabaseAdmin();
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const LIMIT = 5000;
    const multi = !!config.multiTenant;
    const [ev, users, tenants] = await Promise.all([
      db.from("app_data").select(multi ? "tenant, data" : "data").eq("collection", ACTIVITY).gte("updated_at", since).order("updated_at", { ascending: false }).limit(LIMIT),
      db.from("app_data").select(multi ? "tenant, email:data->>email, first:data->>firstName, last:data->>lastName" : "email:data->>email, first:data->>firstName, last:data->>lastName").eq("collection", "users").limit(100000),
      multi ? db.from("tenants").select("id, name, plan") : Promise.resolve({ data: [] as { id: string; name: string; plan: string }[], error: null }),
    ]);
    if (ev.error || users.error || tenants.error) return NextResponse.json({ error: "table", detail: code(ev.error ?? users.error ?? tenants.error) }, { status: 503 });
    type UserRow = { tenant?: string; email?: string; first?: string; last?: string };
    const names = new Map<string, string>();
    for (const u of (users.data ?? []) as unknown as UserRow[]) {
      if (u.email) names.set(`${u.tenant ?? ""}|${u.email.toLowerCase()}`, [u.first, u.last].filter(Boolean).join(" "));
    }
    type EventRow = { tenant?: string; data: ActivityEvent };
    const events: ActivityDTO["events"] = ((ev.data ?? []) as unknown as EventRow[]).map(({ tenant, data }) => {
      const name = names.get(`${tenant ?? ""}|${data.email.toLowerCase()}`);
      return { ...data, ...(multi && { tenant: tenant ?? "" }), ...(name && { name }) };
    });
    const body: ActivityDTO = {
      events,
      tenants: Object.fromEntries((tenants.data ?? []).map((t) => [t.id as string, t.name as string])),
      tests: (tenants.data ?? []).filter((t) => t.plan === TEST_PLAN).map((t) => t.id as string),
      ...(events.length >= LIMIT && { truncated: true }),
    };
    return NextResponse.json(body);
  }

  /** `{ modules, hidden }` for the installation, `{ tenant, modules, hidden }` for one company (multi-tenant apps). */
  async function PUT(request: NextRequest) {
    const auth = await requireStaff();
    if (auth instanceof NextResponse) return auth;
    const body = (await request.json().catch(() => null)) as { modules?: unknown; hidden?: unknown; tenant?: unknown } | null;
    const list = body?.modules;
    if (!Array.isArray(list) || list.some((x) => typeof x !== "string" || !ids.includes(x))) return NextResponse.json({ error: "body" }, { status: 400 });
    const modules = ids.filter((id) => list.includes(id));
    const rawHidden = Array.isArray(body?.hidden) ? body.hidden : [];
    if (rawHidden.length > 200 || rawHidden.some((x) => typeof x !== "string" || !x.startsWith("/") || x.length > 200)) return NextResponse.json({ error: "body" }, { status: 400 });
    const hidden = [...new Set(rawHidden as string[])];
    const tenant = typeof body?.tenant === "string" && body.tenant ? body.tenant : undefined;
    try {
      if (tenant) {
        if (!config.multiTenant) return NextResponse.json({ error: "body" }, { status: 400 });
        const { data, error } = await getSupabaseAdmin().from("tenants").select("id").eq("id", tenant).maybeSingle();
        if (error) throw error;
        if (!data) return NextResponse.json({ error: "missing" }, { status: 404 });
        await writeModules(modules, hidden, auth.email, tenant);
      } else {
        await writeModules(modules, hidden, auth.email, config.multiTenant ? "" : undefined);
      }
    } catch (e) {
      return NextResponse.json({ error: "table", detail: code(e) }, { status: 503 });
    }
    return NextResponse.json({ ok: true, modules, hidden });
  }

  /**
   * `{ impersonate: userId }`: view the app as that user of the current company (read-only, banner
   * "Stai impersonando"). Staff, or users with "people.impersonate" (ADMIN always; only admins may
   * view an admin). Every start is logged in `_impersonations` (server-only). `{ impersonate: null }` stops.
   */
  async function POST(request: NextRequest) {
    const body = (await request.json().catch(() => null)) as { impersonate?: unknown } | null;
    const jar = await cookies();
    const id = typeof body?.impersonate === "string" ? body.impersonate : "";
    if (!id) {
      const auth = await requireUser();
      if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
      jar.delete(IMPERSONATE_COOKIE);
      return NextResponse.json({ ok: true });
    }
    const auth = await requireUser();
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
    let tenant: string;
    if (isStaff(auth.email)) {
      tenant = config.multiTenant ? ((await resolveTenant(auth.email)).tenant ?? "") : "";
      if (config.multiTenant && !tenant) return NextResponse.json({ error: "tenant" }, { status: 409 });
    } else {
      const caller = await requireCaller(config, { ignoreImpersonation: true });
      if (caller instanceof NextResponse) return caller;
      if (!caller.isAdmin && !caller.can(caller.person, "people.impersonate")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
      if (id === caller.userId) return NextResponse.json({ error: "self" }, { status: 400 });
      const target = caller.users.find((u) => u.id === id);
      if (target && !caller.isAdmin && target.level === "ADMIN") return NextResponse.json({ error: "forbidden" }, { status: 403 });
      tenant = caller.tenant ?? "";
    }
    const db = getSupabaseAdmin();
    const q = db.from("app_data").select("data").eq("collection", "users").eq("id", id);
    const { data, error } = await (config.multiTenant ? q.eq("tenant", tenant) : q).maybeSingle();
    if (error) return NextResponse.json({ error: "table", detail: code(error) }, { status: 503 });
    const user = data?.data as { email?: string; status?: string } | undefined;
    if (!user) return NextResponse.json({ error: "missing" }, { status: 404 });
    if (!user.email || user.status === "disattivato") return NextResponse.json({ error: "inactive" }, { status: 400 });
    const at = new Date().toISOString();
    await db
      .from("app_data")
      .insert({ collection: "_impersonations", id: `${at}:${crypto.randomUUID()}`, data: { by: auth.email, as: user.email, userId: id, at }, updated_at: at, updated_by: auth.email, ...(config.multiTenant && { tenant }) })
      .then(() => undefined, () => undefined);
    jar.set(IMPERSONATE_COOKIE, `${tenant}|${id}`, cookieOptions(60 * 60 * 8));
    return NextResponse.json({ ok: true });
  }

  return { GET, PUT, POST };
}
