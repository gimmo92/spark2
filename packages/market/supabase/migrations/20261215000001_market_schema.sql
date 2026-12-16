-- Market pay engine: schema `market` (job ads + anonymised customer pay -> benchmarks).
-- Never exposed to the app's clients: no grants to anon / authenticated, the schema is not in the
-- Data API's exposed schemas, only the Edge Functions (service role / direct DB connection) use it.
-- Runs on a plain Postgres too (tests: PGlite): pgmq and Vault are used only when present.

create schema if not exists market;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema market from anon, authenticated';
    execute 'alter default privileges in schema market revoke all on tables from anon, authenticated';
    execute 'alter default privileges in schema market revoke all on functions from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant usage on schema market to service_role';
    execute 'alter default privileges in schema market grant all on tables to service_role';
    execute 'alter default privileges in schema market grant all on sequences to service_role';
    execute 'alter default privileges in schema market grant execute on functions to service_role';
  end if;
end $$;
revoke all on schema market from public;

-- ---------------------------------------------------------------- settings

create table market.settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into market.settings (key, value) values
  ('environment', '"beta"'),                       -- "prod": TheirStack trial data is left out of every benchmark
  ('daily_budget_eur', '20'),                      -- hard cap of the day (Europe/Rome), all providers together
  ('budget_shares', '{"anthropic": 0.5, "serp": 0.15, "theirstack": 0.2, "apify": 0.15}'),
  ('prices', '{"usdToEur": 0.92, "serpUsdPerSearch": 0.015, "theirstackUsdPerCredit": 0.01}'),
  ('theirstack_only_with_salary', 'true'),
  ('collect_max_pages', '2'),                      -- pages per role, source and night
  ('normalize_batch_size', '300'),
  ('min_observations', '20'),                      -- a benchmark is published from 20 observations
  ('min_internal_companies', '5'),                 -- k-anonymity of the cells with customer data
  ('history_months', '18'),                        -- ads older than this don't count
  ('alert_range_ratio', '3');                      -- p90 / p10 above this = "range anomalo"

