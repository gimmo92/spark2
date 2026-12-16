import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { Anthropic, aiConfigured, getSupabaseAdmin, logActivity, requireCaller, throttled, type Caller, type CallerConfig } from "@spark/core/server";
import { ALL_SECTORS, cleanScope, type BenchmarkCredits, type BenchmarkSearch } from "../../lib/benchmark";
import { adsRange } from "../../lib/adsRange";
import { jobAdsKey, type JobAdsResult } from "../../lib/jobAds";
import { cleanStd, estimateRoles } from "./benchmark";
import { sizeOf, type CompanyProfileData } from "@spark/core";
import { ensureExampleBenchmarks } from "./exampleBenchmarks";

/** Searches of a company (server-only collection: never served by /api/data, written only here). */
const SEARCHES = "benchmarkSearches";
/** Pay data given by companies for a role ("Guadagna crediti"): customer data for the benchmarks. */
const CONTRIBUTIONS = "benchmarkContributions";
/** Credits used per company (server-only collection, id `benchmark`). */
const CREDITS = "_credits";
const CREDITS_ID = "benchmark";
/** Clicks on features not built yet (smoke tests), per company: server-only, read by the Spark panel. */
const INTEREST = "_interest";
const INTEREST_LABELS: Record<string, string> = { "spark-data": "Dati Spark" };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * GET / POST /api/transparency/benchmark-search: market range of any role typed by the user (not only
 * the roles of the uploaded data). With `credits` every new search costs one credit per company
 * (free plan); Spark staff don't spend credits. Without `credits`, searches are unlimited.
 * Needs `transparency.manage` (POST) / `transparency.view` (GET).
 */
