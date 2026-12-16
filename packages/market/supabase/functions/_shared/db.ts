/**
 * Database access of the functions: a direct Postgres connection (SUPABASE_DB_URL, set by Supabase in
 * every Edge Function), so the `market` schema never needs to be exposed by the Data API.
 */
import postgres from "postgres";

export const sql = postgres(Deno.env.get("SUPABASE_DB_URL") ?? "", { prepare: false, max: 3, idle_timeout: 20, onnotice: () => {} });
export type Sql = typeof sql;
/** A value stored as jsonb. */
export const j = (v: unknown) => sql.json(v as never);

export async function setting<T = unknown>(key: string, fallback: T): Promise<T> {
  const [row] = await sql<{ value: T }[]>`select value from market.settings where key = ${key}`;
  return row ? row.value : fallback;
}

/** A job starts (null = already done today under the same key). */
export async function startRun(job: string, source: string | null, key: string | null, meta: Record<string, unknown> = {}) {
  const [row] = await sql<{ id: string | null }[]>`select market.start_run(${job}, ${source}, ${key}, ${j(meta)}) as id`;
  return row?.id ? Number(row.id) : null;
}

export interface Counts {
  read?: number;
  inserted?: number;
  skipped?: number;
  errors?: number;
}

export async function finishRun(id: number, status: "ok" | "error" | "budget" | "skipped", counts: Counts, errors: string[] = [], meta: Record<string, unknown> = {}) {
  await sql`select market.finish_run(${id}, ${status}, ${j(counts)}, ${j(errors.slice(0, 50))}, ${j(meta)})`;
}

/** Before a paid call: "ok" (call it), "done" (already paid: skip), "over" (budget of the day used up). */
export async function reserve(provider: string, estEur: number, ref: string, runId: number | null, searchRoleId: number | null = null) {
  const [row] = await sql<{ r: "ok" | "done" | "over" }[]>`select market.reserve(${provider}, ${estEur}, ${ref}, ${runId}, ${searchRoleId}) as r`;
  return row!.r;
}

export async function settle(provider: string, ref: string, eur: number, units: number | null = null) {
  await sql`select market.settle(${provider}, ${ref}, ${eur}, ${units})`;
}

/** Spent today by one search role on a provider (its share of the provider's cap). */
export async function spentByRole(provider: string, searchRoleId: number) {
  const [row] = await sql<{ s: string }[]>`
    select coalesce(sum(cost_eur), 0) as s from market.cost_ledger
    where provider = ${provider} and search_role_id = ${searchRoleId} and day = (now() at time zone 'Europe/Rome')::date`;
  return Number(row?.s ?? 0);
}

export async function audit(actor: string, action: string, entity: string, entityId: string | number | null, before: unknown, after: unknown) {
  await sql`insert into market.audit_log (actor, action, entity, entity_id, before, after)
            values (${actor}, ${action}, ${entity}, ${entityId == null ? null : String(entityId)}, ${before == null ? null : sql.json(before as never)}, ${after == null ? null : sql.json(after as never)})`;
}

export const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });

/** A reserved call that failed before costing anything: the reservation goes, so a retry can pay. */
export async function release(provider: string, ref: string) {
  await sql`delete from market.cost_ledger where provider = ${provider} and ref = ${ref} and estimated`;
}
