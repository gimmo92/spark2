import { NextResponse, type NextRequest } from "next/server";
import { accessRulesOf, canRead, canWrite, canWriteUser } from "../../access/rules";
import type { Viewer } from "../../auth/viewer";
import { collectionsOf, type Doc } from "../../config";
import { requireCaller, type Caller, type CallerConfig } from "../caller";
import type { DataChanges, ViewerDTO } from "../../data/sync";
import { getSupabaseAdmin } from "../../supabase/admin";
import { logDataChanges, logVisit, type CollectionChanges } from "../activity";
import { USER_HISTORY, userChanges, type UserHistoryEntry } from "../../people/history";
import type { User } from "../../people/data";

const PAGE = 1000;
const CHUNK = 500;

type AppConfig = CallerConfig;
const guard = requireCaller;

const info = (v: Caller): ViewerDTO => ({
  email: v.email,
  userId: v.userId,
  level: v.level,
  isAdmin: v.isAdmin,
  // while impersonating the browser sees the user's app, not the staff one (no Spark panel)
  staff: v.staff && !v.impersonating,
  ...(v.impersonating && { impersonating: { name: v.impersonating.name, email: v.impersonating.email } }),
  modules: v.modules,
  hiddenFeatures: v.hidden,
  ...(v.tenant !== undefined ? { tenant: v.tenant, tenantName: v.tenantName } : {}),
});

/**
 * /api/data for one app. GET returns only what the logged-in user may read; POST applies the
 * { upserts, deletes } the user may write and reports how many were refused. Permissions are enforced
 * here, on the server, with the rules declared by the core and the modules (screens only hide actions).
 */
