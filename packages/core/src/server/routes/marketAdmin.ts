import { NextResponse, type NextRequest } from "next/server";
import { requireStaff } from "../../auth/staff";
import { SUPABASE_URL } from "../../supabase/env";

/** Edge Function of the market engine (packages/market): its own Supabase project URL, or this app's. */
const functionUrl = () => `${(process.env.MARKET_FUNCTIONS_URL || `${SUPABASE_URL}/functions/v1`).replace(/\/$/, "")}/market-admin`;
const configured = () => Boolean(process.env.MARKET_ADMIN_SECRET && (process.env.MARKET_FUNCTIONS_URL || SUPABASE_URL));

/**
 * /api/market: "Ruoli di mercato" of the Pannello Spark. Spark staff only (checked here, on the
 * server); the request goes to the Edge Function `market-admin` with MARKET_ADMIN_SECRET and the staff
 * email, which the function writes to its audit log. Customers never reach it.
 */
export async function GET() {
  const auth = await requireStaff();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ configured: configured() });
}

export async function POST(request: NextRequest) {
  const auth = await requireStaff();
  if (auth instanceof NextResponse) return auth;
  if (!configured()) return NextResponse.json({ error: "market_config" }, { status: 503 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.action !== "string") return NextResponse.json({ error: "action" }, { status: 400 });
  const r = await fetch(functionUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-market-admin-secret": process.env.MARKET_ADMIN_SECRET!, "x-market-actor": auth.email },
    body: JSON.stringify(body),
    cache: "no-store",
  }).catch(() => null);
  if (!r) return NextResponse.json({ error: "market_unreachable" }, { status: 502 });
  const out = await r.json().catch(() => ({ error: "market_unreachable" }));
  return NextResponse.json(out, { status: r.status });
}
