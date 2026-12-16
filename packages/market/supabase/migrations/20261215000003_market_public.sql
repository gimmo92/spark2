-- The only two contact points with the app: the export view of the customers' pay (anonymised, only
-- companies with benchmark_consent) and the cache of published benchmarks (the only table the app
-- reads). Plus runs bookkeeping and the nightly job. Needs a multi-tenant Spark database (tenants).

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- consent of the company to the aggregated use of its pay data (off until given)
alter table public.tenants add column if not exists benchmark_consent boolean not null default false;

-- Customers' pay: latest payroll file of each consenting company (staff uploads and test companies out),
-- full-time base pay. No names, tax codes, employee or company ids: only salted hashes, to deduplicate.
create or replace view public.benchmark_export with (security_barrier = true) as
with latest as (
  select distinct on (a.tenant) a.tenant, a.id, a.data
  from public.app_data a
  join public.tenants t on t.id = a.tenant
  where a.collection = 'payAnalyses'
    and t.benchmark_consent
    and t.plan <> 'test'
    and coalesce((a.data ->> 'byStaff')::boolean, false) = false
  order by a.tenant, a.data ->> 'createdAt' desc
),
org as (
  select tenant, data from public.app_data where collection = 'settings' and id = 'org'
),
weights as (
  select tenant, lower(trim(data ->> 'role')) as role_l, data -> 'scores' as s
  from public.app_data where collection = 'roleWeights' and coalesce((data ->> 'confirmed')::boolean, false)
)
select
  encode(extensions.hmac(l.tenant || ':' || l.id || ':' || e.ord::text, market.salt(), 'sha256'), 'hex') as row_hash,
  encode(extensions.hmac(l.tenant, market.salt(), 'sha256'), 'hex')                                     as company_hash,
  trim(e.v ->> 'role')                                                                                    as role_title,
  case when w.s is not null then round((
      coalesce((w.s ->> 'competenze')::numeric, 1) * 30 + coalesce((w.s ->> 'responsabilita')::numeric, 1) * 40 +
      coalesce((w.s ->> 'impegno')::numeric, 1) * 20 + coalesce((w.s ->> 'condizioni')::numeric, 1) * 10) / 10)::int
  end                                                                                                     as points,
  nullif(trim(e.v ->> 'ccnl'), '')                                                                        as ccnl,
  nullif(trim(e.v ->> 'level'), '')                                                                       as ccnl_level,
  round((e.v ->> 'baseSalaryFte')::numeric)::int                                                          as ral,
  pr.sigla                                                                                                as province,
  coalesce(nullif(o.data #>> '{profile,region}', ''), pr.region)                                          as region,
  sa.section                                                                                              as ateco_section,
  coalesce(nullif(o.data #>> '{profile,size}', ''), market.size_band(nullif(o.data #>> '{profile,employees}', '')::numeric)) as size_band,
  extract(year from (l.data ->> 'createdAt')::timestamptz)::int                                           as year
from latest l
cross join lateral jsonb_array_elements(l.data -> 'snapshot' -> 'employees') with ordinality as e(v, ord)
left join org o on o.tenant = l.tenant
left join market.provinces pr on lower(pr.name) = lower(trim(o.data #>> '{profile,city}'))
left join market.sector_ateco sa on sa.sector = o.data ->> 'sector'
left join weights w on w.tenant = l.tenant and w.role_l = lower(trim(e.v ->> 'role'))
where nullif(trim(e.v ->> 'role'), '') is not null
  and (e.v ->> 'baseSalaryFte') ~ '^[0-9]+(\.[0-9]+)?$'
  and (e.v ->> 'baseSalaryFte')::numeric between 8000 and 1000000;

-- Published benchmarks only (aggregates above the thresholds): the app reads this table, nothing else.
create table if not exists public.benchmarks_cache (
  cell_key          text primary key,
  role_id           text,
  role_name         text,
  family            text,
  level             text,
  seniority         text,
  area_type         text not null,
  area              text not null,
  size_band         text,
  ateco_section     text,
  p10 int, p25 int, p50 int, p75 int, p90 int, mean int,
  n_observations    int not null,
  n_companies       int not null,
  sources           text[] not null,
  latest_at         timestamptz,
  confidence        text,
  ccnl_premium_pct  numeric,
  correction_factor numeric,
  computed_at       timestamptz not null
);
alter table public.benchmarks_cache enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on public.benchmark_export from anon, authenticated';
    execute 'revoke all on public.benchmarks_cache from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select on public.benchmark_export to service_role';
    execute 'grant select on public.benchmarks_cache to service_role';
  end if;
end $$;
revoke all on public.benchmark_export from public;

create or replace function market.publish_cache() returns int language plpgsql as $$
declare n int;
begin
  delete from public.benchmarks_cache;
  insert into public.benchmarks_cache
  select b.cell_key, b.role_id, r.name, coalesce(b.family, r.family), b.level, b.seniority, b.area_type, b.area, b.size_band,
    b.ateco_section, b.p10, b.p25, b.p50, b.p75, b.p90, b.mean, b.n_postings + b.n_internal, b.n_companies, b.sources,
    b.latest_at, b.confidence, b.ccnl_premium_pct, b.correction_factor, b.computed_at
  from market.benchmarks b left join market.roles r on r.id = b.role_id
  where b.published;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------- runs

-- A job starts: null when the same key already ran fine (idempotent restarts), else the run id.
create or replace function market.start_run(j text, src text, ikey text, m jsonb default '{}') returns bigint language plpgsql as $$
declare rid bigint; st text;
begin
  if ikey is not null then
    select id, status into rid, st from market.runs where idempotency_key = ikey;
    if rid is not null then
      if st in ('ok', 'zero', 'skipped') then return null; end if;
      -- failed or interrupted before: run it again under the same key
      update market.runs set status = 'running', started_at = now(), finished_at = null, errors = '[]', notified_at = null where id = rid;
      return rid;
    end if;
  end if;
  insert into market.runs (job, source, idempotency_key, meta) values (j, src, ikey, m) returning id into rid;
  return rid;
end $$;

-- A job ends: counts {read, inserted, skipped, errors}. Zero rows read = status "zero" (alert e-mail).
create or replace function market.finish_run(rid bigint, st text, counts jsonb, errs jsonb default '[]', m jsonb default '{}')
returns void language sql as $$
  update market.runs set
    status = case when st = 'ok' and coalesce((counts ->> 'read')::int, 0) = 0 and not coalesce((m ->> 'zero_ok')::boolean, false) then 'zero' else st end,
    finished_at = now(),
    rows_read = coalesce((counts ->> 'read')::int, 0),
    rows_inserted = coalesce((counts ->> 'inserted')::int, 0),
    rows_skipped = coalesce((counts ->> 'skipped')::int, 0),
    rows_error = coalesce((counts ->> 'errors')::int, jsonb_array_length(errs)),
    errors = errs,
    meta = meta || m,
    cost_eur = (select coalesce(sum(cost_eur), 0) from market.cost_ledger where run_id = rid)
  where id = rid
$$;

-- Nightly, after collection and normalisation: removals, benchmarks, alerts, cache.
create or replace function market.nightly() returns jsonb language plpgsql as $$
declare rid bigint; res jsonb; removed int; cached int;
begin
  rid := market.start_run('benchmarks', null, 'benchmarks:' || (now() at time zone 'Europe/Rome')::date);
  if rid is null then return jsonb_build_object('skipped', true); end if;
  begin
    removed := market.apply_removals();
    res := market.compute_benchmarks();
    cached := market.publish_cache();
    perform market.finish_run(rid, 'ok', jsonb_build_object('read', (res ->> 'cells')::int, 'inserted', cached),
      '[]', res || jsonb_build_object('removed', removed, 'zero_ok', true));
  exception when others then
    perform market.finish_run(rid, 'error', '{}', jsonb_build_array(sqlerrm));
  end;
  return res;
end $$;
