/**
 * Nightly collection of job ads (pg_cron, internal secret).
 * - mode "plan" (01:00 UTC): one task per active search role × source, the most important roles first,
 *   each role with its share of every provider's daily cap (priority alta 3, media 2, bassa 1).
 * - mode "work" (every 5 minutes at night): runs queued tasks for ~100 s; next pages go back in the queue.
 * TheirStack: only ads posted / discovered after the last collection. SerpApi: Google Jobs, new job ids
 * only (already known ids are skipped by `market.ingest`). Apify: starts the actor configured on the
 * role; its data arrives through the webhook.
 */
import { env, guard, internalOnly, json } from "../_shared/http.ts";
import { finishRun, release, reserve, setting, settle, spentByRole, sql, startRun, today } from "../_shared/db.ts";
import { DEFAULT_PRICES, eur, type UnitPrices } from "../_shared/costs.ts";
import { excluded, apifyInput, type Collected } from "../_shared/sources.ts";
import { hasPaySignal } from "../_shared/salary.ts";
import { canonicalJson, companyKey, postingKeys, sha256 } from "../_shared/text.ts";
import { serpLocation, serpPage, startApify, theirStackPage, type Task } from "../_shared/search.ts";

const WEIGHT = { alta: 3, media: 2, bassa: 1 } as const;
const PROVIDER = { theirstack: "theirstack", serp: "serp", apify: "apify" } as const;
const WALL_MS = 100_000;
const TS_LIMIT = 100;

interface SearchRole {
  id: string;
  role_id: string;
  name: string;
  priority: keyof typeof WEIGHT;
  synonyms: string[];
  exclude: string[];
  sources: { theirstack?: { enabled?: boolean }; serp?: { enabled?: boolean; queries?: string[] }; apify?: { enabled?: boolean; actor?: string; input?: unknown } };
  areas: string[];
  cursors: Record<string, string>;
}

async function plan(): Promise<Response> {
  const day = today();
  const runId = await startRun("collect-plan", null, `collect-plan:${day}`);
  if (!runId) return json({ skipped: true });
  await sql`select pgmq.purge_queue('market_collect')`;
  const roles = await sql<SearchRole[]>`
    select s.id, s.role_id, r.name, s.priority, s.synonyms, s.exclude, s.sources, s.areas, s.cursors
    from market.search_roles s join market.roles r on r.id = s.role_id
    where s.status = 'attivo' and r.merged_into is null
    order by case s.priority when 'alta' then 0 when 'media' then 1 else 2 end, s.id`;
  const total = roles.reduce((n, r) => n + WEIGHT[r.priority], 0) || 1;
  const [caps] = await sql<{ ts: string; serp: string; apify: string }[]>`
    select market.provider_cap('theirstack') ts, market.provider_cap('serp') serp, market.provider_cap('apify') apify`;
  const tasks: Task[] = [];
  const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  for (const r of roles) {
    const share = WEIGHT[r.priority] / total;
    const id = Number(r.id);
    if (r.sources.theirstack?.enabled !== false && env("THEIRSTACK_API_KEY"))
      tasks.push({
        kind: "theirstack", searchRoleId: id, titles: r.synonyms.slice(0, 12), exclude: r.exclude, page: 0, limit: TS_LIMIT, day,
        since: r.cursors.theirstack_posted ?? monthAgo, discoveredAfter: r.cursors.theirstack_discovered, cap: Number(caps!.ts) * share,
      });
    if (r.sources.serp?.enabled !== false && env("SERP_API_KEY")) {
      const queries = r.sources.serp?.queries?.length ? r.sources.serp.queries : [r.name];
      for (const query of queries.slice(0, 3))
        for (const area of (r.areas.length ? r.areas : ["Italia"]).slice(0, 4))
          tasks.push({ kind: "serp", searchRoleId: id, query, location: serpLocation(area), page: 0, day, cap: Number(caps!.serp) * share });
    }
    if (r.sources.apify?.enabled && r.sources.apify.actor && env("APIFY_TOKEN"))
      tasks.push({ kind: "apify", searchRoleId: id, actor: r.sources.apify.actor, input: r.sources.apify.input ?? {}, day, cap: Number(caps!.apify) * share });
  }
  for (const t of tasks) await sql`select market.enqueue('market_collect', ${sql.json(t as never)})`;
  await finishRun(runId, "ok", { read: roles.length, inserted: tasks.length }, [], { tasks: tasks.length, zero_ok: true });
  return json({ roles: roles.length, tasks: tasks.length });
}

