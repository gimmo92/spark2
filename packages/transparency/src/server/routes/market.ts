import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { customerRecords, requireCaller, type CallerConfig } from "@spark/core/server";
import { sizeOf, type CompanyProfileData } from "@spark/core";
import { ALL_SECTORS, cleanScope } from "../../lib/benchmark";
import { MACRO_AREAS } from "../../lib/inps";
import { JOB_FAMILIES, STD_LEVELS, marketWithFallback, type MarketRow, type RoleLevelDoc } from "../../lib/leveling";

type Snapshot = { employees?: { role?: unknown; baseSalaryFte?: unknown }[] };
type Analysis = { createdAt?: string; createdBy?: string; byStaff?: boolean; snapshot?: Snapshot };
type Contribution = { role?: string; pay?: number; family?: string; stdLevel?: string; size?: string; sector?: string; region?: string; createdBy?: string; byStaff?: boolean };
type OrgDoc = { id?: string; sector?: string; profile?: CompanyProfileData; createdBy?: string };

/** Customers' pays, rebuilt at most every 10 minutes per server instance. */
let cache: { at: number; rows: MarketRow[] } | null = null;
const TTL = 10 * 60_000;

/**
 * Every pay of the customer companies, with its role's family + standard level and the company's size,
 * sector and region: the latest payroll file of each company (full-time base pay, roles leveled by the
 * company: confirmed, or proposed with high / medium confidence) plus the pays given with "Guadagna
 * crediti". Test companies and staff uploads are left out (`customerRecords`).
 */
async function marketRows(): Promise<MarketRow[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.rows;
  const [analyses, levels, settings, contributions] = await Promise.all([
    customerRecords<Analysis>("payAnalyses"),
    customerRecords<RoleLevelDoc & { createdBy?: string }>("roleLevels"),
    customerRecords<OrgDoc>("settings"),
    customerRecords<Contribution>("benchmarkContributions"),
  ]);
  const companies = new Map<string, { size?: string; sector?: string; region?: string }>();
  for (const { tenant, data } of settings) {
    if (data.id !== "org") continue;
    const p = data.profile ?? {};
    companies.set(tenant, { size: p.size ?? (p.employees ? sizeOf(p.employees) : undefined), sector: data.sector, region: p.region });
  }
  const leveled = new Map<string, RoleLevelDoc>();
  for (const { tenant, data } of levels) if (data.confirmed || data.confidence !== "bassa") leveled.set(`${tenant}|${String(data.role).trim().toLowerCase()}`, data);
  const latest = new Map<string, Analysis>();
  for (const { tenant, data } of analyses) if (!latest.has(tenant) || String(data.createdAt) > String(latest.get(tenant)!.createdAt)) latest.set(tenant, data);

  const rows: MarketRow[] = [];
  for (const [tenant, a] of latest) {
    const c = companies.get(tenant) ?? {};
    for (const e of a.snapshot?.employees ?? []) {
      const title = typeof e.role === "string" ? e.role.trim() : "";
      const pay = Number(e.baseSalaryFte);
      if (!title || !(pay >= 8_000 && pay <= 1_000_000)) continue;
      const l = leveled.get(`${tenant}|${title.toLowerCase()}`);
      rows.push({ company: tenant, title, ...(l && { family: l.family, level: l.level }), ...c, pay });
    }
  }
  for (const { tenant, data } of contributions) {
    const pay = Number(data.pay);
    if (!data.role || !(pay >= 8_000 && pay <= 1_000_000)) continue;
    const c = companies.get(tenant) ?? {};
    rows.push({ company: tenant, title: data.role, family: data.family, level: data.stdLevel, size: data.size ?? c.size, sector: data.sector ?? c.sector, region: data.region ?? c.region, pay });
  }
  cache = { at: Date.now(), rows };
  return rows;
}

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

/**
 * POST /api/transparency/market `{ mode, family, level, titles, scope, sector }`: "Dati Spark", the
 * market range from the pays of the customer companies, with how many companies and pays it comes
 * from. Under 3 companies only the counts (no range); with no range for the size asked, the nearest
 * size band that has one. Only multi-tenant apps hold several companies (elsewhere: no data).
 */
export function createMarketRoute(config: CallerConfig) {
  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("transparency") || !caller.can(caller.person, "transparency.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const mode = body?.mode === "livello" ? "livello" : "titolo";
    const family = JOB_FAMILIES.find((f) => f === body?.family);
    const level = STD_LEVELS.find((l) => l === body?.level);
    const titles = Array.isArray(body?.titles) ? body.titles.map((t) => text(t, 120)).filter((t): t is string => !!t).slice(0, 30) : [];
    if (mode === "livello" ? !family || !level : !titles.length) return NextResponse.json({ error: "body" }, { status: 400 });
    const scope = cleanScope(body?.scope);
    const sector = text(body?.sector, 60);
    const empty = { companies: 0, pays: 0, stats: null, reliability: null };
    if (!config.multiTenant) return NextResponse.json(empty);
    try {
      const rows = await marketRows();
      const regions = scope.area === "regione" ? (scope.region ? [scope.region] : undefined) : MACRO_AREAS[scope.area];
      return NextResponse.json(
        marketWithFallback(rows, { mode, family, level, titles, size: scope.size || undefined, sector: sector && sector !== ALL_SECTORS ? sector : undefined, regions }),
      );
    } catch (e) {
      console.error("market data", e);
      return NextResponse.json(empty);
    }
  }
  return { POST };
}
