/** Requests to the functions: pg_cron (internal secret), Apify (webhook secret), Spark admin (admin secret). */
import { sameSecret } from "./sources.ts";

export const env = (k: string) => Deno.env.get(k) ?? "";

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Calls from pg_cron (market.invoke) carry x-market-secret = MARKET_INTERNAL_SECRET. */
export function internalOnly(req: Request): Response | null {
  return sameSecret(req.headers.get("x-market-secret"), env("MARKET_INTERNAL_SECRET")) ? null : json({ error: "forbidden" }, 403);
}

/** Runs `work` and turns a crash into a 500 with the message (logged). */
export async function guard(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}
