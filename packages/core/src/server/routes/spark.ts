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

  async function GET() {
    const auth = await requireStaff();
    if (auth instanceof NextResponse) return auth;
    try {
      const stored = await readModules(!!config.multiTenant);
      const body: SparkPanelDTO = {
        modules: config.modules.map((m) => ({ id: m.id, label: m.label ?? m.id })),
        installation: (stored.installation.enabled ?? ids).filter((id) => ids.includes(id)),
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
