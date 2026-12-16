/**
 * The market migrations on a real Postgres (PGlite, in process): ingestion and de-duplication,
 * budget, manual overrides, removals, benchmarks with thresholds and k-anonymity, alerts, the export
 * view of the customers' pay (consent, hashes) and the cache. Migration 0004 (pg_cron, pgmq, Vault)
 * needs Supabase and is not run here.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { beforeAll, describe, expect, it } from "vitest";

const dir = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const sql = (p: string) => readFileSync(dir(p), "utf8");

let db: PGlite;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await db.query<T>(text, params)).rows;
const one = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await q<T>(text, params))[0]!;

let n = 0;
/** Ingests one ad and saves its normalisation; returns the raw id. */
async function ad(p: { role?: string; ral: number; level?: string; company: string; province?: string; seniority?: string; ccnlMin?: number }) {
  n++;
  const item = {
    source: "theirstack",
    source_id: `t${n}`,
    title: `Ad ${n}`,
    company: p.company,
    company_key: p.company.toLowerCase(),
    content_hash: `h${n}`,
    dedup_key: `d${n}`,
    loose_key: `l${n}`,
    pay_signal: true,
    published_at: new Date().toISOString(),
    payload: { n },
  };
  await q("select market.ingest($1::jsonb, null, null)", [JSON.stringify([item])]);
  const { id } = await one<{ id: number }>("select id from market.raw_postings where source_id = $1", [item.source_id]);
  await q("select market.save_posting($1, $2::jsonb)", [
    id,
    JSON.stringify({
      status: "ok",
      role_id: p.role ?? "java-developer",
      family: "IT",
      level: p.level ?? "L5",
      level_min: p.level ?? "L5",
      level_max: p.level ?? "L5",
      seniority: p.seniority ?? "mid",
      ral_min: p.ral,
      ral_max: p.ral,
      ral_mid: p.ral,
      province: p.province ?? "MI",
      ccnl_min_annual: p.ccnlMin ?? null,
      confidence: 0.9,
      cost_eur: 0.01,
    }),
  ]);
  return id;
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  // the app tables the export view reads (core migrations + multi-tenant)
  await db.exec(`
    create table public.app_data (tenant text not null default '', collection text not null, id text not null, data jsonb not null,
      updated_at timestamptz default now(), updated_by text, primary key (tenant, collection, id));
    create table public.tenants (id text primary key, name text not null, plan text not null default 'free', created_at timestamptz default now(), created_by text);
    set market.salt = 'test-salt-0123456789abcdef';
  `);
  for (const f of ["20261215000001_market_schema", "20261215000002_market_benchmarks", "20261215000003_market_public", "20261215000005_market_seed_roles"])
    await db.exec(sql(`../supabase/migrations/${f}.sql`));
}, 60_000);

describe("seed", () => {
  it("has 50 active search roles", async () => {
    expect((await one<{ n: number }>("select count(*)::int n from market.search_roles where status = 'attivo'")).n).toBe(50);
    expect((await one<{ n: number }>("select count(*)::int n from market.provinces")).n).toBe(107);
  });
});

describe("ingest", () => {
  it("queues ads with a pay, excludes the others, merges duplicates", async () => {
    const base = { source: "serp", company: "Rossi", company_key: "rossi", content_hash: "x", payload: {}, published_at: "2026-12-01T00:00:00Z" };
    const res = await one<{ r: Record<string, number> }>("select market.ingest($1::jsonb, null, null) r", [
      JSON.stringify([
        { ...base, source_id: "s1", title: "Dev", dedup_key: "same", loose_key: "a", pay_signal: true },
        { ...base, source: "theirstack", source_id: "s2", title: "Dev", dedup_key: "same", loose_key: "b", pay_signal: true },
        { ...base, source_id: "s3", title: "Dev 2", dedup_key: "other", loose_key: "a", pay_signal: true, published_at: "2026-12-10T00:00:00Z" },
        { ...base, source_id: "s4", title: "No pay", dedup_key: "np", loose_key: "np", pay_signal: false },
        { ...base, source_id: "s1", title: "Dev", dedup_key: "same", loose_key: "a", pay_signal: true },
      ]),
    ]);
    expect(res.r).toEqual({ inserted: 4, skipped: 1, duplicates: 2, queued: 1, no_pay: 1 });
    expect((await one<{ n: number }>("select count(*)::int n from market.local_queue where queue = 'market_normalize'")).n).toBe(1);
    expect(await one("select status, excluded_reason from market.postings p join market.raw_postings r on r.id = p.raw_id where r.source_id = 's4'")).toEqual({
      status: "excluded",
      excluded_reason: "senza_ral",
    });
  });
});