const taskRef = (t: Task) =>
  t.kind === "theirstack" ? `ts:${t.searchRoleId}:${t.day}:${t.page}` : t.kind === "serp" ? `serp:${t.searchRoleId}:${t.day}:${t.query}:${t.location}:${t.page}` : `apify:${t.searchRoleId}:${t.day}`;

async function save(items: Collected[], t: Task, runId: number, prices: UnitPrices): Promise<Record<string, number>> {
  const [role] = await sql<{ exclude: string[] }[]>`select exclude from market.search_roles where id = ${t.searchRoleId}`;
  const keep = items.filter((c) => !excluded(c.title, role?.exclude ?? []));
  const rows = [];
  for (const c of keep) {
    const city = c.location?.split(",")[0]?.trim();
    const keys = await postingKeys({ title: c.title, company: c.company, city, text: c.text });
    rows.push({
      source: c.source,
      source_id: c.sourceId,
      url: c.url ?? null,
      title: c.title,
      company: c.company ?? null,
      company_key: c.company ? companyKey(c.company) || null : null,
      location: c.location ?? null,
      published_at: c.publishedAt ?? null,
      payload: c.payload,
      content_hash: await sha256(canonicalJson(c.payload)),
      dedup_key: keys.dedup,
      loose_key: keys.loose,
      pay_signal: hasPaySignal(`${c.title}\n${c.text}`, c.pay),
      ...(c.companyInfo && {
        company_info: { employees: c.companyInfo.employees, revenue_eur: c.companyInfo.revenueUsd && Math.round(c.companyInfo.revenueUsd * prices.usdToEur), domain: c.companyInfo.domain, agency: c.companyInfo.agency },
      }),
    });
  }
  const [res] = await sql<{ r: Record<string, number> }[]>`select market.ingest(${sql.json(rows as never)}, ${runId}, ${t.searchRoleId}) as r`;
  return { ...res!.r, excluded_titles: items.length - keep.length };
}

