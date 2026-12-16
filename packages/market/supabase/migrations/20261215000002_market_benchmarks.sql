-- Benchmarks: observations (ads + customer pay), cells with percentiles, thresholds, quality alerts,
-- the weekly list of proposed roles and the figures of the admin page.

-- One observation per valid ad (its midpoint) and per customer pay.
create or replace view market.observations as
select
  'p'::text                                   as kind,
  p.raw_id::text                              as obs_id,
  coalesce(rl.merged_into, p.role_id)         as role_id,
  p.family,
  p.level,
  p.seniority,
  p.ral_mid                                   as ral,
  p.province,
  coalesce(pr.region, p.region)               as region,
  rg.macro,
  c.size_band,
  coalesce(c.ateco_section, p.ateco_section)  as ateco_section,
  p.ccnl_min_annual,
  coalesce(c.key, r.company_key, r.id::text)  as company,
  null::text                                  as company_hash,
  r.source,
  coalesce(r.published_at, r.collected_at)    as at
from market.postings p
join market.raw_postings r on r.id = p.raw_id
left join market.roles rl on rl.id = p.role_id
left join market.companies c on c.id = p.company_id
left join market.provinces pr on pr.sigla = p.province
left join market.regions rg on rg.name = coalesce(pr.region, p.region)
where p.status = 'ok'
  and p.ral_mid is not null
  and not r.removed
  and r.duplicate_of is null
  and not coalesce(c.removed, false)
  and not (r.is_trial and market.setting('environment') = '"prod"')
  and coalesce(r.published_at, r.collected_at) > now() - make_interval(months => market.setting_num('history_months')::int)
union all
select
  'i', i.row_hash, coalesce(rl.merged_into, i.role_id), i.family, i.level, null, i.ral, i.province,
  i.region, rg.macro, i.size_band, i.ateco_section, i.ccnl_min_annual, i.company_hash, i.company_hash, 'interni', i.imported_at
from market.internal_salaries i
left join market.roles rl on rl.id = i.role_id
left join market.regions rg on rg.name = i.region;

-- Recomputes every cell. Cells: (role) (role, seniority) (role, level) (family, level) (level), each in
-- Italy / macro-area / region / province, every size band or one, every sector or one. A cell is
-- published from `min_observations`; customer pay counts in a cell only with at least
-- `min_internal_companies` distinct companies (else the cell uses the ads alone).
create or replace function market.compute_benchmarks() returns jsonb language plpgsql as $$
declare
  sets text := '';
  dims text[] := array['role_id', 'role_id,seniority', 'role_id,level', 'family,level', 'level'];
  areas text[] := array['', 'macro', 'region', 'province'];
  d text; a text; s text; t text; parts text[];
  min_obs int := market.setting_num('min_observations');
  min_k int := market.setting_num('min_internal_companies');
  ratio numeric := market.setting_num('alert_range_ratio');
  q text;
  n_cells int; n_pub int;
