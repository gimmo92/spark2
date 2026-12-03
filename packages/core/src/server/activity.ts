import "server-only";
import { after } from "next/server";
import { isStaff } from "../auth/access";
import { getSupabaseAdmin } from "../supabase/admin";
import type { ActivityEvent } from "../spark/activity";

/** Server-only collection of the product analytics shown in the Spark panel (never served by /api/data). */
export const ACTIVITY = "_activity";

/** Saves made by one user on one collection within this window are merged into one event. */
const BUCKET_MS = 30 * 60 * 1000;

type Where = { tenant?: string; email: string; staff?: boolean };

const tenantCol = (tenant: string | undefined) => (tenant === undefined ? {} : { tenant });

/**
 * Logs what a user did (product analytics for Spark staff), after the response is sent: a failure
 * never breaks the request. `tenant`: the caller's tenant in multi-tenant apps, undefined otherwise.
 * Actions: "login", "register", "invite", "ai:<feature>" (detail = role, file…). Data saves go through
 * `logDataChanges`.
 */
export function logActivity(e: Where & { action: string; detail?: string }) {
  const at = new Date().toISOString();
  const data: ActivityEvent = {
    at,
    email: e.email,
    action: e.action,
    ...(e.detail && { detail: e.detail.slice(0, 160) }),
    ...((e.staff ?? isStaff(e.email)) && { staff: true }),
  };
  defer(async () => {
    const { error } = await getSupabaseAdmin()
      .from("app_data")
      .insert({ collection: ACTIVITY, id: `${at}:${crypto.randomUUID()}`, data, updated_at: at, updated_by: e.email, ...tenantCol(e.tenant) });
    if (error) console.error("activity", error.message);
  });
}

/**
 * A person opened the app (data loaded by /api/data): one event per person and day (the first visit),
 * so people with a session still open count as active without logging in again. One write, no read.
 */
export function logVisit(w: Where) {
  const at = new Date().toISOString();
  const data: ActivityEvent = { at, email: w.email, action: "visit", ...((w.staff ?? isStaff(w.email)) && { staff: true }) };
  defer(async () => {
    const { error } = await getSupabaseAdmin()
      .from("app_data")
      .upsert(
        { collection: ACTIVITY, id: `visit:${w.email.toLowerCase()}:${at.slice(0, 10)}`, data, updated_at: at, updated_by: w.email, ...tenantCol(w.tenant) },
        { onConflict: w.tenant === undefined ? "collection,id" : "tenant,collection,id", ignoreDuplicates: true },
      );
    if (error) console.error("activity", error.message);
  });
}

export interface CollectionChanges {
  created: number;
  updated: number;
  deleted: number;
  /** Names of the records created (name / title of the record, or the id for settings docs). */
  names: string[];
}

/**
 * Data saved through /api/data, per collection: merged into one event per user, collection and
 * half hour (the app autosaves every edit), with the counts of records created / changed / deleted.
 */
export function logDataChanges(w: Where, changes: Map<string, CollectionChanges>) {
  if (!changes.size) return;
  defer(async () => {
    const db = getSupabaseAdmin().from("app_data");
    const now = new Date();
    const bucket = Math.floor(now.getTime() / BUCKET_MS);
    const ids = new Map([...changes.keys()].map((c) => [`data:${w.email}:${c}:${bucket}`, c]));
    const q = db.select("id, data").eq("collection", ACTIVITY).in("id", [...ids.keys()]);
    const { data: prev, error } = await (w.tenant === undefined ? q : q.eq("tenant", w.tenant));
    if (error) return console.error("activity", error.message);
    const old = new Map((prev ?? []).map((r) => [r.id as string, r.data as ActivityEvent]));
    const at = now.toISOString();
    const rows = [...ids].map(([id, c]) => {
      const ch = changes.get(c)!;
      const p = old.get(id);
      const data: ActivityEvent = {
        at: p?.at ?? at,
        last: at,
        email: w.email,
        action: "data",
        collection: c,
        created: (p?.created ?? 0) + ch.created,
        updated: (p?.updated ?? 0) + ch.updated,
        deleted: (p?.deleted ?? 0) + ch.deleted,
        ...([...(p?.names ?? []), ...ch.names].length && { names: [...new Set([...(p?.names ?? []), ...ch.names])].slice(0, 5) }),
        ...((w.staff ?? isStaff(w.email)) && { staff: true }),
      };
      return { collection: ACTIVITY, id, data, updated_at: at, updated_by: w.email, ...tenantCol(w.tenant) };
    });
    const { error: e2 } = await db.upsert(rows, { onConflict: w.tenant === undefined ? "collection,id" : "tenant,collection,id" });
    if (e2) console.error("activity", e2.message);
  });
}

/** Runs after the response (Next `after`); outside a request scope it just runs. */
function defer(fn: () => Promise<unknown>) {
  const run = () => fn().catch((err) => console.error("activity", err));
  try {
    after(run);
  } catch {
    void run();
  }
}
