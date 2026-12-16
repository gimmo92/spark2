/**
 * Normalisation of the ads with a pay (pg_cron every 15 minutes, internal secret), with Claude Opus 5.5
 * through the Message Batches API (half the price; results within 24 h, usually minutes).
 * 1. Batches already sent: when ended, every answer becomes a `market.postings` row (save_posting never
 *    touches a row corrected by hand) and the real cost is written to the ledger.
 * 2. New ads in the queue: one batch of up to `normalize_batch_size`, within the daily budget.
 * Queue messages stay invisible while their batch runs (26 h) and are deleted once saved, so an ad
 * whose batch failed comes back by itself; after 3 tries it is excluded ("errore_normalizzazione").
 */
import { claude } from "../_shared/claude.ts";
import { finishRun, release, reserve, setting, settle, sql, startRun } from "../_shared/db.ts";
import { guard, internalOnly, json } from "../_shared/http.ts";
import { DEFAULT_PRICES, ESTIMATED_NORMALIZE_USD, MODEL, claudeUsd, eur, type UnitPrices } from "../_shared/costs.ts";
import { PROMPT_VERSION, requestParams, toPosting, type AdInput, type Answer } from "../_shared/normalize.ts";
import { normalizeContext, rawSelect, type RawForModel } from "../_shared/context.ts";
import { fromRaw } from "../_shared/sources.ts";
import { plainText } from "../_shared/text.ts";

const VISIBILITY_S = 26 * 3600;
const MAX_TRIES = 3;

export function adInput(r: RawForModel): AdInput {
  const c = fromRaw(r.source, r.source_id, r.payload);
  return {
    title: r.title,
    company: r.company,
    location: r.location,
    text: plainText(c?.text ?? ""),
    pay: c?.pay ?? null,
    companyInfo: { employees: r.employees, revenueEur: r.revenue_eur == null ? null : Number(r.revenue_eur), ateco: r.ateco, group: r.is_group, industry: c?.companyInfo?.industry },
  };
}

async function excludeIds(ids: number[], reason: string) {
  for (const id of ids)
    await sql`select market.save_posting(${id}, ${sql.json({ status: "excluded", excluded_reason: reason, prompt_version: PROMPT_VERSION })})`;
}

async function collect(prices: UnitPrices) {
  const open = await sql<{ id: string; raw_ids: string[]; msg_ids: string[]; run_id: string | null }[]>`
    select id, raw_ids, msg_ids, run_id from market.llm_batches where status = 'submitted' order by submitted_at`;
  const done = { saved: 0, excluded: 0, failed: 0, cost: 0 };
  for (const b of open) {
    const batch = await claude().messages.batches.retrieve(b.id);
    if (batch.processing_status !== "ended") continue;
    const rows = await sql<{ id: string; company_info: boolean }[]>`
      select r.id, (c.employees is not null or c.revenue_eur is not null) as company_info
      from market.raw_postings r left join market.companies c on c.key = r.company_key where r.id = any(${b.raw_ids}::bigint[])`;
    const withCompany = new Map(rows.map((r) => [r.id, r.company_info]));
    const [{ ids: roleIds }] = await sql<{ ids: string[] }[]>`select coalesce(array_agg(id), '{}') ids from market.roles where merged_into is null`;
    const known = new Set(roleIds);
    const okMsgs: number[] = [];
    let usd = 0;
    for await (const res of await claude().messages.batches.results(b.id)) {
      const rawId = Number(res.custom_id.replace(/^raw-/, ""));
      const msgIdx = b.raw_ids.findIndex((id) => Number(id) === rawId);
      const msgId = Number(b.msg_ids[msgIdx]);
      if (res.result.type !== "succeeded") {
        done.failed++;
        continue;
      }
      const m = res.result.message;
      const cost = claudeUsd(m.usage, true);
      usd += cost;
      if (m.stop_reason === "refusal" || m.stop_reason === "max_tokens") {
        await excludeIds([rawId], m.stop_reason === "refusal" ? "rifiutato_dal_modello" : "risposta_troncata");
        done.excluded++;
        okMsgs.push(msgId);
        continue;
      }
      const text = m.content.find((c) => c.type === "text");
      let answer: Answer;
      try {
        answer = JSON.parse(text && "text" in text ? text.text : "");
      } catch {
        done.failed++;
        continue;
      }
      const row = toPosting(answer, known);
      await sql`select market.save_posting(${rawId}, ${sql.json({
        ...row,
        company_context: withCompany.get(String(rawId)) ?? false,
        model: MODEL,
        prompt_version: PROMPT_VERSION,
        cost_eur: eur(cost, prices),
      } as never)})`;
      if (row.status === "ok") done.saved++;
      else done.excluded++;
      okMsgs.push(msgId);
    }
    if (okMsgs.length) await sql`select market.queue_delete('market_normalize', ${okMsgs}::bigint[])`;
    const costEur = eur(usd, prices);
    done.cost += costEur;
    await settle("anthropic", `batch:${b.id}`, costEur);
    await sql`update market.llm_batches set status = 'ended', ended_at = now(), cost_eur = ${costEur},
              counts = ${sql.json(batch.request_counts as never)} where id = ${b.id}`;
    if (b.run_id) await sql`update market.runs set cost_eur = cost_eur + ${costEur} where id = ${b.run_id}`;
  }
  return done;
}

