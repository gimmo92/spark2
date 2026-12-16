/**
 * End-of-run webhook of the Apify actors started by market-collect (or by hand in Apify, with the same
 * URL). The secret travels in the URL (`?secret=`, Apify ad-hoc webhooks carry no custom headers).
 * Idempotent: one run per Apify run id (Apify may deliver the same webhook more than once).
 */
import { DEFAULT_PRICES, eur, type UnitPrices } from "../_shared/costs.ts";
import { finishRun, setting, settle, sql, startRun } from "../_shared/db.ts";
import { env, guard, json } from "../_shared/http.ts";
import { hasPaySignal } from "../_shared/salary.ts";
import { excluded, fromApify, sameSecret, type Collected } from "../_shared/sources.ts";
import { canonicalJson, companyKey, postingKeys, sha256 } from "../_shared/text.ts";

const PAGE = 500;
const MAX_ITEMS = 5_000;

interface Hook {
  eventType?: string;
  eventData?: { actorId?: string; actorRunId?: string };
  resource?: { id?: string; actId?: string; defaultDatasetId?: string; status?: string; usageTotalUsd?: number };
}

const apify = async (path: string) => {
  const r = await fetch(`https://api.apify.com/v2${path}`, { headers: { Authorization: `Bearer ${env("APIFY_TOKEN")}` } });
  if (!r.ok) throw new Error(`apify ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
};

Deno.serve((req) =>
  guard(async () => {
    const url = new URL(req.url);
    if (!sameSecret(url.searchParams.get("secret") ?? req.headers.get("x-webhook-secret"), env("WEBHOOK_SECRET"))) return json({ error: "forbidden" }, 403);
    const hook = (await req.json()) as Hook;
    const runApify = hook.resource?.id ?? hook.eventData?.actorRunId;
    if (!runApify) return json({ error: "run id missing" }, 400);
    const searchRole = Number(url.searchParams.get("role")) || null;
    const ref = url.searchParams.get("ref");
    const runId = await startRun("ingest-apify", "apify", `apify:${runApify}`, { apify_run: runApify, event: hook.eventType });
    if (!runId) return json({ skipped: true });

    const prices = { ...DEFAULT_PRICES, ...(await setting<Partial<UnitPrices>>("prices", {})) };
    // the cost reported by the webhook may be preliminary: read the run again
    const run = (await apify(`/actor-runs/${runApify}`)).data as Hook["resource"] & { actId?: string };
    const costEur = eur(run?.usageTotalUsd ?? hook.resource?.usageTotalUsd ?? 0, prices);
    if (ref) await settle("apify", ref, costEur);
    else await sql`insert into market.cost_ledger (provider, ref, cost_eur, estimated, run_id) values ('apify', ${`apify:${runApify}`}, ${costEur}, false, ${runId})
                   on conflict (provider, ref) do nothing`;
    await sql`update market.runs set cost_eur = ${costEur} where id = ${runId}`;

    if (hook.eventType && hook.eventType !== "ACTOR.RUN.SUCCEEDED") {
      await finishRun(runId, "error", {}, [`Esecuzione Apify ${runApify}: ${hook.eventType} (${run?.status ?? "?"})`]);
      return json({ status: hook.eventType });
    }
    const dataset = run?.defaultDatasetId ?? hook.resource?.defaultDatasetId;
    const actor = run?.actId ?? hook.eventData?.actorId ?? "apify";
    const [role] = searchRole ? await sql<{ exclude: string[] }[]>`select exclude from market.search_roles where id = ${searchRole}` : [];
    const totals = { read: 0, inserted: 0, skipped: 0 };
    for (let offset = 0; dataset && offset < MAX_ITEMS; offset += PAGE) {
      const items = (await apify(`/datasets/${dataset}/items?clean=true&format=json&limit=${PAGE}&offset=${offset}`)) as Record<string, unknown>[];
      if (!items.length) break;
      totals.read += items.length;
      const rows = [];
      for (const c of items.map((i) => fromApify(i, actor)).filter((c): c is Collected => !!c)) {
        if (excluded(c.title, role?.exclude ?? [])) continue;
        const keys = await postingKeys({ title: c.title, company: c.company, city: c.location?.split(",")[0]?.trim(), text: c.text });
        rows.push({
          source: "apify", source_id: c.sourceId, url: c.url ?? null, title: c.title, company: c.company ?? null,
          company_key: c.company ? companyKey(c.company) || null : null, location: c.location ?? null, published_at: c.publishedAt ?? null,
          payload: c.payload, content_hash: await sha256(canonicalJson(c.payload)), dedup_key: keys.dedup, loose_key: keys.loose,
          pay_signal: hasPaySignal(`${c.title}\n${c.text}`, c.pay),
        });
      }
      const [res] = await sql<{ r: Record<string, number> }[]>`select market.ingest(${sql.json(rows as never)}, ${runId}, ${searchRole}) as r`;
      totals.inserted += res!.r.inserted ?? 0;
      totals.skipped += items.length - (res!.r.inserted ?? 0);
      if (items.length < PAGE) break;
    }
    await finishRun(runId, "ok", totals, [], { apify_run: runApify, dataset });
    return json(totals);
  }),
);
