import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import {
  LOGIN_CODE_MAX_ATTEMPTS,
  PENDING_COOKIE,
  TWOFA_COOKIE,
  TWOFA_TTL_S,
  cookieOptions,
  loginCodeHash,
  sameHash,
  signToken,
  verifyToken,
} from "../../auth/twofa";
import { getSupabaseAdmin } from "../../supabase/admin";
import { getSupabaseServer } from "../../supabase/server";
import { logActivity } from "../activity";

type LoginCode = { h: string; exp: number; n: number };

/**
 * Step 2: check the emailed 6-digit code for the user whose password was just checked (hash on the account,
 * at most LOGIN_CODE_MAX_ATTEMPTS wrong tries), then open the session with a one-time magic-link token.
 */
export async function POST(request: NextRequest) {
  const jar = await cookies();
  const pending = await verifyToken<{ uid: string; email: string }>(jar.get(PENDING_COOKIE)?.value);
  if (!pending) return NextResponse.json({ error: "expired" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { code?: string };
  const token = String(body.code ?? "").replace(/\D/g, "");
  if (token.length !== 6) return NextResponse.json({ error: "code" }, { status: 400 });

  const admin = getSupabaseAdmin();
  const { data: found } = await admin.auth.admin.getUserById(pending.uid);
  const saved = found.user?.app_metadata?.login_code as LoginCode | null | undefined;
  if (!found.user || !saved || saved.exp < Date.now() / 1000 || saved.n >= LOGIN_CODE_MAX_ATTEMPTS)
    return NextResponse.json({ error: "code" }, { status: 401 });
  if (!sameHash(saved.h, await loginCodeHash(pending.uid, token))) {
    await admin.auth.admin.updateUserById(pending.uid, { app_metadata: { login_code: { ...saved, n: saved.n + 1 } } });
    return NextResponse.json({ error: "code" }, { status: 401 });
  }
  // single use
  await admin.auth.admin.updateUserById(pending.uid, { app_metadata: { login_code: null } });

  // open the session: one-time token generated now on the server (Supabase sends no email)
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: pending.email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    const rate = /rate limit|too many|seconds/i.test(linkError?.message ?? "");
    return NextResponse.json({ error: rate ? "rate" : "code" }, { status: rate ? 429 : 500 });
  }
  const supabase = await getSupabaseServer(); // writes the session cookies on success
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (error || !data.user) {
    const rate = /rate limit|too many/i.test(error?.message ?? "");
    return NextResponse.json({ error: rate ? "rate" : "code" }, { status: rate ? 429 : 401 });
  }
  if (data.user.id !== pending.uid) {
    await supabase.auth.signOut({ scope: "local" });
    return NextResponse.json({ error: "code" }, { status: 401 });
  }

  jar.set(TWOFA_COOKIE, await signToken({ sub: data.user.id }, TWOFA_TTL_S), cookieOptions(TWOFA_TTL_S));
  jar.delete(PENDING_COOKIE);
  // multi-tenant apps: the company is on the account (set at registration)
  const tenant = data.user.app_metadata?.tenant;
  logActivity({ tenant: typeof tenant === "string" && tenant ? tenant : undefined, email: pending.email, action: "login" });
  return NextResponse.json({ ok: true });
}