begin
  foreach d in array dims loop
    foreach a in array areas loop
      foreach s in array array['', 'size_band'] loop
        foreach t in array array['', 'ateco_section'] loop
          parts := string_to_array(d, ',');
          if a <> '' then parts := parts || a; end if;
          if s <> '' then parts := parts || s; end if;
          if t <> '' then parts := parts || t; end if;
          sets := sets || case when sets = '' then '' else ', ' end || '(' || array_to_string(parts, ', ') || ')';
        end loop;
      end loop;
    end loop;
  end loop;

  create temp table obs on commit drop as select * from market.observations;

  q := $q$
    select
      concat_ws('|',
        'r=' || case when grouping(role_id) = 0 then role_id else '*' end,
        'f=' || case when grouping(family) = 0 then family else '*' end,
        'l=' || case when grouping(level) = 0 then level else '*' end,
        's=' || case when grouping(seniority) = 0 then seniority else '*' end,
        'a=' || case when grouping(province) = 0 then 'provincia:' || province
                     when grouping(region) = 0 then 'regione:' || region
                     when grouping(macro) = 0 then 'macro:' || macro else 'italia' end,
        'z=' || case when grouping(size_band) = 0 then size_band else '*' end,
        't=' || case when grouping(ateco_section) = 0 then ateco_section else '*' end) as cell_key,
      case when grouping(role_id) = 0 then role_id end as role_id,
      case when grouping(family) = 0 then family end as family,
      case when grouping(level) = 0 then level end as level,
      case when grouping(seniority) = 0 then seniority end as seniority,
      case when grouping(province) = 0 then 'provincia' when grouping(region) = 0 then 'regione'
           when grouping(macro) = 0 then 'macro' else 'italia' end as area_type,
      case when grouping(province) = 0 then province when grouping(region) = 0 then region
           when grouping(macro) = 0 then macro else 'Italia' end as area,
      case when grouping(size_band) = 0 then size_band end as size_band,
      case when grouping(ateco_section) = 0 then ateco_section end as ateco_section,
      percentile_cont(array[0.1, 0.25, 0.5, 0.75, 0.9]) within group (order by ral) as pct,
      avg(ral) as mean,
      count(*) filter (where kind = 'p') as n_postings,
      count(*) filter (where kind = 'i') as n_internal,
      count(distinct company_hash) filter (where kind = 'i') as n_companies_internal,
      count(distinct company) as n_companies,
      array_agg(distinct source) as sources,
      max(at) as latest_at,
      percentile_cont(0.5) within group (order by ral::numeric / nullif(ccnl_min_annual, 0) - 1) filter (where ccnl_min_annual > 0) as premium
    from %s
    group by grouping sets (%s)
    having not (
      (grouping(role_id) = 0 and role_id is null) or (grouping(family) = 0 and family is null) or
      (grouping(level) = 0 and level is null) or (grouping(seniority) = 0 and seniority is null) or
      (grouping(province) = 0 and province is null) or (grouping(region) = 0 and region is null) or
      (grouping(macro) = 0 and macro is null) or (grouping(size_band) = 0 and size_band is null) or
      (grouping(ateco_section) = 0 and ateco_section is null))
  $q$;

  execute format('create temp table cells_all on commit drop as ' || q, 'obs', sets);
  execute format('create temp table cells_ads on commit drop as ' || q, '(select * from obs where kind = ''p'') o', sets);

  delete from market.benchmarks;
  insert into market.benchmarks (cell_key, role_id, family, level, seniority, area_type, area, size_band, ateco_section,
    p10, p25, p50, p75, p90, mean, n_postings, n_internal, n_companies_internal, n_companies, sources, latest_at,
    confidence, ccnl_premium_pct, published)
  select c.cell_key, c.role_id, c.family, c.level, c.seniority, c.area_type, c.area, c.size_band, c.ateco_section,
    round(c.pct[1]), round(c.pct[2]), round(c.pct[3]), round(c.pct[4]), round(c.pct[5]), round(c.mean),
    c.n_postings, c.n_internal, c.n_companies_internal, c.n_companies, c.sources, c.latest_at,
    case when c.n_postings + c.n_internal >= 60 and cardinality(c.sources) >= 2 then 'alta'
         when c.n_postings + c.n_internal >= 30 then 'media' else 'bassa' end,
    round(c.premium::numeric * 100, 1),
    c.n_postings + c.n_internal >= min_obs
  from (
    -- customer pay only where k-anonymity holds, else the same cell from the ads alone
    select * from cells_all where n_internal = 0 or n_companies_internal >= min_k
    union all
    select b.* from cells_ads b join cells_all x using (cell_key) where x.n_internal > 0 and x.n_companies_internal < min_k
  ) c;

  -- the figure of a cell never reveals a company: no published cell made of fewer than 3 companies
  update market.benchmarks set published = false where published and n_companies < 3;

  perform market.compute_correction_factors();
  perform market.quality_check(ratio);

  select count(*), count(*) filter (where published) into n_cells, n_pub from market.benchmarks;
  return jsonb_build_object('cells', n_cells, 'published', n_pub);
end $$;