export function createBenchmarkSearchRoute(config: CallerConfig, opts: { credits?: number; /** Companies created before `date` keep `credits` (multi-tenant). */ creditsBefore?: { date: string; credits: number }; /** Example benchmarks for the company's sector (`POST { examples: true }`). */ examples?: boolean } = {}) {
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

  /** Credits a company starts with. */
  async function startCredits(caller: Caller, credits: number) {
    const old = opts.creditsBefore;
    if (!old || caller.tenant === undefined) return credits;
    const { data, error } = await getSupabaseAdmin().from("tenants").select("created_at").eq("id", caller.tenant).maybeSingle();
    if (error) throw new Error(error.message);
    return data && Date.parse(data.created_at as string) < Date.parse(old.date) ? old.credits : credits;
  }

  async function credits(caller: Caller): Promise<BenchmarkCredits | null> {
    if (opts.credits == null) return null;
    const [{ used, extra }, start] = await Promise.all([usedCredits(caller), startCredits(caller, opts.credits)]);
    const total = start + extra;
    return { total, used, left: Math.max(0, total - used), unlimited: !!caller.staff };
  }

  async function GET() {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("transparency") || !caller.can(caller.person, "transparency.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    try {
      // saved searches and credits read together (the bar of the Benchmarks page waits for both)
      const [{ data, error }, left, jobAds] = await Promise.all([rows(caller, SEARCHES).eq("data->>saved", "true").limit(500), credits(caller), rows(caller, "_jobAds").limit(1000)]);
      if (error) throw new Error(error.message);
      // the ads found for each role set the level of its range (without them: the estimate as it is)
      const ads = new Map((jobAds.data ?? []).map((r) => [(r.data as JobAdsResult).id, r.data as JobAdsResult]));
      const searches = (data ?? [])
        .map((r) => r.data as BenchmarkSearch)
        .filter((d) => d.saved)
        .map((d) => {
          const found = ads.get(jobAdsKey(d.role, undefined, d.scope, d.sectorAsked));
          // every ad found, the ones left out of the analysis too: excluding an ad does not move the range (owner 2026-12-16)
          return { ...d, stats: adsRange(d.stats, found?.ads ?? [], d.ccnl, d.level) };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return NextResponse.json({ searches, credits: left });
    } catch (e) {
      console.error("benchmark searches", e);
      return NextResponse.json({ error: "config" }, { status: 503 });
    }
  }

  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("transparency") || !caller.can(caller.person, "transparency.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    // smoke test: a click on a feature that is not there yet (staff clicks are not counted)
    const interest = text(body?.interest, 40);
    if (interest) {
      if (!INTEREST_LABELS[interest]) return NextResponse.json({ error: "body" }, { status: 400 });
      if (caller.staff || throttled(`interest:${caller.tenant ?? ""}`, 30)) return NextResponse.json({ ok: true });
      try {
        const { data } = await rows(caller, INTEREST).eq("id", interest).maybeSingle();
        const prev = (data?.data ?? {}) as { count?: number; roles?: Record<string, number> };
        const roleName = text(body?.role, 120);
        const roles = { ...(prev.roles ?? {}) };
        if (roleName && (roles[roleName] || Object.keys(roles).length < 200)) roles[roleName] = (roles[roleName] ?? 0) + 1;
        const now = new Date().toISOString();
        const doc = { id: interest, label: INTEREST_LABELS[interest], count: (Number(prev.count) || 0) + 1, roles, last: now, lastBy: caller.email };
        const tenant = caller.tenant === undefined ? {} : { tenant: caller.tenant };
        await db().upsert([{ collection: INTEREST, id: interest, data: doc, updated_at: now, updated_by: caller.email, ...tenant }], {
          onConflict: caller.tenant === undefined ? "collection,id" : "tenant,collection,id",
        });
      } catch (e) {
        console.error("interest", e);
      }
      return NextResponse.json({ ok: true });
    }
    if (!aiConfigured()) return NextResponse.json({ error: "ai_config" }, { status: 503 });
    if (body?.examples === true) {
      if (!opts.examples || caller.impersonating || !caller.can(caller.person, "transparency.manage")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
      try {
        return NextResponse.json({ examples: await ensureExampleBenchmarks(caller.tenant) });
      } catch (e) {
        console.error("example benchmarks", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
        return NextResponse.json({ error: "ai" }, { status: 502 });
      }
    }
    const role = text(body?.role, 120);
    if (!role) return NextResponse.json({ error: "body" }, { status: 400 });
    if (!caller.can(caller.person, "transparency.manage")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const std = cleanStd(body?.std);
    const input = { role, level: text(body?.level, 60) || undefined, ccnl: text(body?.ccnl, 80) || undefined, qualification: text(body?.qualification, 60) || undefined, ...(std && { std }) };
    const sector = text(body?.sector, 60) || undefined;
    const scope = cleanScope(body?.scope);
    // "Guadagna crediti": the company's own pay for the role earns one credit and the role's benchmark
    const c = body?.contribution as { pay?: unknown; people?: unknown; variable?: unknown } | undefined;
    const pay = Number(c?.pay);
    const own = c
      ? {
          pay: Math.round(pay),
          ...(Number(c.people) >= 1 && { people: Math.min(100_000, Math.round(Number(c.people))) }),
          ...(Number(c.variable) > 0 && { variable: Math.round(Number(c.variable)) }),
        }
      : undefined;
    if (own && (!Number.isFinite(pay) || pay < 8_000 || pay > 1_000_000)) return NextResponse.json({ error: "pay" }, { status: 400 });
    if (throttled(`bsearch:${caller.tenant ?? ""}`, 10)) return NextResponse.json({ error: "rate" }, { status: 429 });

    let before: { used: number; extra: number } | undefined;
    try {
      if (opts.credits != null && !caller.staff) {
        before = await usedCredits(caller);
        if (!own && before.used >= (await startCredits(caller, opts.credits)) + before.extra) return NextResponse.json({ error: "credits", credits: await credits(caller) }, { status: 402 });
      }
    } catch (e) {
      console.error("benchmark credits", e);
      return NextResponse.json({ error: "config" }, { status: 503 });
    }

    try {
      const now = new Date().toISOString();
      const tenant = caller.tenant === undefined ? {} : { tenant: caller.tenant };
      const onConflict = caller.tenant === undefined ? "collection,id" : "tenant,collection,id";
      if (own) {
        // kept whatever the estimate gives: it is the company's data (staff tests are flagged)
        const id = `bc${Date.now()}`;
        // aggregated market data keep, for every pay, the family + standard level and the company's size, sector and region
        const { data: orgRow } = await rows(caller, "settings").eq("id", "org").maybeSingle();
        const org = (orgRow?.data ?? {}) as { sector?: string; profile?: CompanyProfileData };
        const size = org.profile?.size ?? (org.profile?.employees ? sizeOf(org.profile.employees) : undefined);
        const contribution = {
          id,
          ...input,
          ...(std && { family: std.family, stdLevel: std.level }),
          sector: org.sector || sector,
          ...(size && { size }),
          ...(org.profile?.region && { region: org.profile.region }),
          scope,
          ...own,
          createdAt: now,
          createdBy: caller.email,
          ...(caller.staff && { byStaff: true }),
        };
        const upserts: { collection: string; id: string; data: unknown; updated_at: string; updated_by: string }[] = [{ collection: CONTRIBUTIONS, id, data: contribution, updated_at: now, updated_by: caller.email, ...tenant }];
        if (before) upserts.push({ collection: CREDITS, id: CREDITS_ID, data: { id: CREDITS_ID, used: before.used, extra: before.extra + 1 }, updated_at: now, updated_by: caller.email, ...tenant });
        const { error } = await db().upsert(upserts, { onConflict });
        if (error) throw new Error(error.message);
        if (before) before = { ...before, extra: before.extra + 1 };
      }
      const { roles, sector: recognised, section } = await estimateRoles([input], scope, sector);
      const stats = roles[0]?.stats ?? null;
      // nothing usable: no credit spent (a contribution keeps its credit)
      if (!stats) return NextResponse.json({ error: "no_data", credits: await credits(caller) }, { status: 422 });
      const search: BenchmarkSearch = {
        id: `bs${Date.now()}`,
        ...Object.fromEntries(Object.entries(input).filter(([, v]) => v)),
        role,
        scope,
        ...((sector || recognised) && { sector: sector || recognised }),
        ...(sector && sector !== ALL_SECTORS && { sectorAsked: sector }),
        ...(std && { std }),
        stats,
        ...(roles[0]?.isco && { isco: roles[0].isco }),
        ...(roles[0]?.qualifica && { inpsQualifica: roles[0].qualifica }),
        ...(section && { section }),
        createdAt: now,
        createdBy: caller.email,
        // kept in the list at once (no preview: the user lands on the role's page)
        saved: true,
        ...(own && { own }),
      };
      const upserts = [{ collection: SEARCHES, id: search.id, data: search, updated_at: now, updated_by: caller.email, ...tenant }];
      if (before && !own) upserts.push({ collection: CREDITS, id: CREDITS_ID, data: { id: CREDITS_ID, used: before.used + 1, extra: before.extra } as never, updated_at: now, updated_by: caller.email, ...tenant });
      const { error } = await db().upsert(upserts, { onConflict });
      if (error) throw new Error(error.message);
      logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "ai:benchmark-search", detail: [role, sector && sector !== ALL_SECTORS ? sector : "", own ? "con dati propri" : ""].filter(Boolean).join(" · ") });
      return NextResponse.json({ search, credits: await credits(caller) });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "rate" }, { status: 429 });
      console.error("benchmark search failed", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
      return NextResponse.json({ error: "ai" }, { status: 502 });
    }
  }

  /** PATCH `{ id, saved }`: keep a result in the company's list, or take it out. */
  async function PATCH(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("transparency") || !caller.can(caller.person, "transparency.manage")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const body = (await request.json().catch(() => null)) as { id?: unknown; saved?: unknown; recompute?: unknown } | null;
    const id = text(body?.id, 40);
    if (!id) return NextResponse.json({ error: "body" }, { status: 400 });
    const { data, error } = await rows(caller, SEARCHES).eq("id", id).maybeSingle();
    if (error) return NextResponse.json({ error: "config" }, { status: 503 });
    if (!data) return NextResponse.json({ error: "missing" }, { status: 404 });
    const prev = data.data as BenchmarkSearch;
    let doc: BenchmarkSearch;
    if (body?.recompute === true) {
      // Spark staff only (owner 2026-12-16): the same search estimated again, replacing its figures; no credits
      if (!caller.staff) return NextResponse.json({ error: "forbidden" }, { status: 403 });
      if (throttled(`bsearch:${caller.tenant ?? ""}`, 10)) return NextResponse.json({ error: "rate" }, { status: 429 });
      try {
        const input = { role: prev.role, level: prev.level, ccnl: prev.ccnl, qualification: prev.qualification, ...(prev.std && { std: prev.std }) };
        const sector = prev.sectorAsked ?? (prev.sector && prev.sector !== ALL_SECTORS ? prev.sector : undefined);
        const { roles, section } = await estimateRoles([input], prev.scope, prev.scope.allSectors ? ALL_SECTORS : sector);
        const r = roles[0];
        if (!r?.stats) return NextResponse.json({ error: "no_data" }, { status: 422 });
        doc = {
          ...prev,
          stats: r.stats,
          ...(r.isco && { isco: r.isco }),
          ...(r.qualifica && { inpsQualifica: r.qualifica }),
          ...(section && { section }),
          recomputedAt: new Date().toISOString(),
        };
        logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "ai:benchmark-search", detail: `${prev.role} · ricalcolo` });
      } catch (e) {
        if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "rate" }, { status: 429 });
        console.error("benchmark recompute", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
        return NextResponse.json({ error: "ai" }, { status: 502 });
      }
    } else doc = { ...prev, saved: body?.saved === true };
    const q = db().update({ data: doc, updated_at: new Date().toISOString(), updated_by: caller.email }).eq("collection", SEARCHES).eq("id", id);
    const { error: e2 } = await (caller.tenant === undefined ? q : q.eq("tenant", caller.tenant));
    if (e2) return NextResponse.json({ error: "config" }, { status: 503 });
    return NextResponse.json({ search: doc });
  }

  return { GET, POST, PATCH };
}
