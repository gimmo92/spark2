import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { TWOFA_COOKIE, TWOFA_TTL_S, authSecretConfigured, cookieOptions, signToken } from "../../auth/twofa";
import { getSupabaseServer } from "../../supabase/server";
import { SPARK_ACCESS_FLAG } from "../../auth/access";
import { adminConfigured, getSupabaseAdmin } from "../../supabase/admin";
import { logActivity } from "../activity";

const norm = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");

function sameCode(a: string, b: string) {
  const x = norm(a);
  const y = norm(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/**
 * Registration is only possible with the code sent from the app (public.registration_invites).
 * The user picks the password; the invite is marked as used but the code is kept for the profile.
 * With `termsVersion` the user must accept that version of the terms (`RegisterForm terms`): the
 * acceptance is stored on the account (`app_metadata.terms`) and in `app_data` collection `_legal`
 * (never served by /api/data).
 */
export function createRegisterRoute(opts: { termsVersion?: string } = {}) {
  return { POST: (request: NextRequest) => register(request, opts.termsVersion) };
}

export const { POST } = createRegisterRoute();

async function register(request: NextRequest, termsVersion: string | undefined) {
  if (!adminConfigured()) return NextResponse.json({ error: "config", missing: ["SUPABASE_SERVICE_ROLE_KEY"] }, { status: 500 });

  const body = (await request.json().catch(() => ({}))) as { email?: string; code?: string; password?: string; terms?: string };
  const email = String(body.email ?? "").trim().toLowerCase();
  const code = String(body.code ?? "");
  const password = String(body.password ?? "");
  if (!/^\S+@\S+\.\S+$/.test(email)) return NextResponse.json({ error: "email" }, { status: 400 });
  if (password.length < 8) return NextResponse.json({ error: "weak" }, { status: 400 });
  if (termsVersion && body.terms !== termsVersion) return NextResponse.json({ error: "terms" }, { status: 400 });

  const admin = getSupabaseAdmin();
  const { data: invite, error: lookupError } = await admin
    .from("registration_invites")
    .select("*")
    .eq("email", email)
    .maybeSingle();
  if (lookupError) return NextResponse.json({ error: "config", missing: ["tabella registration_invites"], detail: lookupError.code }, { status: 500 });
  // same answer for "no invite" and "wrong code"
  if (!invite || !sameCode(invite.code, code)) return NextResponse.json({ error: "invalid_code" }, { status: 403 });
  if (invite.registered_at) return NextResponse.json({ error: "exists" }, { status: 409 });

  const markRegistered = () => admin.from("registration_invites").update({ registered_at: new Date().toISOString() }).eq("email", email);

  const acceptedAt = new Date().toISOString();
  const terms = termsVersion ? { version: termsVersion, acceptedAt } : undefined;
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { [SPARK_ACCESS_FLAG]: true, ...(invite.tenant && { tenant: invite.tenant }), ...(terms && { terms }) },
  });
  if (error || !created.user) {
    if (/already|exists|registered/i.test(error?.message ?? "")) {
      await markRegistered();
      return NextResponse.json({ error: "exists" }, { status: 409 });
    }
    if (/password/i.test(error?.message ?? "")) return NextResponse.json({ error: "weak", message: error?.message }, { status: 400 });
    return NextResponse.json({ error: "unknown" }, { status: 500 });
  }

  await markRegistered();
  if (terms) {
    // audit trail of who accepted which version (the account keeps it too)
    const { error: logError } = await admin.from("app_data").upsert({
      collection: "_legal",
      id: email,
      data: { id: email, email, ...terms, ...(invite.tenant && { tenant: invite.tenant }) },
      updated_at: acceptedAt,
      updated_by: email,
      ...(invite.tenant !== undefined && { tenant: invite.tenant ?? "" }),
    });
    if (logError) console.error("terms acceptance not logged", logError.code);
  }
  logActivity({ tenant: invite.tenant || undefined, email, action: "register" });
  return NextResponse.json({ ok: true, session: await openSession(email, password, created.user.id) });
}

/**
 * Logs the new user straight in: the registration code reached their mailbox, so it already proves the
 * email (the second factor of a normal login). Session cookies + `spark_2fa`; false = go through login.
 */
async function openSession(email: string, password: string, uid: string) {
  if (!authSecretConfigured()) return false;
  try {
    const supabase = await getSupabaseServer(); // writes the session cookies on success
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || data.user?.id !== uid) return false;
    (await cookies()).set(TWOFA_COOKIE, await signToken({ sub: uid }, TWOFA_TTL_S), cookieOptions(TWOFA_TTL_S));
    return true;
  } catch (e) {
    console.error("auto login after registration failed", e);
    return false;
  }
}