describe("budget", () => {
  it("reserves, refuses a second payment of the same call, stops over the cap", async () => {
    await q("update market.settings set value = '10' where key = 'daily_budget_eur'");
    expect((await one<{ r: string }>("select market.reserve('serp', 0.5, 'q1', null) r")).r).toBe("ok");
    expect((await one<{ r: string }>("select market.reserve('serp', 0.5, 'q1', null) r")).r).toBe("done");
    // serp share 15% of 10 € = 1.5 €
    expect((await one<{ r: string }>("select market.reserve('serp', 1.2, 'q2', null) r")).r).toBe("over");
    await q("select market.settle('serp', 'q1', 0.2, 1)");
    expect(Number((await one<{ s: string }>("select market.spent_today('serp') s")).s)).toBeCloseTo(0.2);
  });
});

describe("runs", () => {
  it("are idempotent by key", async () => {
    const { a } = await one<{ a: number }>("select market.start_run('collect', 'serp', 'k1') a");
    expect(a).toBeGreaterThan(0);
    await q("select market.finish_run($1, 'ok', '{\"read\": 3, \"inserted\": 2}')", [a]);
    expect((await one<{ b: number | null }>("select market.start_run('collect', 'serp', 'k1') b")).b).toBeNull();
    const { c } = await one<{ c: number }>("select market.start_run('collect', 'serp', 'k2') c");
    await q("select market.finish_run($1, 'ok', '{\"read\": 0}')", [c]);
    expect((await one<{ status: string }>("select status from market.runs where id = $1", [c])).status).toBe("zero");
  });
});