-- Ads vs customer pay on the same role / level, to correct the ads' bias. Ready, filled in later:
-- it must set market.benchmarks.correction_factor (null = no correction).
create or replace function market.compute_correction_factors() returns int language plpgsql as $$
begin
  return 0;
end $$;

create or replace function market.level_no(l text) returns int language sql immutable as
$$ select nullif(regexp_replace(coalesce(l, ''), '\D', '', 'g'), '')::int $$;
create or replace function market.seniority_no(s text) returns int language sql immutable as
$$ select array_position(array['junior', 'mid', 'senior', 'lead', 'manager', 'executive'], s) $$;

-- Quality alerts of the published cells: median below the CCNL minimum, levels or seniority out of
-- order (a higher step paid 5% less than the one below), p10–p90 range too wide or too narrow.
create or replace function market.quality_check(ratio numeric) returns void language plpgsql as $$
begin
  create temp table found_alerts (cell_key text, kind text, detail jsonb) on commit drop;

  insert into found_alerts
  select cell_key, 'mediana_sotto_minimo', jsonb_build_object('premio_pct', ccnl_premium_pct)
  from market.benchmarks where published and ccnl_premium_pct < 0;

  insert into found_alerts
  select cell_key, 'range_anomalo', jsonb_build_object('p10', p10, 'p90', p90, 'rapporto', round(p90::numeric / nullif(p10, 0), 2))
  from market.benchmarks where published and p10 > 0 and (p90::numeric / p10 > ratio or p90::numeric / p10 < 1.05);

  insert into found_alerts
  select cell_key, 'livelli_fuori_ordine', jsonb_build_object('livello', level, 'p50', p50, 'livello_sotto', prev_level, 'p50_sotto', prev_p50)
  from (
    select *, lag(p50) over w as prev_p50, lag(level) over w as prev_level, lag(market.level_no(level)) over w as prev_no
    from market.benchmarks where published and level is not null
    window w as (partition by role_id, family, seniority, area_type, area, size_band, ateco_section order by market.level_no(level))
  ) x
  where prev_p50 is not null and prev_no = market.level_no(level) - 1 and p50 < prev_p50 * 0.95;

  insert into found_alerts
  select cell_key, 'seniority_fuori_ordine', jsonb_build_object('seniority', seniority, 'p50', p50, 'seniority_sotto', prev_s, 'p50_sotto', prev_p50)
  from (
    select *, lag(p50) over w as prev_p50, lag(seniority) over w as prev_s
    from market.benchmarks where published and seniority is not null
    window w as (partition by role_id, area_type, area, size_band, ateco_section order by market.seniority_no(seniority))
  ) x
  where prev_p50 is not null and p50 < prev_p50 * 0.95;

  insert into market.quality_alerts (cell_key, kind, detail)
  select cell_key, kind, detail from found_alerts
  on conflict (cell_key, kind) do update set detail = excluded.detail, last_seen = now(), active = true;

  update market.quality_alerts q set active = false
  where q.active and not exists (select 1 from found_alerts f where f.cell_key = q.cell_key and f.kind = q.kind);
end $$;

-- ---------------------------------------------------------------- weekly priorities

