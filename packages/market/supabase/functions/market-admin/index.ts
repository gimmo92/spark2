/**
 * API of "Ruoli di mercato" (Pannello Spark). Called only by the Spark server route, which checks that
 * the caller is Spark staff (requireStaff) and forwards MARKET_ADMIN_SECRET + the staff email (audit).
 * Every change is written to market.audit_log with before / after. Nothing is ever deleted: roles are
 * archived, ads excluded or flagged.
 */
import { DEFAULT_PRICES, eur, type UnitPrices } from "../_shared/costs.ts";
import { audit, release, reserve, setting, settle, sql } from "../_shared/db.ts";
import { env, guard, json } from "../_shared/http.ts";
import { hasPaySignal } from "../_shared/salary.ts";
import { serpLocation, serpPage, theirStackPage } from "../_shared/search.ts";
import { excluded, sameSecret, type Collected } from "../_shared/sources.ts";
import { JOB_FAMILIES, LEVELS, levelNumber, levelOf } from "../_shared/taxonomy.ts";
import { companyKey } from "../_shared/text.ts";

type Body = Record<string, unknown> & { action: string };
const STATUSES = ["attivo", "in_pausa", "proposto", "archiviato"];
const PRIORITIES = ["alta", "media", "bassa"];
const SETTINGS = ["daily_budget_eur", "budget_shares", "prices", "theirstack_only_with_salary", "collect_max_pages", "normalize_batch_size", "apify_est_eur_per_run"];

const slug = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "ruolo";
const strings = (v: unknown, max = 60) =>
  (Array.isArray(v) ? v : []).map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, max);

async function searchRole(id: number) {
  const [row] = await sql`
    select s.*, r.name, r.family, r.aliases, r.merged_into, st.collected, st.with_pay, st.valid, st.internal, st.companies, st.last_posting,
      st.cost_30d, st.above_threshold, st.observations, st.confidence
    from market.search_roles s join market.roles r on r.id = s.role_id left join market.search_role_stats st on st.search_role_id = s.id
    where s.id = ${id}`;
  return row;
}