describe("benchmarks", () => {
  beforeAll(async () => {
    // 22 Java ads from 8 companies in Milan, L5; 20 L6 ads paid less (levels out of order)
    for (let i = 0; i < 22; i++) await ad({ ral: 30_000 + i * 1000, company: `Co${i % 8}` });
    for (let i = 0; i < 20; i++) await ad({ ral: 25_000 + i * 200, company: `Co${i % 8}`, level: "L6", seniority: "senior" });
  }, 60_000);

  it("publishes cells from 20 observations, with percentiles", async () => {
    await q("select market.compute_benchmarks()");
    const b = await one<Record<string, number | boolean | string>>("select * from market.benchmarks where cell_key = 'r=java-developer|f=*|l=*|s=*|a=italia|z=*|t=*'");
    expect(b.published).toBe(true);
    expect(b.n_postings).toBe(42);
    expect(b.n_internal).toBe(0);
    expect(Number(b.p50)).toBeGreaterThan(25_000);
    const l5 = await one<Record<string, number>>("select * from market.benchmarks where cell_key = 'r=java-developer|f=*|l=L5|s=*|a=italia|z=*|t=*'");
    expect(l5.p10).toBe(32_100);
    expect(l5.p50).toBe(40_500);
    const prov = await one<{ published: boolean; area: string }>("select published, area from market.benchmarks where cell_key = 'r=java-developer|f=*|l=*|s=*|a=provincia:MI|z=*|t=*'");
    expect(prov).toEqual({ published: true, area: "MI" });
  });

  it("raises an alert when a higher level is paid less", async () => {
    const a = await q("select cell_key from market.quality_alerts where kind = 'livelli_fuori_ordine' and active");
    expect(a.map((r) => r.cell_key)).toContain("r=java-developer|f=*|l=L6|s=*|a=italia|z=*|t=*");
    const s = await q("select cell_key from market.quality_alerts where kind = 'seniority_fuori_ordine' and active");
    expect(s.length).toBeGreaterThan(0);
  });

  it("uses customer pay only with 5 distinct companies (k-anonymity)", async () => {
    const insert = (companies: number) =>
      q(
        `insert into market.internal_salaries (row_hash, company_hash, role_title, role_key, role_id, family, level, ral, province, region)
         select 'k' || $1 || '-' || g, 'c' || (g % $1::int), 'Sviluppatore Java', 'java sviluppator', 'java-developer', 'IT', 'L5', 45000, 'MI', 'Lombardia'
         from generate_series(1, 10) g`,
        [companies],
      );
    await insert(3);
    await q("select market.compute_benchmarks()");
    let b = await one<{ n_internal: number; n_postings: number }>("select n_internal, n_postings from market.benchmarks where cell_key = 'r=java-developer|f=*|l=*|s=*|a=italia|z=*|t=*'");
    expect(b).toEqual({ n_internal: 0, n_postings: 42 });
    await q("delete from market.internal_salaries");
    await insert(5);
    await q("select market.compute_benchmarks()");
    b = await one("select n_internal, n_postings from market.benchmarks where cell_key = 'r=java-developer|f=*|l=*|s=*|a=italia|z=*|t=*'");
    expect(b).toEqual({ n_internal: 10, n_postings: 42 });
    await q("delete from market.internal_salaries");
  });

  it("flags the median below the CCNL minimum", async () => {
    for (let i = 0; i < 20; i++) await ad({ role: "it-support", ral: 18_000, company: `Help${i % 4}`, level: "L3", ccnlMin: 20_000 });
    await q("select market.compute_benchmarks()");
    const b = await one<{ ccnl_premium_pct: string }>("select ccnl_premium_pct from market.benchmarks where cell_key = 'r=it-support|f=*|l=*|s=*|a=italia|z=*|t=*'");
    expect(Number(b.ccnl_premium_pct)).toBe(-10);
    expect((await q("select 1 from market.quality_alerts where kind = 'mediana_sotto_minimo' and active and cell_key like 'r=it-support|%'")).length).toBeGreaterThan(0);
  });

  it("never overwrites a manual correction", async () => {
    const id = await ad({ ral: 50_000, company: "Manual" });
    await q("update market.postings set manual_override = true, ral_mid = 51000, override = '{\"ral_mid\": 51000}' where raw_id = $1", [id]);
    const { saved } = await one<{ saved: boolean }>("select market.save_posting($1, '{\"status\": \"ok\", \"ral_mid\": 10}'::jsonb) saved", [id]);
    expect(saved).toBe(false);
    expect((await one<{ ral_mid: number }>("select ral_mid from market.postings where raw_id = $1", [id])).ral_mid).toBe(51_000);
  });

  it("removes a company's ads from the benchmarks with a flag", async () => {
    const before = await one<{ n: number }>("select count(*)::int n from market.observations where company = 'co0'");
    expect(before.n).toBeGreaterThan(0);
    await q("insert into market.removals (kind, value, reason) values ('company', 'co0', 'richiesta azienda')");
    await q("select market.apply_removals()");
    expect((await one<{ n: number }>("select count(*)::int n from market.observations where company = 'co0'")).n).toBe(0);
    expect((await one<{ n: number }>("select count(*)::int n from market.raw_postings where company_key = 'co0' and removed")).n).toBe(before.n);
    await q("update market.removals set active = false");
    await q("select market.apply_removals()");
    expect((await one<{ n: number }>("select count(*)::int n from market.observations where company = 'co0'")).n).toBe(before.n);
  });

  it("copies only published cells to the cache", async () => {
    await q("select market.compute_benchmarks()");
    const n = (await one<{ n: number }>("select market.publish_cache() n")).n;
    const pub = (await one<{ n: number }>("select count(*)::int n from market.benchmarks where published")).n;
    expect(n).toBe(pub);
    const row = await one<{ role_name: string }>("select role_name from public.benchmarks_cache where cell_key = 'r=java-developer|f=*|l=*|s=*|a=italia|z=*|t=*'");
    expect(row.role_name).toBe("Sviluppatore Java");
  });

  it("the nightly job runs once a day", async () => {
    await q("select market.nightly()");
    const again = await one<{ r: { skipped?: boolean } }>("select market.nightly() r");
    expect(again.r.skipped).toBe(true);
  });
});