-- Proposes new roles to search (status "proposto", approved by hand): customer job titles not in the
-- taxonomy present in at least 3 companies, and roles the model proposed for at least 10 ads in 30
-- days. Suggests a priority for the active roles: "alta" when under the target or very dispersed.
create or replace function market.propose_roles() returns jsonb language plpgsql as $$
declare n_new int := 0; n_prio int := 0; rec record; rid text;
begin
  for rec in
    select role_key, mode() within group (order by role_title) as title, mode() within group (order by family) as family,
           count(distinct company_hash) as companies, 'Presente nei dati di ' || count(distinct company_hash) || ' aziende clienti' as reason
    from market.internal_salaries where role_id is null group by role_key having count(distinct company_hash) >= 3
    union all
    select lower(role_proposed), mode() within group (order by role_proposed), mode() within group (order by family),
           count(*), 'Proposto dalla normalizzazione per ' || count(*) || ' annunci negli ultimi 30 giorni'
    from market.postings where role_id is null and role_proposed is not null and normalized_at > now() - interval '30 days'
    group by lower(role_proposed) having count(*) >= 10
  loop
    if exists (select 1 from market.roles r where lower(r.name) = lower(rec.title) or lower(rec.title) = any (select lower(unnest(r.aliases)))) then
      continue;
    end if;
    rid := 'p-' || left(regexp_replace(lower(rec.title), '[^a-z0-9]+', '-', 'g'), 60);
    insert into market.roles (id, name, family) values (rid, rec.title, coalesce(rec.family, 'IT')) on conflict (id) do nothing;
    insert into market.search_roles (role_id, status, synonyms, proposed_reason)
    select rid, 'proposto', array[rec.title], rec.reason
    where not exists (select 1 from market.search_roles s where s.role_id = rid);
    if found then n_new := n_new + 1; end if;
  end loop;

  update market.search_roles s set priority_suggested = x.suggested, proposed_reason = coalesce(x.reason, s.proposed_reason), updated_at = now()
  from (
    select s2.id,
      case when coalesce(b.n_postings + b.n_internal, 0) < s2.target_obs then 'alta'
           when b.p10 > 0 and b.p90::numeric / b.p10 > 2.2 then 'alta'
           else 'media' end as suggested,
      case when coalesce(b.n_postings + b.n_internal, 0) < s2.target_obs
             then 'Sotto obiettivo: ' || coalesce(b.n_postings + b.n_internal, 0) || ' osservazioni su ' || s2.target_obs
           when b.p10 > 0 and b.p90::numeric / b.p10 > 2.2 then 'Retribuzioni molto disperse (p90/p10 ' || round(b.p90::numeric / b.p10, 1) || ')'
      end as reason
    from market.search_roles s2
    left join market.benchmarks b on b.cell_key = 'r=' || s2.role_id || '|f=*|l=*|s=*|a=italia|z=*|t=*'
    where s2.status = 'attivo'
  ) x
  where x.id = s.id and s.priority_suggested is distinct from x.suggested;
  get diagnostics n_prio = row_count;
  return jsonb_build_object('proposed', n_new, 'priorities', n_prio);
end $$;

-- ---------------------------------------------------------------- figures of the admin page

create or replace view market.search_role_stats as
select
  s.id as search_role_id,
  s.role_id,
  (select count(*) from market.raw_postings r where r.search_role_id = s.id) as collected,
  (select count(*) from market.raw_postings r where r.search_role_id = s.id and r.pay_signal and r.duplicate_of is null) as with_pay,
  (select count(*) from market.postings p where p.role_id = s.role_id and p.status = 'ok') as valid,
  (select count(*) from market.internal_salaries i where i.role_id = s.role_id) as internal,
  (select count(distinct company) from market.observations o where o.role_id = s.role_id) as companies,
  (select max(coalesce(r.published_at, r.collected_at)) from market.postings p join market.raw_postings r on r.id = p.raw_id
     where p.role_id = s.role_id and p.status = 'ok') as last_posting,
  coalesce((select sum(cost_eur) from market.cost_ledger l where l.search_role_id = s.id and l.day > current_date - 30), 0)
    + coalesce((select sum(p.cost_eur) from market.postings p join market.raw_postings r on r.id = p.raw_id
                where r.search_role_id = s.id and p.normalized_at > now() - interval '30 days'), 0) as cost_30d,
  b.published as above_threshold,
  coalesce(b.n_postings + b.n_internal, 0) as observations,
  b.confidence
from market.search_roles s
left join market.benchmarks b on b.cell_key = 'r=' || s.role_id || '|f=*|l=*|s=*|a=italia|z=*|t=*';

-- Daily summary of runs and costs (view "Esecuzioni").
create or replace view market.daily_costs as
select day, provider, sum(cost_eur) as cost_eur, count(*) as calls, bool_or(estimated) as has_estimates
from market.cost_ledger group by day, provider;