export function createDataRoute(config: AppConfig) {
  const known = collectionsOf(config);
  /** Collections and rules of the modules on for the caller. */
  const scopeOf = (v: Caller) => {
    const scoped = { ...config, modules: config.modules.filter((m) => v.modules.includes(m.id)) };
    return { collections: collectionsOf(scoped), rules: accessRulesOf(scoped) };
  };

  /** Personal records (`CollectionAccess.own`): someone else's are out of reach, for admins too. */
  function notMine(rules: ReturnType<typeof accessRulesOf>, v: Viewer, c: string, ...docs: (Doc | undefined)[]) {
    const own = rules.collections[c]?.own;
    return !!own && docs.some((d) => d && own(d) !== (v.userId ?? v.email));
  }

  function readable(rules: ReturnType<typeof accessRulesOf>, v: Viewer, c: string, doc: Doc) {
    if (notMine(rules, v, c, doc)) return false;
    if (v.isAdmin) return true;
    if (c === "settings") return true; // configuration (levels, module settings) is needed by every screen
    if (c === "users" && doc.id === v.userId) return true; // everyone sees their own record
    return canRead(rules.collections[c], v.person, doc, v.can, v.byId);
  }

  function writable(rules: ReturnType<typeof accessRulesOf>, v: Viewer, c: string, before: Doc | undefined, after: Doc | undefined) {
    if (notMine(rules, v, c, before, after)) return false;
    // the history of employee data is written here only, never by the browser (admins included)
    if (c === USER_HISTORY) return false;
    if (v.isAdmin) return true;
    if (c === "settings") {
      const perms = rules.settings[(before ?? after)!.id];
      return !!perms?.some((p) => v.can(v.person, p));
    }
    if (c === "users") return canWriteUser(v.person, before, after, v.can, v.byId);
    return canWrite(rules.collections[c], v.person, before, after, v.can, v.byId);
  }

  async function GET() {
    const v = await guard(config);
    if (v instanceof NextResponse) return v;

    const { collections, rules } = scopeOf(v);
    const db = getSupabaseAdmin();
    const out: Record<string, Doc[]> = Object.fromEntries(collections.map((c) => [c, []]));
    let total = 0;
    for (let from = 0; ; from += PAGE) {
      const q = db.from("app_data").select("collection, data");
      const { data, error } = await (v.tenant === undefined ? q : q.eq("tenant", v.tenant))
        .in("collection", collections)
        .order("collection")
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) return NextResponse.json({ error: "table", detail: error.code }, { status: 503 });
      total += data.length;
      for (const row of data) if (readable(rules, v, row.collection, row.data as Doc)) out[row.collection]?.push(row.data as Doc);
      if (data.length < PAGE) break;
    }
    if (!v.impersonating) logVisit({ tenant: v.tenant, email: v.email, staff: v.staff });
    // only an admin uploads the initial data of an empty database
    return NextResponse.json({ data: out, empty: total === 0 && v.isAdmin, viewer: info(v) });
  }

  async function POST(request: NextRequest) {
    const v = await guard(config);
    if (v instanceof NextResponse) return v;

    const body = (await request.json().catch(() => null)) as DataChanges | null;
    if (!body || typeof body !== "object") return NextResponse.json({ error: "body" }, { status: 400 });

    const { collections, rules } = scopeOf(v);
    const allowed = (c: string) => known.includes(c);
    // collections of a module switched off: refused like a missing permission
    let rejected = 0;
    const on = <T,>([c, list]: [string, T[]]) => {
      if (collections.includes(c)) return true;
      rejected += Array.isArray(list) ? list.length : 0;
      return false;
    };
    const allUpserts = Object.entries(body.upserts ?? {});
    const allDeletes = Object.entries(body.deletes ?? {});
    for (const [c, items] of allUpserts) {
      if (!allowed(c) || !Array.isArray(items) || items.some((x) => typeof (x as Doc)?.id !== "string" || !(x as Doc).id))
        return NextResponse.json({ error: "body" }, { status: 400 });
    }
    for (const [c, ids] of allDeletes) {
      if (!allowed(c) || !Array.isArray(ids) || ids.some((x) => typeof x !== "string")) return NextResponse.json({ error: "body" }, { status: 400 });
    }
    // impersonation is read-only: nothing is written, every change is refused
    if (v.impersonating) {
      const count = allUpserts.reduce((n, [, l]) => n + l.length, 0) + allDeletes.reduce((n, [, l]) => n + l.length, 0);
      return NextResponse.json({ ok: true, saved: 0, rejected: count });
    }
    const upserts = allUpserts.filter(on);
    const deletes = allDeletes.filter(on);

    const table = () => getSupabaseAdmin().from("app_data");
    const tenant = v.tenant;
    // multi-tenant apps: every query is restricted to the caller's tenant
    const select = () => {
      const q = table().select("id, data");
      return tenant === undefined ? q : q.eq("tenant", tenant);
    };
    const remove = () => {
      const q = table().delete();
      return tenant === undefined ? q : q.eq("tenant", tenant);
    };

    /** Stored versions of the touched records: permissions are checked on the old owners too. */
    async function stored(c: string, ids: string[]) {
      const map = new Map<string, Doc>();
      for (let i = 0; i < ids.length; i += CHUNK) {
        const { data, error } = await select().eq("collection", c).in("id", ids.slice(i, i + CHUNK));
        if (error) throw error;
        for (const r of data) map.set(r.id, r.data as Doc);
      }
      return map;
    }

    /** Ids already stored (only ids: payroll records are large), to tell new records from changed ones. */
    async function existing(c: string, ids: string[]) {
      const set = new Set<string>();
      for (let i = 0; i < ids.length; i += CHUNK) {
        const q = table().select("id").eq("collection", c).in("id", ids.slice(i, i + CHUNK));
        const { data, error } = await (tenant === undefined ? q : q.eq("tenant", tenant));
        if (error) throw error;
        for (const r of data) set.add(r.id as string);
      }
      return set;
    }
    // product analytics (Spark panel): what was created / changed / deleted, per collection
    const changes = new Map<string, CollectionChanges>();
    const change = (c: string) => {
      if (!changes.has(c)) changes.set(c, { created: 0, updated: 0, deleted: 0, names: [] });
      return changes.get(c)!;
    };
    const nameOf = (c: string, d: Doc) => {
      if (c === "users" || c === "askViews") return ""; // people's names stay out of the analytics
      if (c === "settings") return d.id;
      const n = (d as { name?: unknown; title?: unknown }).name ?? (d as { title?: unknown }).title;
      return typeof n === "string" ? n.slice(0, 60) : "";
    };

    const now = new Date().toISOString();
    const rows: Array<{ collection: string; id: string; data: Doc; updated_at: string; updated_by: string; tenant?: string }> = [];
    const history: UserHistoryEntry[] = [];
    const toDelete: Array<[string, string[]]> = [];
    try {
      for (const [c, items] of upserts) {
        // users: the stored versions are needed for the history, admins included
        const trusted = v.isAdmin && !rules.collections[c]?.own && c !== "users";
        const before = trusted ? new Map<string, Doc>() : await stored(c, items.map((x) => x.id));
        const had = trusted ? await existing(c, items.map((x) => x.id)) : new Set(before.keys());
        for (const item of items) {
          if (writable(rules, v, c, before.get(item.id), item)) {
            rows.push({ collection: c, id: item.id, data: item, updated_at: now, updated_by: v.email, ...(tenant !== undefined && { tenant }) });
            if (c === "users") {
              const old = before.get(item.id) as User | undefined;
              const diff = userChanges(old, item as User);
              if (diff)
                history.push({ id: `${item.id}:${now}:${history.length}`, userId: item.id, at: now, by: v.email, ...(!old && { created: true }), changes: diff });
            }
            const ch = change(c);
            if (had.has(item.id)) ch.updated++;
            else {
              ch.created++;
              const n = nameOf(c, item);
              if (n && ch.names.length < 5) ch.names.push(n);
            }
          } else rejected++;
        }
      }
      for (const [c, ids] of deletes) {
        if (v.isAdmin && !rules.collections[c]?.own) {
          if (ids.length) toDelete.push([c, ids]);
          if (ids.length) change(c).deleted += ids.length;
          continue;
        }
        const before = await stored(c, ids);
        const ok = ids.filter((id) => before.has(id) && writable(rules, v, c, before.get(id), undefined));
        rejected += ids.length - ok.length;
        if (ok.length) toDelete.push([c, ok]);
        if (ok.length) change(c).deleted += ok.length;
      }
    } catch (e) {
      return NextResponse.json({ error: "table", detail: (e as { code?: string }).code }, { status: 503 });
    }

    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error } = await table().upsert(rows.slice(i, i + CHUNK), { onConflict: tenant === undefined ? "collection,id" : "tenant,collection,id" });
      if (error) return NextResponse.json({ error: "table", detail: error.code }, { status: 503 });
    }
    if (history.length) {
      const { error } = await table().upsert(
        history.map((h) => ({ collection: USER_HISTORY, id: h.id, data: h, updated_at: now, updated_by: v.email, ...(tenant !== undefined && { tenant }) })),
        { onConflict: tenant === undefined ? "collection,id" : "tenant,collection,id" },
      );
      if (error) return NextResponse.json({ error: "table", detail: error.code }, { status: 503 });
    }
    for (const [c, ids] of toDelete) {
      for (let i = 0; i < ids.length; i += CHUNK) {
        const { error } = await remove().eq("collection", c).in("id", ids.slice(i, i + CHUNK));
        if (error) return NextResponse.json({ error: "table", detail: error.code }, { status: 503 });
      }
    }

    logDataChanges({ tenant, email: v.email, staff: v.staff }, changes);
    // records written by the server: the browser stores them as they are (`applyServer`)
    return NextResponse.json({ ok: true, saved: rows.length, rejected, ...(history.length && { server: { [USER_HISTORY]: history } }) });
  }

  return { GET, POST };
}
