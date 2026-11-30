import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { Anthropic, aiConfigured, getSupabaseAdmin, requireCaller, throttled, type Caller, type CallerConfig } from "@spark/core/server";
import { cleanScope, type BenchmarkCredits, type BenchmarkSearch } from "../../lib/benchmark";
import { estimateRoles } from "./benchmark";

/** Searches of a company (server-only collection: never served by /api/data, written only here). */
const SEARCHES = "benchmarkSearches";
/** Credits used per company (server-only collection, id `benchmark`). */
const CREDITS = "_credits";
const CREDITS_ID = "benchmark";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * GET / POST /api/transparency/benchmark-search: market range of any role typed by the user (not only
 * the roles of the uploaded data). With `credits` every new search costs one credit per company
 * (free plan); Spark staff don't spend credits. Without `credits`, searches are unlimited.
 * Needs `transparency.manage` (POST) / `transparency.view` (GET).
 */
export function createBenchmarkSearchRoute(config: CallerConfig, opts: { credits?: number } = {}) {
  const db = () => getSupabaseAdmin().from("app_data");
  /** Rows of a collection of the caller's company (multi-tenant) or of the installation. */
  const rows = (caller: Caller, collection: string) => {
    const q = db().select("data").eq("collection", collection);
    return caller.tenant === undefined ? q : q.eq("tenant", caller.tenant);
  };

  async function usedCredits(caller: Caller) {
    const { data, error } = await rows(caller, CREDITS).eq("id", CREDITS_ID).maybeSingle();
    if (error) throw new Error(error.message);
    const d = (data?.data ?? {}) as { used?: number; extra?: number };
    return { used: Number(d.used) || 0, extra: Number(d.extra) || 0 };
  }

  async function credits(caller: Caller): Promise<BenchmarkCredits | null> {
    if (opts.credits == null) return null;
    const { used, extra } = await usedCredits(caller);
    const total = opts.credits + extra;
    return { total, used, left: Math.max(0, total - used), unlimited: !!caller.staff };
  }

  async function GET() {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("transparency") || !caller.can(caller.person, "transparency.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    try {
      const { data, error } = await rows(caller, SEARCHES).limit(500);
      if (error) throw new Error(error.message);
      const searches = (data ?? []).map((r) => r.data as BenchmarkSearch).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return NextResponse.json({ searches, credits: await credits(caller) });
    } catch (e) {
      console.error("benchmark searches", e);
      return NextResponse.json({ error: "config" }, { status: 503 });
    }
  }

  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("transparency") || !caller.can(caller.person, "transparency.manage")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    if (!aiConfigured()) return NextResponse.json({ error: "ai_config" }, { status: 503 });

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const role = text(body?.role, 120);
    if (!role) return NextResponse.json({ error: "body" }, { status: 400 });
    const input = { role, level: text(body?.level, 60) || undefined, ccnl: text(body?.ccnl, 80) || undefined, qualification: text(body?.qualification, 60) || undefined };
    const sector = text(body?.sector, 60) || undefined;
    const scope = cleanScope(body?.scope);
    if (throttled(`bsearch:${caller.tenant ?? ""}`, 10)) return NextResponse.json({ error: "rate" }, { status: 429 });

    let before: { used: number; extra: number } | undefined;
    try {
      if (opts.credits != null && !caller.staff) {
        before = await usedCredits(caller);
        if (before.used >= opts.credits + before.extra) return NextResponse.json({ error: "credits", credits: await credits(caller) }, { status: 402 });
      }
    } catch (e) {
      console.error("benchmark credits", e);
      return NextResponse.json({ error: "config" }, { status: 503 });
    }

    try {
      const { roles, sector: recognised } = await estimateRoles([input], scope, sector);
      const stats = roles[0]?.stats ?? null;
      // nothing usable: no credit spent
      if (!stats) return NextResponse.json({ error: "no_data" }, { status: 422 });
      const now = new Date().toISOString();
      const search: BenchmarkSearch = {
        id: `bs${Date.now()}`,
        ...Object.fromEntries(Object.entries(input).filter(([, v]) => v)),
        role,
        scope,
        ...((sector || recognised) && { sector: sector || recognised }),
        stats,
        createdAt: now,
        createdBy: caller.email,
      };
      const tenant = caller.tenant === undefined ? {} : { tenant: caller.tenant };
      const upserts = [{ collection: SEARCHES, id: search.id, data: search, updated_at: now, updated_by: caller.email, ...tenant }];
      if (before) upserts.push({ collection: CREDITS, id: CREDITS_ID, data: { id: CREDITS_ID, used: before.used + 1, extra: before.extra } as never, updated_at: now, updated_by: caller.email, ...tenant });
      const { error } = await db().upsert(upserts, { onConflict: caller.tenant === undefined ? "collection,id" : "tenant,collection,id" });
      if (error) throw new Error(error.message);
      return NextResponse.json({ search, credits: await credits(caller) });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "rate" }, { status: 429 });
      console.error("benchmark search failed", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
      return NextResponse.json({ error: "ai" }, { status: 502 });
    }
  }

  return { GET, POST };
}
