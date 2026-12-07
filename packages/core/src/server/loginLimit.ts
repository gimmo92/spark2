import "server-only";
import { getSupabaseAdmin } from "../supabase/admin";

/**
 * Lockout after repeated wrong passwords (Supabase's own limit sees only the server's IP). Counters live in
 * `app_data` collection `_login` (server-only, never served by /api/data; multi-tenant: tenant ""), one row per
 * email and one per client IP: after MAX_EMAIL / MAX_IP failures within WINDOW the login is refused until the
 * window ends. A successful password check clears the email's counter.
 */
const COLLECTION = "_login";
const WINDOW_MS = 15 * 60 * 1000;
export const MAX_EMAIL = 5;
const MAX_IP = 20;

type Counter = { n: number; since: number };

const keys = (email: string, ip: string) => [
  { id: `email:${email}`, max: MAX_EMAIL },
  ...(ip ? [{ id: `ip:${ip}`, max: MAX_IP }] : []),
];

async function read(id: string): Promise<Counter | undefined> {
  const { data } = await getSupabaseAdmin().from("app_data").select("data").eq("collection", COLLECTION).eq("id", id).maybeSingle();
  const c = data?.data as Counter | undefined;
  return c && Date.now() - c.since < WINDOW_MS ? c : undefined;
}

async function write(id: string, c: Counter) {
  const db = getSupabaseAdmin();
  const row = { data: c, updated_at: new Date().toISOString(), updated_by: "login" };
  // no upsert: single- and multi-tenant tables have different primary keys (the tenant column defaults to "")
  const { data } = await db.from("app_data").update(row).eq("collection", COLLECTION).eq("id", id).select("id");
  if (!data?.length) await db.from("app_data").insert({ collection: COLLECTION, id, ...row });
}

/** The client's IP as seen by Vercel. */
export function clientIp(headers: Headers) {
  return (headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || headers.get("x-real-ip") || "";
}

/** Minutes left when the email or the IP is locked, else 0. Never blocks the login on a storage error. */
export async function lockedMinutes(email: string, ip: string) {
  try {
    let left = 0;
    for (const k of keys(email, ip)) {
      const c = await read(k.id);
      if (c && c.n >= k.max) left = Math.max(left, Math.ceil((c.since + WINDOW_MS - Date.now()) / 60000));
    }
    return left;
  } catch {
    return 0;
  }
}

/** Counts a wrong password for the email and the IP. */
export async function recordFailure(email: string, ip: string) {
  try {
    for (const k of keys(email, ip)) {
      const c = await read(k.id);
      await write(k.id, c ? { ...c, n: c.n + 1 } : { n: 1, since: Date.now() });
    }
  } catch (e) {
    console.error("login limit", e);
  }
}

/** Password right: the email starts again from zero. */
export async function clearFailures(email: string) {
  try {
    await getSupabaseAdmin().from("app_data").delete().eq("collection", COLLECTION).eq("id", `email:${email}`);
  } catch {
    /* ignore */
  }
}