describe("benchmark_export", () => {
  it("exports only consenting real companies, hashed, without names", async () => {
    const employees = [
      { name: "Mario Rossi", role: "Sviluppatore Java", level: "C3", ccnl: "Metalmeccanico", baseSalaryFte: 38000 },
      { name: "Anna Bianchi", role: "Data Analyst", level: "B1", ccnl: "Metalmeccanico", baseSalaryFte: 42000.5 },
      { name: "Senza Ruolo", role: "", baseSalaryFte: 30000 },
    ];
    await q(`insert into public.tenants (id, name, plan) values ('t1', 'Consenso', 'free'), ('t2', 'No consenso', 'free'), ('t3', 'Test', 'test')`);
    await q(`update public.tenants set benchmark_consent = true where id in ('t1', 't3')`);
    for (const t of ["t1", "t2", "t3"]) {
      await q(`insert into public.app_data (tenant, collection, id, data) values ($1, 'payAnalyses', 'a1', $2::jsonb)`, [
        t,
        JSON.stringify({ createdAt: "2026-11-01T10:00:00Z", snapshot: { employees } }),
      ]);
      await q(`insert into public.app_data (tenant, collection, id, data) values ($1, 'settings', 'org', $2::jsonb)`, [
        t,
        JSON.stringify({ sector: "Metalmeccanico", profile: { region: "Lombardia", city: "Bergamo", employees: 120 } }),
      ]);
    }
    await q(`insert into public.app_data (tenant, collection, id, data) values ('t1', 'roleWeights', 'r-java', $1::jsonb)`, [
      JSON.stringify({ role: "Sviluppatore Java", confirmed: true, scores: { competenze: 6, responsabilita: 4, impegno: 5, condizioni: 2 } }),
    ]);
    // an older file of the same company is ignored
    await q(`insert into public.app_data (tenant, collection, id, data) values ('t1', 'payAnalyses', 'old', $1::jsonb)`, [
      JSON.stringify({ createdAt: "2025-01-01T10:00:00Z", snapshot: { employees } }),
    ]);

    const rows = await q<Record<string, unknown>>("select * from public.benchmark_export order by role_title");
    expect(rows).toHaveLength(2);
    expect(Object.keys(rows[0]!)).not.toContain("name");
    expect(JSON.stringify(rows)).not.toMatch(/Mario|Anna|t1|Consenso/);
    expect(rows[1]).toMatchObject({ role_title: "Sviluppatore Java", points: 46, ral: 38000, province: "BG", region: "Lombardia", ateco_section: "C", size_band: "media", year: 2026 });
    expect(rows[0]).toMatchObject({ role_title: "Data Analyst", points: null, ral: 42001 });
    expect(rows[0]!.company_hash).toBe(rows[1]!.company_hash);
    expect(String(rows[0]!.row_hash)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("propose_roles", () => {
  it("proposes a customer title present in 3 companies", async () => {
    await q(`insert into market.internal_salaries (row_hash, company_hash, role_title, role_key, family, ral)
             select 'p' || g, 'c' || g, 'Tecnico SCADA', 'scada tecnic', 'Engineering', 35000 from generate_series(1, 3) g`);
    const r = await one<{ r: { proposed: number } }>("select market.propose_roles() r");
    expect(r.r.proposed).toBe(1);
    expect(await one("select s.status, s.proposed_reason from market.search_roles s where s.role_id = 'p-tecnico-scada'")).toEqual({
      status: "proposto",
      proposed_reason: "Presente nei dati di 3 aziende clienti",
    });
    expect((await one<{ r: { proposed: number } }>("select market.propose_roles() r")).r.proposed).toBe(0);
  });
});
