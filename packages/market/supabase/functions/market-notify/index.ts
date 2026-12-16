/**
 * E-mails to MARKET_ALERT_EMAIL (SendGrid):
 * - "check" (every morning): runs that failed, read zero rows or stopped on the budget since the last
 *   check (each run mailed once), plus jobs that didn't run at all last night;
 * - "weekly" (Monday): ads collected per source, how many with a pay, roles above the threshold, costs
 *   of the week per provider, active quality alerts.
 */
import { sql } from "../_shared/db.ts";
import { sendMail } from "../_shared/email.ts";
import { guard, internalOnly, json } from "../_shared/http.ts";

const NIGHTLY = ["collect-plan", "enrich", "internal", "benchmarks"];
const fmt = (n: unknown, d = 0) => Number(n ?? 0).toLocaleString("it-IT", { maximumFractionDigits: d, minimumFractionDigits: d });
const LABEL: Record<string, string> = { error: "errore", zero: "zero righe", budget: "budget raggiunto" };

async function check() {
  const bad = await sql<{ id: string; job: string; source: string | null; status: string; started_at: Date; errors: string[]; rows_read: number }[]>`
    select id, job, source, status, started_at, errors, rows_read from market.runs
    where status in ('error', 'zero', 'budget') and notified_at is null and started_at > now() - interval '3 days' order by started_at`;
  const ran = await sql<{ job: string }[]>`select distinct job from market.runs where started_at > now() - interval '26 hours'`;
  const missing = NIGHTLY.filter((j) => !ran.some((r) => r.job === j));
  const stuck = await sql<{ n: number }[]>`select count(*)::int n from market.llm_batches where status = 'submitted' and submitted_at < now() - interval '26 hours'`;
  if (!bad.length && !missing.length && !stuck[0]!.n) return { sent: false };
  const lines = [
    ...(bad.length ? ["## Esecuzioni con problemi"] : []),
    ...bad.flatMap((r) => [
      `${r.started_at.toLocaleString("it-IT", { timeZone: "Europe/Rome" })} · ${r.job}${r.source ? ` (${r.source})` : ""} · ${LABEL[r.status] ?? r.status} · righe lette ${r.rows_read}`,
      ...(r.errors ?? []).slice(0, 5).map((e) => `   ${e}`),
    ]),
    ...(missing.length ? ["## Job non eseguiti nelle ultime 26 ore", missing.join(", ")] : []),
    ...(stuck[0]!.n ? ["## Batch Claude fermi da più di 26 ore", `${stuck[0]!.n} batch`] : []),
  ];
  await sendMail(`Spark Mercato · ${bad.length + missing.length} problemi nelle esecuzioni`, lines);
  if (bad.length) await sql`update market.runs set notified_at = now() where id = any(${bad.map((b) => b.id)}::bigint[])`;
  return { sent: true, runs: bad.length, missing };
}

async function weekly() {
  const perSource = await sql<{ source: string; collected: number; with_pay: number; valid: number; excluded: number }[]>`
    select r.source, count(*)::int collected, count(*) filter (where r.pay_signal and r.duplicate_of is null)::int with_pay,
      count(p.*) filter (where p.status = 'ok')::int valid, count(p.*) filter (where p.status = 'excluded')::int excluded
    from market.raw_postings r left join market.postings p on p.raw_id = r.id
    where r.collected_at > now() - interval '7 days' group by r.source order by r.source`;
  const reasons = await sql<{ reason: string; n: number }[]>`
    select p.excluded_reason reason, count(*)::int n from market.postings p join market.raw_postings r on r.id = p.raw_id
    where p.status = 'excluded' and r.collected_at > now() - interval '7 days' group by 1 order by 2 desc limit 8`;
  const [roles] = await sql<{ active: number; above: number }[]>`
    select count(*) filter (where s.status = 'attivo')::int active, count(*) filter (where s.status = 'attivo' and st.above_threshold)::int above
    from market.search_roles s left join market.search_role_stats st on st.search_role_id = s.id`;
  const costs = await sql<{ provider: string; eur: number }[]>`
    select provider, sum(cost_eur)::float eur from market.cost_ledger where day > (now() at time zone 'Europe/Rome')::date - 7 group by provider order by provider`;
  const alerts = await sql<{ kind: string; n: number }[]>`select kind, count(*)::int n from market.quality_alerts where active group by kind order by kind`;
  const total = costs.reduce((s, c) => s + c.eur, 0);
  const valid = perSource.reduce((s, r) => s + r.valid, 0);
  await sendMail(`Spark Mercato · settimana: ${fmt(perSource.reduce((s, r) => s + r.collected, 0))} annunci, ${roles!.above}/${roles!.active} ruoli sopra soglia`, [
    "## Annunci raccolti negli ultimi 7 giorni",
    ...perSource.map((s) => `${s.source}: ${fmt(s.collected)} raccolti · ${fmt(s.with_pay)} con RAL · ${fmt(s.valid)} validi · ${fmt(s.excluded)} esclusi`),
    ...(reasons.length ? ["Motivi di esclusione: " + reasons.map((r) => `${r.reason} ${r.n}`).join(", ")] : []),
    "## Ruoli",
    `${roles!.above} ruoli attivi su ${roles!.active} hanno un benchmark Italia pubblicato (sopra soglia)`,
    "## Costi della settimana",
    ...costs.map((c) => `${c.provider}: ${fmt(c.eur, 2)} €`),
    `Totale: ${fmt(total, 2)} €${valid ? ` · ${fmt((total / valid) * 1000, 2)} € ogni 1.000 annunci validi` : ""}`,
    "## Alert di qualità attivi",
    ...(alerts.length ? alerts.map((a) => `${a.kind}: ${a.n}`) : ["Nessuno"]),
  ]);
  return { sent: true };
}

Deno.serve((req) =>
  guard(async () => {
    const denied = internalOnly(req);
    if (denied) return denied;
    const body = (await req.json().catch(() => ({}))) as { mode?: string };
    return json(body.mode === "weekly" ? await weekly() : await check());
  }),
);