async function submit(prices: UnitPrices) {
  const size = Number(await setting("normalize_batch_size", 300));
  const msgs = await sql<{ msg_id: string; read_ct: number; message: { raw_id: number } }[]>`
    select * from market.queue_read('market_normalize', ${VISIBILITY_S}, ${size})`;
  if (!msgs.length) return { submitted: 0 };
  // too many tries: excluded for good
  const tired = msgs.filter((m) => m.read_ct > MAX_TRIES);
  if (tired.length) {
    await excludeIds(tired.map((m) => m.message.raw_id), "errore_normalizzazione");
    await sql`select market.queue_delete('market_normalize', ${tired.map((m) => Number(m.msg_id))}::bigint[])`;
  }
  const live = msgs.filter((m) => m.read_ct <= MAX_TRIES);
  const raws = await rawSelect(sql, live.map((m) => m.message.raw_id));
  // removed, duplicate or hand-corrected meanwhile: nothing to do
  const keep = await sql<{ id: string }[]>`
    select r.id from market.raw_postings r left join market.postings p on p.raw_id = r.id
    where r.id = any(${raws.map((r) => r.id)}::bigint[]) and not r.removed and r.duplicate_of is null and not coalesce(p.manual_override, false)`;
  const keepIds = new Set(keep.map((k) => k.id));
  const drop = live.filter((m) => !keepIds.has(String(m.message.raw_id)));
  if (drop.length) await sql`select market.queue_delete('market_normalize', ${drop.map((m) => Number(m.msg_id))}::bigint[])`;
  const todo = raws.filter((r) => keepIds.has(r.id));
  if (!todo.length) return { submitted: 0 };

  const runId = await startRun("normalize", "anthropic", null);
  const est = eur(ESTIMATED_NORMALIZE_USD * todo.length, prices);
  const ref = `submit:${runId}`;
  const ok = await reserve("anthropic", est, ref, runId);
  if (ok !== "ok") {
    // over budget: the ads come back to the queue at once and wait for tomorrow's budget
    await sql`select pgmq.set_vt('market_normalize', m, 0) from unnest(${live.map((m) => Number(m.msg_id))}::bigint[]) m`;
    await finishRun(runId!, "budget", { read: todo.length }, ["Budget giornaliero raggiunto: normalizzazione rimandata"]);
    return { submitted: 0, budget: true };
  }
  const ctx = await normalizeContext(sql);
  let batch;
  try {
    batch = await claude().messages.batches.create({
      requests: todo.map((r) => ({ custom_id: `raw-${r.id}`, params: requestParams(ctx.text, adInput(r)) as never })),
    });
  } catch (e) {
    await release("anthropic", ref);
    await sql`select pgmq.set_vt('market_normalize', m, 0) from unnest(${live.map((m) => Number(m.msg_id))}::bigint[]) m`;
    await finishRun(runId!, "error", { read: todo.length, errors: 1 }, [`Claude batch: ${e instanceof Error ? e.message : String(e)}`]);
    return { submitted: 0, error: true };
  }
  const msgOf = new Map(live.map((m) => [String(m.message.raw_id), Number(m.msg_id)]));
  await sql`insert into market.llm_batches (id, run_id, raw_ids, msg_ids)
            values (${batch.id}, ${runId}, ${todo.map((r) => Number(r.id))}::bigint[], ${todo.map((r) => msgOf.get(r.id)!)}::bigint[])`;
  // the reservation moves to the batch: settled with the real cost when it ends
  await sql`update market.cost_ledger set ref = ${`batch:${batch.id}`} where provider = 'anthropic' and ref = ${ref}`;
  await finishRun(runId!, "ok", { read: todo.length, inserted: todo.length, skipped: drop.length }, [], { batch: batch.id, zero_ok: true });
  return { submitted: todo.length, batch: batch.id };
}

Deno.serve((req) =>
  guard(async () => {
    const denied = internalOnly(req);
    if (denied) return denied;
    const prices = { ...DEFAULT_PRICES, ...(await setting<Partial<UnitPrices>>("prices", {})) };
    const collected = await collect(prices);
    const submitted = await submit(prices);
    return json({ collected, submitted });
  }),
);