create or replace function market.setting(k text) returns jsonb language sql stable as
$$ select value from market.settings where key = k $$;
create or replace function market.setting_num(k text) returns numeric language sql stable as
$$ select (value #>> '{}')::numeric from market.settings where key = k $$;

-- ---------------------------------------------------------------- geography and sectors

create table market.regions (name text primary key, macro text not null);
insert into market.regions (name, macro) values
  ('Piemonte', 'nord-ovest'), ('Valle d''Aosta', 'nord-ovest'), ('Liguria', 'nord-ovest'), ('Lombardia', 'nord-ovest'),
  ('Trentino-Alto Adige', 'nord-est'), ('Veneto', 'nord-est'), ('Friuli-Venezia Giulia', 'nord-est'), ('Emilia-Romagna', 'nord-est'),
  ('Toscana', 'centro'), ('Umbria', 'centro'), ('Marche', 'centro'), ('Lazio', 'centro'),
  ('Abruzzo', 'sud-isole'), ('Molise', 'sud-isole'), ('Campania', 'sud-isole'), ('Puglia', 'sud-isole'), ('Basilicata', 'sud-isole'),
  ('Calabria', 'sud-isole'), ('Sicilia', 'sud-isole'), ('Sardegna', 'sud-isole');

create table market.provinces (sigla text primary key, name text not null, region text not null references market.regions(name));
insert into market.provinces (sigla, name, region) values
  ('TO','Torino','Piemonte'),('VC','Vercelli','Piemonte'),('NO','Novara','Piemonte'),('CN','Cuneo','Piemonte'),('AT','Asti','Piemonte'),
  ('AL','Alessandria','Piemonte'),('BI','Biella','Piemonte'),('VB','Verbano-Cusio-Ossola','Piemonte'),('AO','Aosta','Valle d''Aosta'),
  ('VA','Varese','Lombardia'),('CO','Como','Lombardia'),('SO','Sondrio','Lombardia'),('MI','Milano','Lombardia'),('BG','Bergamo','Lombardia'),
  ('BS','Brescia','Lombardia'),('PV','Pavia','Lombardia'),('CR','Cremona','Lombardia'),('MN','Mantova','Lombardia'),('LC','Lecco','Lombardia'),
  ('LO','Lodi','Lombardia'),('MB','Monza e Brianza','Lombardia'),('BZ','Bolzano','Trentino-Alto Adige'),('TN','Trento','Trentino-Alto Adige'),
  ('VR','Verona','Veneto'),('VI','Vicenza','Veneto'),('BL','Belluno','Veneto'),('TV','Treviso','Veneto'),('VE','Venezia','Veneto'),
  ('PD','Padova','Veneto'),('RO','Rovigo','Veneto'),('UD','Udine','Friuli-Venezia Giulia'),('GO','Gorizia','Friuli-Venezia Giulia'),
  ('TS','Trieste','Friuli-Venezia Giulia'),('PN','Pordenone','Friuli-Venezia Giulia'),('IM','Imperia','Liguria'),('SV','Savona','Liguria'),
  ('GE','Genova','Liguria'),('SP','La Spezia','Liguria'),('PC','Piacenza','Emilia-Romagna'),('PR','Parma','Emilia-Romagna'),
  ('RE','Reggio Emilia','Emilia-Romagna'),('MO','Modena','Emilia-Romagna'),('BO','Bologna','Emilia-Romagna'),('FE','Ferrara','Emilia-Romagna'),
  ('RA','Ravenna','Emilia-Romagna'),('FC','Forlì-Cesena','Emilia-Romagna'),('RN','Rimini','Emilia-Romagna'),('MS','Massa-Carrara','Toscana'),
  ('LU','Lucca','Toscana'),('PT','Pistoia','Toscana'),('FI','Firenze','Toscana'),('LI','Livorno','Toscana'),('PI','Pisa','Toscana'),
  ('AR','Arezzo','Toscana'),('SI','Siena','Toscana'),('GR','Grosseto','Toscana'),('PO','Prato','Toscana'),('PG','Perugia','Umbria'),
  ('TR','Terni','Umbria'),('PU','Pesaro e Urbino','Marche'),('AN','Ancona','Marche'),('MC','Macerata','Marche'),('AP','Ascoli Piceno','Marche'),
  ('FM','Fermo','Marche'),('VT','Viterbo','Lazio'),('RI','Rieti','Lazio'),('RM','Roma','Lazio'),('LT','Latina','Lazio'),('FR','Frosinone','Lazio'),
  ('AQ','L''Aquila','Abruzzo'),('TE','Teramo','Abruzzo'),('PE','Pescara','Abruzzo'),('CH','Chieti','Abruzzo'),('CB','Campobasso','Molise'),
  ('IS','Isernia','Molise'),('CE','Caserta','Campania'),('BN','Benevento','Campania'),('NA','Napoli','Campania'),('AV','Avellino','Campania'),
  ('SA','Salerno','Campania'),('FG','Foggia','Puglia'),('BA','Bari','Puglia'),('TA','Taranto','Puglia'),('BR','Brindisi','Puglia'),
  ('LE','Lecce','Puglia'),('BT','Barletta-Andria-Trani','Puglia'),('PZ','Potenza','Basilicata'),('MT','Matera','Basilicata'),
  ('CS','Cosenza','Calabria'),('CZ','Catanzaro','Calabria'),('RC','Reggio Calabria','Calabria'),('KR','Crotone','Calabria'),
  ('VV','Vibo Valentia','Calabria'),('TP','Trapani','Sicilia'),('PA','Palermo','Sicilia'),('ME','Messina','Sicilia'),('AG','Agrigento','Sicilia'),
  ('CL','Caltanissetta','Sicilia'),('EN','Enna','Sicilia'),('CT','Catania','Sicilia'),('RG','Ragusa','Sicilia'),('SR','Siracusa','Sicilia'),
  ('SS','Sassari','Sardegna'),('NU','Nuoro','Sardegna'),('CA','Cagliari','Sardegna'),('OR','Oristano','Sardegna'),('SU','Sud Sardegna','Sardegna');

-- ATECO 2025 sections (same labels as the INPS tables of the Benchmarks page)
create table market.ateco_sections (code text primary key, label text not null);
insert into market.ateco_sections (code, label) values
  ('A','Agricoltura, silvicoltura e pesca'),('B','Attività estrattive'),('C','Attività manifatturiere'),
  ('D','Fornitura di energia elettrica, gas, vapore e aria condizionata'),('E','Fornitura di acqua, reti fognarie, rifiuti e risanamento'),
  ('F','Costruzioni'),('G','Commercio all''ingrosso e al dettaglio'),('H','Trasporto e magazzinaggio'),
  ('I','Attività dei servizi di alloggio e di ristorazione'),('J','Attività editoriali, trasmissioni e contenuti'),
  ('K','Telecomunicazioni, programmazione e consulenza informatica'),('L','Attività finanziarie e assicurative'),
  ('M','Attività immobiliari'),('N','Attività professionali, scientifiche e tecniche'),('O','Attività amministrative e di servizi di supporto'),
  ('P','Amministrazione pubblica'),('Q','Istruzione e formazione'),('R','Sanità e assistenza sociale'),
  ('S','Attività artistiche, sportive e di divertimento'),('T','Altre attività di servizi');

-- Spark's company sectors (La mia azienda) -> ATECO section, for the customer data
create table market.sector_ateco (sector text primary key, section text not null references market.ateco_sections(code));
insert into market.sector_ateco (sector, section) values
  ('Manifatturiero','C'),('Metalmeccanico','C'),('Chimico e farmaceutico','C'),('Alimentare','C'),('Moda e tessile','C'),('Edilizia','F'),
  ('Energia e utility','D'),('Commercio e retail','G'),('Logistica e trasporti','H'),('Tecnologia e software','K'),('Telecomunicazioni','K'),
  ('Banche e finanza','L'),('Assicurazioni','L'),('Servizi professionali e consulenza','N'),('Sanità','R'),('Turismo e ristorazione','I'),
  ('Istruzione e formazione','Q'),('Non profit','T');

create or replace function market.size_band(employees numeric) returns text language sql immutable as
$$ select case when employees is null then null when employees < 10 then 'micro' when employees < 50 then 'piccola'
                when employees < 250 then 'media' else 'grande' end $$;

-- ---------------------------------------------------------------- roles

-- The role taxonomy of the market (Spark has no central list: job titles are free text per company).
create table market.roles (
  id          text primary key,
  name        text not null,
  family      text not null,
  aliases     text[] not null default '{}',
  merged_into text references market.roles(id),
  created_at  timestamptz not null default now()
);

create table market.search_roles (
  id                 bigint generated always as identity primary key,
  role_id            text not null references market.roles(id),
  status             text not null default 'proposto' check (status in ('attivo', 'in_pausa', 'proposto', 'archiviato')),
  priority           text not null default 'media' check (priority in ('alta', 'media', 'bassa')),
  synonyms           text[] not null default '{}',
  exclude            text[] not null default '{}',
  -- per source: { "enabled": bool, "queries": [...] } (serp), { "actor": "...", "input": {...} } (apify)
  sources            jsonb not null default '{"theirstack": {"enabled": true}, "serp": {"enabled": true, "queries": []}, "apify": {"enabled": false}}',
  areas              text[] not null default '{Italia}',
  target_obs         int not null default 30,
  proposed_reason    text,
  priority_suggested text,
  -- last day collected per source (incremental collection)
  cursors            jsonb not null default '{}',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index search_roles_one_per_role on market.search_roles (role_id) where status <> 'archiviato';

-- ---------------------------------------------------------------- runs, costs, audit

create table market.sources (
  id     text primary key,
  name   text not null,
  -- data obtained during a free trial: never used in production benchmarks
  trial  boolean not null default false,
  active boolean not null default true,
  note   text
);
insert into market.sources (id, name) values ('theirstack', 'TheirStack'), ('serp', 'SerpApi (Google Jobs)'), ('apify', 'Apify');

create table market.runs (
  id              bigint generated always as identity primary key,
  job             text not null,
  source          text,
  idempotency_key text unique,
  status          text not null default 'running' check (status in ('running', 'ok', 'error', 'zero', 'budget', 'skipped')),
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  rows_read       int not null default 0,
  rows_inserted   int not null default 0,
  rows_skipped    int not null default 0,
  rows_error      int not null default 0,
  errors          jsonb not null default '[]',
  cost_eur        numeric(12, 4) not null default 0,
  meta            jsonb not null default '{}',
  notified_at     timestamptz
);
create index runs_started on market.runs (started_at desc);

create table market.cost_ledger (
  id             bigint generated always as identity primary key,
  run_id         bigint references market.runs(id),
  search_role_id bigint references market.search_roles(id),
  day            date not null default (now() at time zone 'Europe/Rome')::date,
  provider       text not null check (provider in ('anthropic', 'serp', 'theirstack', 'apify', 'enrichment')),
  units          numeric,
  cost_eur       numeric(12, 4) not null,
  estimated      boolean not null default true,
  -- one paid call = one ref: a job that restarts finds the ref and doesn't pay twice
  ref            text not null,
  created_at     timestamptz not null default now(),
  unique (provider, ref)
);
create index cost_ledger_day on market.cost_ledger (day, provider);

create table market.audit_log (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  actor     text not null,
  action    text not null,
  entity    text not null,
  entity_id text,
  before    jsonb,
  after     jsonb
);
create index audit_log_entity on market.audit_log (entity, entity_id);

-- Spent today (Europe/Rome) by a provider, or by all when null.
create or replace function market.spent_today(p text default null) returns numeric language sql stable as $$
  select coalesce(sum(cost_eur), 0) from market.cost_ledger
  where day = (now() at time zone 'Europe/Rome')::date and (p is null or provider = p)
$$;

-- Daily cap of a provider: its share of the daily budget.
create or replace function market.provider_cap(p text) returns numeric language sql stable as $$
  select market.setting_num('daily_budget_eur') * coalesce((market.setting('budget_shares') ->> p)::numeric, 0)
$$;

-- Before a paid call: 'ok' = reserved (call it), 'done' = this exact call was already paid (skip it),
-- 'over' = the budget of the day is used up (stop and record it in the run).
create or replace function market.reserve(p text, est numeric, call_ref text, run bigint, search_role bigint default null)
returns text language plpgsql as $$
begin
  if exists (select 1 from market.cost_ledger where provider = p and ref = call_ref) then return 'done'; end if;
  if market.spent_today(p) + est > market.provider_cap(p) or market.spent_today() + est > market.setting_num('daily_budget_eur') then
    return 'over';
  end if;
  insert into market.cost_ledger (run_id, search_role_id, provider, cost_eur, ref) values (run, search_role, p, est, call_ref)
  on conflict (provider, ref) do nothing;
  return 'ok';
end $$;

-- After the call: the real cost (or 0 when the call failed before costing anything).
create or replace function market.settle(p text, call_ref text, real_eur numeric, n numeric default null) returns void language sql as $$
  update market.cost_ledger set cost_eur = real_eur, units = coalesce(n, units), estimated = false where provider = p and ref = call_ref
$$;

-- ---------------------------------------------------------------- queues

-- Fallback queue for databases without pgmq (tests, local); in Supabase `market.enqueue` uses pgmq.
create table market.local_queue (
  msg_id     bigint generated always as identity primary key,
  queue      text not null,
  message    jsonb not null,
  enqueued_at timestamptz not null default now()
);

create or replace function market.enqueue(q text, msg jsonb) returns void language plpgsql as $$
begin
  if to_regnamespace('pgmq') is not null then
    execute 'select pgmq.send($1, $2)' using q, msg;
  else
    insert into market.local_queue (queue, message) values (q, msg);
  end if;
end $$;

-- ---------------------------------------------------------------- companies

create table market.companies (
  id              bigint generated always as identity primary key,
  key             text not null unique,            -- name without legal form (companyKey)
  name            text not null,
  vat             text,
  domain          text,
  ateco           text,
  ateco_section   text references market.ateco_sections(code),
  employees       int,
  revenue_eur     numeric,
  province        text references market.provinces(sigla),
  is_group        boolean,
  is_agency       boolean,
  size_band       text generated always as (market.size_band(employees)) stored,
  source          text,                            -- who gave the data (theirstack, the enrichment provider…)
  fetched_at      timestamptz,
  enrich_tried_at timestamptz,
  ccnl_probable   text,                            -- always shown as "probabile"
  ccnl_confidence numeric,
  ccnl_reason     text,
  ccnl_checked_at timestamptz,
  removed         boolean not null default false,
  removed_reason  text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------- raw ads

create table market.raw_postings (
  id             bigint generated always as identity primary key,
  source         text not null references market.sources(id),
  source_id      text not null,
  url            text,
  title          text not null,
  company        text,
  company_key    text,
  location       text,
  published_at   timestamptz,
  collected_at   timestamptz not null default now(),
  payload        jsonb not null,                   -- as it came: never shown to customers or exported
  content_hash   text not null,
  dedup_key      text not null,
  loose_key      text not null,
  duplicate_of   bigint references market.raw_postings(id),
  pay_signal     boolean not null,
  run_id         bigint references market.runs(id),
  search_role_id bigint references market.search_roles(id),
  is_trial       boolean not null default false,
  removed        boolean not null default false,
  removed_reason text,
  unique (source, source_id)
);
create index raw_dedup on market.raw_postings (dedup_key);
create index raw_loose on market.raw_postings (loose_key, published_at);
create index raw_role on market.raw_postings (search_role_id, collected_at desc);

-- Removal requests (a source, a company, a website or one ad): rows are flagged, never deleted.
create table market.removals (
  id           bigint generated always as identity primary key,
  kind         text not null check (kind in ('source', 'company', 'domain', 'url')),
  value        text not null,
  reason       text,
  requested_by text,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create or replace function market.removal_reason(r market.raw_postings) returns text language sql stable as $$
  select m.kind || ': ' || coalesce(m.reason, m.value) from market.removals m
  where m.active and (
    (m.kind = 'source' and m.value = r.source) or
    (m.kind = 'company' and m.value = r.company_key) or
    (m.kind = 'domain' and r.url ilike '%://' || m.value || '%') or
    (m.kind = 'domain' and r.url ilike '%.' || m.value || '%') or
    (m.kind = 'url' and m.value = r.url))
  limit 1
$$;

create or replace function market.apply_removals() returns int language plpgsql as $$
declare n int;
begin
  update market.raw_postings r set removed = x.reason is not null, removed_reason = x.reason
  from (select id, market.removal_reason(r2) reason from market.raw_postings r2) x
  where x.id = r.id and (r.removed is distinct from (x.reason is not null) or r.removed_reason is distinct from x.reason);
  get diagnostics n = row_count;
  update market.companies c set removed = exists (select 1 from market.removals m where m.active and m.kind = 'company' and m.value = c.key);
  return n;
end $$;

-- ---------------------------------------------------------------- normalised ads

create table market.postings (
  raw_id           bigint primary key references market.raw_postings(id),
  status           text not null check (status in ('ok', 'excluded')),
  excluded_reason  text,
  title_orig       text,
  role_id          text references market.roles(id),
  role_proposed    text,
  family           text,
  seniority        text,
  scores           jsonb,
  points           int,
  points_min       int,
  points_max       int,
  level            text,                           -- L1…L10, null when the ad only gives a range
  level_min        text,
  level_max        text,
  level_confidence numeric,
  level_reason     text,
  ral_min          int,
  ral_max          int,
  ral_mid          int,
  months_assumed   boolean not null default false,
  pay_scope        text,
  pay_stated       jsonb,
  benefits         text[] not null default '{}',
  ccnl             text,
  ccnl_level       text,
  ccnl_min_annual  int,
  contract         text,
  company_id       bigint references market.companies(id),
  company_name     text,
  vat              text,
  is_agency        boolean not null default false,
  is_headhunter    boolean not null default false,
  province         text references market.provinces(sigla),
  region           text,
  city             text,
  work_mode        text,
  ateco_section    text references market.ateco_sections(code),
  signals          jsonb,
  skills           text[] not null default '{}',
  confidence       numeric,
  issues           text[] not null default '{}',
  company_context  boolean not null default false, -- company size / revenue were known when leveled
  model            text,
  prompt_version   text,
  cost_eur         numeric(12, 6) not null default 0,
  normalized_at    timestamptz not null default now(),
  -- corrections made by hand in "Ruoli di mercato": jobs never overwrite them, the prompt learns from them
  manual_override  boolean not null default false,
  override         jsonb,
  override_by      text,
  override_at      timestamptz,
  flagged          boolean not null default false,
  flag_note        text
);
create index postings_role on market.postings (role_id, status);
create index postings_override on market.postings (override_at desc) where manual_override;

-- Ads saved by the collectors (TS computes keys and the pay signal). New ads with a pay go to the
-- normalisation queue; without a pay they are excluded at once ("senza_ral", no model call).
create or replace function market.ingest(items jsonb, run bigint, search_role bigint, trial boolean default false)
returns jsonb language plpgsql as $$
declare
  it jsonb; new_id bigint; dup bigint; ins int := 0; skipped int := 0; dups int := 0; queued int := 0; nopay int := 0;
  pub timestamptz;
begin
  for it in select * from jsonb_array_elements(items) loop
    pub := nullif(it ->> 'published_at', '')::timestamptz;
    insert into market.raw_postings (source, source_id, url, title, company, company_key, location, published_at, payload,
      content_hash, dedup_key, loose_key, pay_signal, run_id, search_role_id, is_trial)
    values (it ->> 'source', it ->> 'source_id', it ->> 'url', it ->> 'title', it ->> 'company', nullif(it ->> 'company_key', ''),
      it ->> 'location', pub, it -> 'payload', it ->> 'content_hash', it ->> 'dedup_key', it ->> 'loose_key',
      coalesce((it ->> 'pay_signal')::boolean, false), run, search_role, trial or coalesce((select s.trial from market.sources s where s.id = it ->> 'source'), false))
    on conflict (source, source_id) do nothing
    returning id into new_id;
    if new_id is null then skipped := skipped + 1; continue; end if;
    ins := ins + 1;

    -- company known from the source (TheirStack gives size and revenue)
    if nullif(it ->> 'company_key', '') is not null then
      insert into market.companies (key, name, employees, revenue_eur, domain, is_agency, source, fetched_at)
      values (it ->> 'company_key', coalesce(it ->> 'company', it ->> 'company_key'),
        nullif(it #>> '{company_info,employees}', '')::numeric::int, nullif(it #>> '{company_info,revenue_eur}', '')::numeric,
        nullif(it #>> '{company_info,domain}', ''), (it #>> '{company_info,agency}')::boolean,
        case when it ? 'company_info' then it ->> 'source' end, case when it ? 'company_info' then now() end)
      on conflict (key) do update set
        employees = coalesce(market.companies.employees, excluded.employees),
        revenue_eur = coalesce(market.companies.revenue_eur, excluded.revenue_eur),
        domain = coalesce(market.companies.domain, excluded.domain),
        is_agency = coalesce(market.companies.is_agency, excluded.is_agency),
        source = coalesce(market.companies.source, excluded.source),
        updated_at = now();
    end if;

    -- same ad from another source or reposted: same text, or same company + city + title within 30 days
    select r.id into dup from market.raw_postings r
    where r.id <> new_id and r.duplicate_of is null and (
      r.dedup_key = it ->> 'dedup_key' or
      (r.loose_key = it ->> 'loose_key' and abs(extract(epoch from coalesce(r.published_at, r.collected_at) - coalesce(pub, now()))) < 30 * 86400))
    order by r.id limit 1;
    if dup is not null then
      update market.raw_postings set duplicate_of = dup where id = new_id;
      dups := dups + 1;
      continue;
    end if;

    update market.raw_postings r set removed = true, removed_reason = market.removal_reason(r)
    where r.id = new_id and market.removal_reason(r) is not null;

    if coalesce((it ->> 'pay_signal')::boolean, false) then
      perform market.enqueue('market_normalize', jsonb_build_object('raw_id', new_id));
      queued := queued + 1;
    else
      insert into market.postings (raw_id, status, excluded_reason, title_orig, normalized_at)
      values (new_id, 'excluded', 'senza_ral', it ->> 'title', now());
      nopay := nopay + 1;
    end if;
  end loop;
  return jsonb_build_object('inserted', ins, 'skipped', skipped, 'duplicates', dups, 'queued', queued, 'no_pay', nopay);
end $$;

-- A normalised ad (JSON with the columns of market.postings). Rows corrected by hand are left alone.
create or replace function market.save_posting(rid bigint, row_data jsonb) returns boolean language plpgsql as $$
declare r market.postings; done boolean;
begin
  if exists (select 1 from market.postings where raw_id = rid and manual_override) then return false; end if;
  r := jsonb_populate_record(null::market.postings, row_data || jsonb_build_object('raw_id', rid));
  r.normalized_at := now();
  -- keys missing from the JSON: the columns' defaults
  r.months_assumed := coalesce(r.months_assumed, false);
  r.benefits := coalesce(r.benefits, '{}');
  r.skills := coalesce(r.skills, '{}');
  r.issues := coalesce(r.issues, '{}');
  r.is_agency := coalesce(r.is_agency, false);
  r.is_headhunter := coalesce(r.is_headhunter, false);
  r.company_context := coalesce(r.company_context, false);
  r.cost_eur := coalesce(r.cost_eur, 0);
  r.manual_override := false;
  r.flagged := false;
  select c.id into r.company_id from market.companies c
  where c.key = (select company_key from market.raw_postings where id = rid)
     or (r.vat is not null and c.vat = r.vat)
  order by (c.vat = r.vat) desc nulls last limit 1;
  insert into market.postings select r.*
  on conflict (raw_id) do update set
    status = excluded.status, excluded_reason = excluded.excluded_reason, title_orig = excluded.title_orig, role_id = excluded.role_id,
    role_proposed = excluded.role_proposed, family = excluded.family, seniority = excluded.seniority, scores = excluded.scores,
    points = excluded.points, points_min = excluded.points_min, points_max = excluded.points_max, level = excluded.level,
    level_min = excluded.level_min, level_max = excluded.level_max, level_confidence = excluded.level_confidence,
    level_reason = excluded.level_reason, ral_min = excluded.ral_min, ral_max = excluded.ral_max, ral_mid = excluded.ral_mid,
    months_assumed = excluded.months_assumed, pay_scope = excluded.pay_scope, pay_stated = excluded.pay_stated,
    benefits = excluded.benefits, ccnl = excluded.ccnl, ccnl_level = excluded.ccnl_level, ccnl_min_annual = excluded.ccnl_min_annual,
    contract = excluded.contract, company_id = excluded.company_id, company_name = excluded.company_name, vat = excluded.vat,
    is_agency = excluded.is_agency, is_headhunter = excluded.is_headhunter, province = excluded.province, region = excluded.region,
    city = excluded.city, work_mode = excluded.work_mode, ateco_section = excluded.ateco_section, signals = excluded.signals,
    skills = excluded.skills, confidence = excluded.confidence, issues = excluded.issues, company_context = excluded.company_context,
    model = excluded.model, prompt_version = excluded.prompt_version, cost_eur = market.postings.cost_eur + excluded.cost_eur,
    normalized_at = excluded.normalized_at
  where not market.postings.manual_override;
  get diagnostics done = row_count;
  if r.vat is not null and r.company_id is not null then
    update market.companies set vat = coalesce(vat, r.vat) where id = r.company_id;
  end if;
  return done;
end $$;

-- ---------------------------------------------------------------- customer data (anonymised)

create table market.internal_salaries (
  row_hash        text primary key,                -- salted hash: deduplication only
  company_hash    text not null,                   -- salted hash of the company: k-anonymity only
  role_title      text not null,
  role_key        text not null,
  role_id         text references market.roles(id),
  family          text,
  points          int,                             -- job grading points confirmed by the company
  level           text,
  ccnl            text,
  ccnl_level      text,
  ccnl_min_annual int,
  ral             int not null,
  province        text references market.provinces(sigla),
  region          text,
  ateco_section   text references market.ateco_sections(code),
  size_band       text,
  year            int,
  imported_at     timestamptz not null default now()
);
create index internal_role on market.internal_salaries (role_id);

-- ---------------------------------------------------------------- Claude batches

create table market.llm_batches (
  id           text primary key,                   -- Message Batches id
  run_id       bigint references market.runs(id),
  status       text not null default 'submitted' check (status in ('submitted', 'ended', 'failed')),
  raw_ids      bigint[] not null,
  msg_ids      bigint[] not null default '{}',
  submitted_at timestamptz not null default now(),
  ended_at     timestamptz,
  cost_eur     numeric(12, 4),
  counts       jsonb
);

-- ---------------------------------------------------------------- benchmarks

create table market.benchmarks (
  cell_key             text primary key,
  role_id              text references market.roles(id),
  family               text,
  level                text,
  seniority            text,
  area_type            text not null check (area_type in ('italia', 'macro', 'regione', 'provincia')),
  area                 text not null,
  size_band            text,
  ateco_section        text,
  p10                  int,
  p25                  int,
  p50                  int,
  p75                  int,
  p90                  int,
  mean                 int,
  n_postings           int not null,
  n_internal           int not null,
  n_companies_internal int not null,
  n_companies          int not null,
  sources              text[] not null,
  latest_at            timestamptz,
  confidence           text check (confidence in ('alta', 'media', 'bassa')),
  ccnl_premium_pct     numeric,
  -- ads vs customer pay on the same role / band: computed later (market.compute_correction_factors)
  correction_factor    numeric,
  published            boolean not null,
  computed_at          timestamptz not null default now()
);
create index benchmarks_role on market.benchmarks (role_id) where published;

create table market.quality_alerts (
  id         bigint generated always as identity primary key,
  cell_key   text not null,
  kind       text not null check (kind in ('mediana_sotto_minimo', 'livelli_fuori_ordine', 'seniority_fuori_ordine', 'range_anomalo')),
  detail     jsonb,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  active     boolean not null default true,
  unique (cell_key, kind)
);

-- Salt of the hashes of the customer data: Vault secret "market_salt" (setting market.salt in tests).
create or replace function market.salt() returns text language plpgsql stable security definer as $$
declare s text;
begin
  if to_regclass('vault.decrypted_secrets') is not null then
    execute 'select decrypted_secret from vault.decrypted_secrets where name = ''market_salt''' into s;
  end if;
  s := coalesce(s, current_setting('market.salt', true));
  if s is null or length(s) < 16 then raise exception 'market_salt missing'; end if;
  return s;
end $$;
revoke all on function market.salt() from public;

-- Customer job titles mapped to the taxonomy (by name / alias, by Claude, or by hand), so each title
-- is mapped once.
create table market.title_map (
  role_key  text primary key,
  title     text not null,
  role_id   text references market.roles(id),
  source    text not null check (source in ('nome', 'ai', 'manuale')),
  mapped_at timestamptz not null default now()
);