const actions: Record<string, (b: Body, actor: string) => Promise<unknown>> = {
  async "roles.list"() {
    const roles = await sql`
      select s.id, s.role_id, r.name, r.family, s.status, s.priority, s.priority_suggested, s.proposed_reason, s.target_obs, s.areas,
        st.collected, st.with_pay, st.valid, st.internal, st.companies, st.last_posting, st.cost_30d, st.above_threshold, st.observations, st.confidence,
        (select count(*) from market.quality_alerts a where a.active and a.cell_key like 'r=' || s.role_id || '|%')::int as alerts
      from market.search_roles s join market.roles r on r.id = s.role_id left join market.search_role_stats st on st.search_role_id = s.id
      order by case s.status when 'proposto' then 0 when 'attivo' then 1 when 'in_pausa' then 2 else 3 end,
        case s.priority when 'alta' then 0 when 'media' then 1 else 2 end, r.name`;
    return { roles, families: JOB_FAMILIES, minObservations: Number(await setting("min_observations", 20)) };
  },

  async "roles.get"(b) {
    const role = await searchRole(Number(b.id));
    if (!role) throw new Error("not_found");
    const cells = await sql`
      select cell_key, level, seniority, area_type, area, size_band, ateco_section, p10, p25, p50, p75, p90, mean, n_postings, n_internal,
        n_companies, sources, confidence, ccnl_premium_pct, published
      from market.benchmarks where role_id = ${role.role_id} and family is null and size_band is null and ateco_section is null
      order by area_type, area, level nulls first, seniority nulls first`;
    const postings = await sql`
      select p.raw_id, coalesce(p.title_orig, r.title) as title, coalesce(p.company_name, r.company) as company, p.status, p.excluded_reason,
        p.ral_min, p.ral_max, p.ral_mid, p.months_assumed, p.level, p.level_min, p.level_max, p.points, p.level_reason, p.confidence,
        p.seniority, p.ccnl, p.ccnl_level, p.province, p.is_agency, p.manual_override, p.flagged, p.flag_note, p.issues,
        r.url, r.source, coalesce(r.published_at, r.collected_at) as published_at
      from market.postings p join market.raw_postings r on r.id = p.raw_id
      where p.role_id = ${role.role_id} and not r.removed and r.duplicate_of is null
      order by coalesce(r.published_at, r.collected_at) desc limit 50`;
    const alerts = await sql`select cell_key, kind, detail, first_seen from market.quality_alerts where active and cell_key like ${`r=${role.role_id}|%`}`;
    const roles = await sql`select id, name from market.roles where merged_into is null and id <> ${role.role_id} order by name`;
    return { role, cells, postings, alerts, roles, levels: LEVELS };
  },

  async "roles.save"(b, actor) {
    const name = String(b.name ?? "").trim();
    if (!name) throw new Error("name");
    const family = JOB_FAMILIES.includes(String(b.family) as never) ? String(b.family) : "IT";
    const fields = {
      priority: PRIORITIES.includes(String(b.priority)) ? String(b.priority) : "media",
      synonyms: strings(b.synonyms),
      exclude: strings(b.exclude),
      areas: strings(b.areas, 20).length ? strings(b.areas, 20) : ["Italia"],
      target_obs: Math.max(5, Math.min(1000, Number(b.target_obs) || 30)),
      sources: (b.sources && typeof b.sources === "object" ? b.sources : {}) as Record<string, unknown>,
    };
    if (b.id) {
      const before = await searchRole(Number(b.id));
      if (!before) throw new Error("not_found");
      await sql`update market.roles set name = ${name}, family = ${family}, aliases = ${strings(b.aliases)} where id = ${before.role_id}`;
      await sql`update market.search_roles set priority = ${fields.priority}, synonyms = ${fields.synonyms}, exclude = ${fields.exclude},
        areas = ${fields.areas}, target_obs = ${fields.target_obs}, sources = ${sql.json(fields.sources as never)}, updated_at = now() where id = ${before.id}`;
      const after = await searchRole(Number(b.id));
      await audit(actor, "modifica", "search_role", before.id, before, after);
      return { id: Number(before.id) };
    }
    let id = slug(name);
    for (let i = 2; (await sql`select 1 from market.roles where id = ${id}`).length; i++) id = `${slug(name)}-${i}`;
    await sql`insert into market.roles (id, name, family, aliases) values (${id}, ${name}, ${family}, ${strings(b.aliases)})`;
    const [row] = await sql<{ id: string }[]>`
      insert into market.search_roles (role_id, status, priority, synonyms, exclude, areas, target_obs, sources)
      values (${id}, ${STATUSES.includes(String(b.status)) ? String(b.status) : "attivo"}, ${fields.priority}, ${fields.synonyms.length ? fields.synonyms : [name]},
        ${fields.exclude}, ${fields.areas}, ${fields.target_obs}, ${sql.json(fields.sources as never)}) returning id`;
    await audit(actor, "crea", "search_role", row!.id, null, await searchRole(Number(row!.id)));
    return { id: Number(row!.id) };
  },

  /** attivo / in_pausa / archiviato; approving a proposal = attivo, rejecting = archiviato. */
  async "roles.status"(b, actor) {
    const status = String(b.status);
    if (!STATUSES.includes(status) || status === "proposto") throw new Error("status");
    const before = await searchRole(Number(b.id));
    if (!before) throw new Error("not_found");
    await sql`update market.search_roles set status = ${status}, priority = coalesce(${b.priority ? String(b.priority) : null}, priority), updated_at = now() where id = ${before.id}`;
    const action = before.status === "proposto" ? (status === "attivo" ? "approva" : "rifiuta") : status === "archiviato" ? "archivia" : "stato";
    await audit(actor, action, "search_role", before.id, { status: before.status }, { status, note: b.note ?? null });
    return { ok: true };
  },

  /** Duplicates: the ads, customer titles and names of `from` move to `into`; `from` is archived. */
  async "roles.merge"(b, actor) {
    const from = await searchRole(Number(b.id));
    const into = String(b.into ?? "");
    if (!from || from.role_id === into) throw new Error("merge");
    const [target] = await sql`select id, name, aliases from market.roles where id = ${into} and merged_into is null`;
    if (!target) throw new Error("not_found");
    await sql.begin(async (tx) => {
      const moved = await tx`update market.postings set role_id = ${into} where role_id = ${from.role_id} returning raw_id`;
      await tx`update market.internal_salaries set role_id = ${into} where role_id = ${from.role_id}`;
      await tx`update market.title_map set role_id = ${into} where role_id = ${from.role_id}`;
      await tx`update market.roles set aliases = (select array(select distinct unnest(aliases || ${[from.name, ...from.aliases]}::text[]))) where id = ${into}`;
      await tx`update market.roles set merged_into = ${into} where id = ${from.role_id}`;
      await tx`update market.search_roles set status = 'archiviato', updated_at = now() where id = ${from.id}`;
      await tx`update market.search_roles set synonyms = (select array(select distinct unnest(synonyms || ${from.synonyms}::text[]))) where role_id = ${into} and status <> 'archiviato'`;
      await tx`insert into market.audit_log (actor, action, entity, entity_id, before, after)
               values (${actor}, 'unisci', 'search_role', ${String(from.id)}, ${tx.json({ role_id: from.role_id })}, ${tx.json({ into, postings: moved.length })})`;
    });
    return { ok: true };
  },

  /** "Prova ricerca": up to 20 ads per source with the role's settings, nothing saved, nothing normalised. */
  async "roles.test"(b, actor) {
    const prices = { ...DEFAULT_PRICES, ...(await setting<Partial<UnitPrices>>("prices", {})) };
    const synonyms = strings(b.synonyms);
    const exclude = strings(b.exclude);
    const sources = (b.sources ?? {}) as { theirstack?: { enabled?: boolean }; serp?: { enabled?: boolean; queries?: string[] } };
    const area = strings(b.areas, 1)[0] ?? "Italia";
    const out: { source: string; items: (Collected & { paySignal: boolean; excluded: boolean })[]; error?: string; cost: number }[] = [];
    const day = new Date().toISOString().slice(0, 10);
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const run = async (source: string, provider: string, est: number, fn: () => Promise<{ items: Collected[]; units: number }>, unitEur: number) => {
      const ref = `test:${provider}:${crypto.randomUUID()}`;
      if ((await reserve(provider, est, ref, null)) !== "ok") return out.push({ source, items: [], error: "budget", cost: 0 });
      try {
        const page = await fn();
        const cost = page.units * unitEur;
        await settle(provider, ref, cost, page.units);
        out.push({
          source,
          cost,
          items: page.items.slice(0, 20).map((c) => ({ ...c, payload: undefined, paySignal: hasPaySignal(`${c.title}\n${c.text}`, c.pay), excluded: excluded(c.title, exclude), text: c.text.slice(0, 600) })),
        });
      } catch (e) {
        await release(provider, ref);
        out.push({ source, items: [], error: e instanceof Error ? e.message : String(e), cost: 0 });
      }
    };
    if (sources.theirstack?.enabled !== false && env("THEIRSTACK_API_KEY") && synonyms.length)
      await run("theirstack", "theirstack", eur(20 * prices.theirstackUsdPerCredit, prices), () =>
        theirStackPage({ kind: "theirstack", searchRoleId: 0, titles: synonyms.slice(0, 12), exclude, since, page: 0, limit: 20, cap: 0, day }, env("THEIRSTACK_API_KEY"), true),
        eur(prices.theirstackUsdPerCredit, prices));
    const query = sources.serp?.queries?.[0] ?? synonyms[0];
    if (sources.serp?.enabled !== false && env("SERP_API_KEY") && query)
      await run("serp", "serp", eur(prices.serpUsdPerSearch, prices), () =>
        serpPage({ kind: "serp", searchRoleId: 0, query, location: serpLocation(area), page: 0, cap: 0, day }, env("SERP_API_KEY")),
        eur(prices.serpUsdPerSearch, prices));
    await audit(actor, "prova_ricerca", "search_role", (b.id as string) ?? null, null, { synonyms, query, area, found: out.map((o) => [o.source, o.items.length]) });
    return { results: out };
  },

  /** Hand correction of an ad (role / level / RAL / excluded): never overwritten by jobs, used as prompt examples. */
  async "postings.override"(b, actor) {
    const id = Number(b.raw_id);
    const [before] = await sql`select * from market.postings where raw_id = ${id}`;
    if (!before) throw new Error("not_found");
    const c = (b.changes ?? {}) as Record<string, unknown>;
    const level = c.level && LEVELS.includes(String(c.level) as never) ? String(c.level) : null;
    const ralMin = c.ral_min == null || c.ral_min === "" ? null : Math.round(Number(c.ral_min));
    const ralMax = c.ral_max == null || c.ral_max === "" ? ralMin : Math.round(Number(c.ral_max));
    const set: Record<string, unknown> = {};
    if (c.role_id) {
      const [r] = await sql`select id, family from market.roles where id = ${String(c.role_id)} and merged_into is null`;
      if (!r) throw new Error("role");
      set.role_id = r.id;
      set.family = r.family;
    }
    if (level) Object.assign(set, { level, level_min: level, level_max: level, points: (levelNumber(level)! - 1) * 10 + 5 });
    if (ralMin != null) {
      if (!(ralMin >= 5_000 && ralMax! >= ralMin && ralMax! <= 1_000_000)) throw new Error("ral");
      Object.assign(set, { ral_min: ralMin, ral_max: ralMax, ral_mid: Math.round((ralMin + ralMax!) / 2) });
    }
    if (c.status === "excluded" || c.status === "ok") {
      set.status = c.status;
      set.excluded_reason = c.status === "excluded" ? String(c.excluded_reason || "corretto_a_mano") : null;
    }
    if (!Object.keys(set).length) throw new Error("nothing");
    const override = { ...((before.override as object) ?? {}), ...set };
    await sql`update market.postings set ${sql(set as never)}, manual_override = true, override = ${sql.json(override as never)},
              override_by = ${actor}, override_at = now() where raw_id = ${id}`;
    await audit(actor, "correggi", "posting", id, Object.fromEntries(Object.keys(set).map((k) => [k, before[k]])), set);
    return { ok: true };
  },

  /** Flag an ad as wrong: excluded from the benchmarks (and kept so by every job), with a note. */
  async "postings.flag"(b, actor) {
    const id = Number(b.raw_id);
    const flagged = b.flagged !== false;
    const note = String(b.note ?? "").slice(0, 500) || null;
    const [before] = await sql`select status, excluded_reason, flagged, flag_note from market.postings where raw_id = ${id}`;
    if (!before) throw new Error("not_found");
    await sql`update market.postings set flagged = ${flagged}, flag_note = ${note}, manual_override = true, override_by = ${actor}, override_at = now(),
      status = case when ${flagged} then 'excluded' when excluded_reason = 'segnalato' then 'ok' else status end,
      excluded_reason = case when ${flagged} then 'segnalato' when excluded_reason = 'segnalato' then null else excluded_reason end,
      override = coalesce(override, '{}') || ${sql.json(
        flagged
          ? { status: "excluded", excluded_reason: "segnalato" }
          : before.excluded_reason === "segnalato"
            ? { status: "ok", excluded_reason: null }
            : { status: before.status, excluded_reason: before.excluded_reason },
      )}
      where raw_id = ${id}`;
    await audit(actor, flagged ? "segnala" : "togli_segnalazione", "posting", id, before, { flagged, note });
    return { ok: true };
  },

  async "quality"() {
    const alerts = await sql`
      select a.cell_key, a.kind, a.detail, a.first_seen, a.last_seen, b.role_id, r.name as role_name, b.level, b.seniority, b.area, b.p10, b.p50, b.p90,
        b.n_postings + b.n_internal as observations, s.id as search_role_id
      from market.quality_alerts a left join market.benchmarks b on b.cell_key = a.cell_key left join market.roles r on r.id = b.role_id
      left join market.search_roles s on s.role_id = b.role_id and s.status <> 'archiviato'
      where a.active order by a.kind, r.name`;
    const review = await sql`
      select p.raw_id, coalesce(p.title_orig, r.title) as title, coalesce(p.company_name, r.company) as company, p.role_id, ro.name as role_name,
        p.status, p.excluded_reason, p.flagged, p.flag_note, p.manual_override,
        p.ral_min, p.ral_max, p.level, p.level_min, p.level_max, p.level_reason, p.confidence, p.level_confidence, p.issues, r.url
      from market.postings p join market.raw_postings r on r.id = p.raw_id left join market.roles ro on ro.id = p.role_id
      where p.status = 'ok' and not p.manual_override and not r.removed and (p.confidence < 0.75 or p.level_confidence < 0.5 or p.level is null)
      order by p.normalized_at desc limit 100`;
    const roles = await sql`select id, name from market.roles where merged_into is null order by name`;
    return { alerts, review, roles };
  },

  async "runs"() {
    const runs = await sql`
      select id, job, source, status, started_at, finished_at, rows_read, rows_inserted, rows_skipped, rows_error, errors, cost_eur, meta
      from market.runs order by started_at desc limit 150`;
    const costs = await sql`select day, provider, cost_eur::float, calls, has_estimates from market.daily_costs where day > current_date - 30 order by day desc, provider`;
    const settings = Object.fromEntries((await sql<{ key: string; value: unknown }[]>`select key, value from market.settings`).map((s) => [s.key, s.value]));
    const [queue] = await sql<{ normalize: number; batches: number }[]>`
      select (select count(*) from market.local_queue where queue = 'market_normalize')::int
        + coalesce((select count(*) from pgmq.q_market_normalize)::int, 0) as normalize,
        (select count(*) from market.llm_batches where status = 'submitted')::int as batches`.catch(async () =>
      sql<{ normalize: number; batches: number }[]>`select 0 as normalize, (select count(*) from market.llm_batches where status = 'submitted')::int as batches`);
    const [today] = await sql<{ spent: number }[]>`select market.spent_today()::float as spent`;
    const removals = await sql`select id, kind, value, reason, requested_by, active, created_at from market.removals order by created_at desc`;
    const log = await sql`select at, actor, action, entity, entity_id from market.audit_log order by at desc limit 50`;
    return { runs, costs, settings, queue, spentToday: today!.spent, removals, log };
  },

  async "settings.save"(b, actor) {
    const key = String(b.key);
    if (!SETTINGS.includes(key)) throw new Error("setting");
    if (key === "daily_budget_eur" && !(Number(b.value) >= 0 && Number(b.value) <= 10_000)) throw new Error("value");
    const [before] = await sql`select value from market.settings where key = ${key}`;
    await sql`insert into market.settings (key, value) values (${key}, ${sql.json(b.value as never)}) on conflict (key) do update set value = excluded.value`;
    await audit(actor, "impostazione", "setting", key, before?.value ?? null, b.value);
    return { ok: true };
  },

  /** A source or company asks to take its ads out: flagged and left out of every benchmark from the next night. */
  async "removals.save"(b, actor) {
    const kind = String(b.kind);
    if (!["source", "company", "domain", "url"].includes(kind)) throw new Error("kind");
    // a company is matched by its name without legal form, like the ads (companyKey)
    const value = kind === "company" ? companyKey(String(b.value ?? "")) : String(b.value ?? "").trim();
    if (!value) throw new Error("value");
    if (b.id) {
      const [before] = await sql`select * from market.removals where id = ${Number(b.id)}`;
      await sql`update market.removals set active = ${b.active !== false} where id = ${Number(b.id)}`;
      await audit(actor, b.active === false ? "riattiva_annunci" : "rimuovi_annunci", "removal", Number(b.id), before, { active: b.active !== false });
    } else {
      const [row] = await sql<{ id: string }[]>`insert into market.removals (kind, value, reason, requested_by) values (${kind}, ${value}, ${String(b.reason ?? "") || null}, ${actor}) returning id`;
      await audit(actor, "rimuovi_annunci", "removal", row!.id, null, { kind, value, reason: b.reason ?? null });
    }
    const [r] = await sql`select market.apply_removals() as n`;
    return { ok: true, applied: r?.n };
  },

  /** First milestone report: sources, exclusions, roles over the threshold, cost per 1,000 ads, examples, calibration. */
  async "report"() {
    const sources = await sql`
      select r.source, count(*)::int collected, count(*) filter (where r.pay_signal)::int with_pay, count(*) filter (where r.duplicate_of is not null)::int duplicates,
        count(p.*) filter (where p.status = 'ok')::int valid, count(p.*) filter (where p.status = 'excluded')::int excluded
      from market.raw_postings r left join market.postings p on p.raw_id = r.id group by r.source order by r.source`;
    const reasons = await sql`select excluded_reason as reason, count(*)::int n from market.postings where status = 'excluded' group by 1 order by 2 desc`;
    const minObs = Number(await setting("min_observations", 20));
    const roles = await sql`
      select r.name, st.observations::int, st.above_threshold, st.valid::int, st.confidence
      from market.search_roles s join market.roles r on r.id = s.role_id join market.search_role_stats st on st.search_role_id = s.id
      where s.status = 'attivo' order by st.observations desc`;
    const costs = await sql`select provider, sum(cost_eur)::float eur, bool_or(estimated) as estimated from market.cost_ledger group by provider order by provider`;
    const [n] = await sql<{ collected: number; valid: number }[]>`
      select (select count(*) from market.raw_postings)::int collected, (select count(*) from market.postings where status = 'ok')::int valid`;
    const examples = await sql`
      select r.title, r.source, r.url, left(regexp_replace(coalesce(r.payload ->> 'description', r.payload ->> 'descriptionText', ''), '<[^>]+>', ' ', 'g'), 600) as text,
        p.status, p.excluded_reason, p.role_id, p.seniority, p.level, p.level_min, p.level_max, p.points, p.level_reason,
        p.ral_min, p.ral_max, p.months_assumed, p.pay_stated, p.ccnl, p.ccnl_level, p.contract, p.province, p.confidence, p.issues
      from market.postings p join market.raw_postings r on r.id = p.raw_id where p.model is not null order by random() limit 10`;
    // calibration: the ads' median points against the points customers confirmed for the same role
    const calibration = await sql<{ role: string; ads: number; internal: number; n_ads: number; companies: number }[]>`
      select ro.name as role, a.points as ads, i.points as internal, a.n as n_ads, i.companies
      from (select role_id, percentile_cont(0.5) within group (order by points)::int points, count(*)::int n from market.postings
            where status = 'ok' and points is not null group by role_id) a
      join (select role_id, percentile_cont(0.5) within group (order by points)::int points, count(distinct company_hash)::int companies
            from market.internal_salaries where points is not null and role_id is not null group by role_id) i on i.role_id = a.role_id
      join market.roles ro on ro.id = a.role_id order by ro.name`;
    const agree = calibration.filter((c) => Math.abs(levelNumber(levelOf(c.ads))! - levelNumber(levelOf(c.internal))!) <= 0).length;
    const near = calibration.filter((c) => Math.abs(levelNumber(levelOf(c.ads))! - levelNumber(levelOf(c.internal))!) <= 1).length;
    const total = costs.reduce((s, c) => s + Number(c.eur), 0);
    return {
      sources,
      reasons,
      roles: { minObservations: minObs, active: roles.length, above: roles.filter((r) => r.above_threshold).length, list: roles },
      costs: { byProvider: costs, total, per1000Collected: n!.collected ? (total / n!.collected) * 1000 : null, per1000Valid: n!.valid ? (total / n!.valid) * 1000 : null },
      examples,
      calibration: {
        roles: calibration,
        sameLevel: calibration.length ? agree / calibration.length : null,
        withinOneLevel: calibration.length ? near / calibration.length : null,
        meanAbsPoints: calibration.length ? calibration.reduce((s, c) => s + Math.abs(c.ads - c.internal), 0) / calibration.length : null,
      },
    };
  },
};

Deno.serve((req) =>
  guard(async () => {
    if (!sameSecret(req.headers.get("x-market-admin-secret"), env("MARKET_ADMIN_SECRET"))) return json({ error: "forbidden" }, 403);
    const actor = (req.headers.get("x-market-actor") ?? "").trim().toLowerCase();
    if (!actor.includes("@")) return json({ error: "actor" }, 400);
    const body = (await req.json().catch(() => ({}))) as Body;
    const fn = actions[body.action];
    if (!fn) return json({ error: "action" }, 400);
    try {
      return json(await fn(body, actor));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return json({ error: msg }, /^[a-z_]+$/.test(msg) ? 400 : 500);
    }
  }),
);