async function work(): Promise<Response> {
  const started = Date.now();
  const prices = { ...DEFAULT_PRICES, ...(await setting<Partial<UnitPrices>>("prices", {})) };
  const maxPages = Number(await setting("collect_max_pages", 2));
  const onlyWithSalary = (await setting("theirstack_only_with_salary", true)) !== false;
  const apifyEst = Number(await setting("apify_est_eur_per_run", 0.5));
  const msgs = await sql<{ msg_id: string; read_ct: number; message: Task }[]>`select * from market.queue_read('market_collect', 600, 20)`;
  if (!msgs.length) return json({ idle: true });

  const runId = (await startRun("collect", null, null))!;
  const totals = { read: 0, inserted: 0, skipped: 0, errors: 0 };
  const errors: string[] = [];
  const bySource: Record<string, Record<string, number>> = {};
  let budget = false;
  for (const m of msgs) {
    if (Date.now() - started > WALL_MS) break;
    const t = m.message;
    const done = () => sql`select market.queue_delete('market_collect', ${[Number(m.msg_id)]}::bigint[])`;
    if (m.read_ct > 3) {
      errors.push(`${t.kind} ruolo ${t.searchRoleId}: abbandonato dopo 3 tentativi`);
      await done();
      continue;
    }
    const provider = PROVIDER[t.kind];
    if ((await spentByRole(provider, t.searchRoleId)) >= t.cap) {
      await done();
      continue;
    }
    const ref = taskRef(t);
    const est =
      t.kind === "theirstack" ? eur(t.limit * prices.theirstackUsdPerCredit, prices) : t.kind === "serp" ? eur(prices.serpUsdPerSearch, prices) : apifyEst;
    const r = await reserve(provider, est, ref, runId, t.searchRoleId);
    if (r === "done") {
      await done();
      continue;
    }
    if (r === "over") {
      budget = true;
      break;
    }
    try {
      if (t.kind === "apify") {
        const vars = { query: "", since: "", maxItems: 100 };
        const webhook = `${env("SUPABASE_URL")}/functions/v1/market-ingest-apify?secret=${encodeURIComponent(env("WEBHOOK_SECRET"))}&role=${t.searchRoleId}&ref=${encodeURIComponent(ref)}`;
        const [role] = await sql<{ name: string; cursors: Record<string, string> }[]>`
          select r.name, s.cursors from market.search_roles s join market.roles r on r.id = s.role_id where s.id = ${t.searchRoleId}`;
        vars.query = role?.name ?? "";
        vars.since = role?.cursors?.apify ?? "";
        const runApify = await startApify(t.actor, apifyInput(t.input, vars), env("APIFY_TOKEN"), webhook);
        await sql`update market.search_roles set cursors = cursors || ${sql.json({ apify: t.day })} where id = ${t.searchRoleId}`;
        (bySource.apify ??= { runs: 0 }).runs = (bySource.apify.runs ?? 0) + 1;
        console.log("apify run started", runApify);
      } else {
        const page = t.kind === "theirstack" ? await theirStackPage(t, env("THEIRSTACK_API_KEY"), onlyWithSalary) : await serpPage(t, env("SERP_API_KEY"));
        const cost = t.kind === "theirstack" ? eur(page.units * prices.theirstackUsdPerCredit, prices) : eur(page.units * prices.serpUsdPerSearch, prices);
        await settle(provider, ref, cost, page.units);
        const res = await save(page.items, t, runId, prices);
        totals.read += page.items.length;
        totals.inserted += res.inserted ?? 0;
        totals.skipped += (res.skipped ?? 0) + (res.duplicates ?? 0) + (res.excluded_titles ?? 0);
        const s = (bySource[t.kind] ??= {});
        for (const [k, v] of Object.entries({ read: page.items.length, ...res })) s[k] = (s[k] ?? 0) + Number(v);
        if (page.next && t.page + 1 < maxPages) await sql`select market.enqueue('market_collect', ${sql.json({ ...t, ...page.next } as never)})`;
        if (t.kind === "theirstack") {
          const newest = page.items.map((c) => c.publishedAt ?? "").sort().pop()?.slice(0, 10);
          await sql`update market.search_roles set cursors = cursors || ${sql.json({
            theirstack_discovered: new Date(started).toISOString(),
            ...(newest && { theirstack_posted: newest }),
          })} where id = ${t.searchRoleId}`;
        }
      }
      await done();
    } catch (e) {
      // the call failed before costing anything (or we can't tell): free the reservation
      await release(provider, ref);
      totals.errors++;
      errors.push(`${t.kind} ruolo ${t.searchRoleId}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 400));
    }
  }
  const status = budget ? "budget" : errors.length && !totals.read ? "error" : "ok";
  await finishRun(runId, status, totals, budget ? [...errors, "Budget giornaliero raggiunto: raccolta fermata"] : errors, {
    sources: bySource,
    zero_ok: Object.keys(bySource).every((k) => k === "apify"),
  });
  return json({ ...totals, budget, bySource });
}

Deno.serve((req) =>
  guard(async () => {
    const denied = internalOnly(req);
    if (denied) return denied;
    const body = (await req.json().catch(() => ({}))) as { mode?: string };
    return body.mode === "plan" ? plan() : work();
  }),
);
