import { sentAt as sentAtOf } from "../../people/invites";
import { publicOrigin } from "../publicUrl";
import { cookies } from "next/headers";
import { NextResponse, after, type NextRequest } from "next/server";
import { newInviteCode } from "../../auth/inviteCode";
import { requireStaff } from "../../auth/staff";
import { TENANT_COOKIE } from "../../auth/tenant";
import { cookieOptions } from "../../auth/twofa";
import { sendInviteEmail, sendgridConfigured } from "../../email/sendgrid";
import { ADMIN_LEVEL } from "../../access/permissions";
import type { User } from "../../people/data";
import type { AccessConfig } from "../../access/permissions";
import type { TenantDTO, TenantUserDTO } from "../../people/tenants";
import { getSupabaseAdmin } from "../../supabase/admin";

/** Multi-tenant apps only: tenants are managed by Spark staff (SPARK_STAFF_EMAILS). */
const staffOnly = requireStaff;

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32) || "azienda";

/**
 * Every tenant with its number of users, and the one the staff member is working on.
 * `?users=<tenant id>`: that tenant's users with their account state (invite, registration, terms).
 */
export async function GET(request: NextRequest) {
  const auth = await staffOnly();
  if (auth instanceof NextResponse) return auth;
  const db = getSupabaseAdmin();
  const usersOf = request.nextUrl.searchParams.get("users");
  if (usersOf) return tenantUsers(usersOf);
  const [{ data: tenants, error }, { data: users, error: e2 }, { data: interest }] = await Promise.all([
    db.from("tenants").select("id, name, plan, created_at").order("created_at", { ascending: false }),
    db.from("app_data").select("tenant").eq("collection", "users").limit(100000),
    db.from("app_data").select("tenant, data").eq("collection", "_interest").limit(10000),
  ]);
  if (error || e2) return NextResponse.json({ error: "config" }, { status: 503 });
  const count = new Map<string, number>();
  for (const u of users ?? []) count.set(u.tenant as string, (count.get(u.tenant as string) ?? 0) + 1);
  const clicks = new Map<string, NonNullable<TenantDTO["interest"]>>();
  for (const r of interest ?? []) {
    const d = r.data as NonNullable<TenantDTO["interest"]>[number];
    if (d?.id && d.count) clicks.set(r.tenant as string, [...(clicks.get(r.tenant as string) ?? []), d]);
  }
  const list: TenantDTO[] = (tenants ?? []).map((t) => ({
    ...(t as Omit<TenantDTO, "users">),
    users: count.get(t.id as string) ?? 0,
    ...(clicks.get(t.id as string) && { interest: clicks.get(t.id as string) }),
  }));
  return NextResponse.json({ tenants: list, current: (await cookies()).get(TENANT_COOKIE)?.value ?? "" });
}

async function tenantUsers(tenant: string) {
  const db = getSupabaseAdmin();
  const [users, access, invites, legal] = await Promise.all([
    db.from("app_data").select("data").eq("tenant", tenant).eq("collection", "users").limit(10000),
    db.from("app_data").select("data").eq("tenant", tenant).eq("collection", "settings").eq("id", "access").maybeSingle(),
    db.from("registration_invites").select("email, sent_at, registered_at").eq("tenant", tenant),
    db.from("app_data").select("data").eq("tenant", tenant).eq("collection", "_legal"),
  ]);
  if (users.error || invites.error) return NextResponse.json({ error: "config" }, { status: 503 });
  const levels = new Map(((access.data?.data as AccessConfig | undefined)?.levels ?? []).map((l) => [l.id, l.name]));
  const invite = new Map((invites.data ?? []).map((i) => [String(i.email).toLowerCase(), i]));
  const terms = new Map((legal.data ?? []).map((r) => [String((r.data as { email?: string }).email ?? "").toLowerCase(), String((r.data as { version?: string }).version ?? "")]));
  const list: TenantUserDTO[] = (users.data ?? []).map((r) => {
    const u = r.data as User;
    const email = (u.email ?? "").toLowerCase();
    const inv = invite.get(email);
    return {
      id: u.id,
      name: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || email,
      email,
      level: levels.get(u.level) ?? (u.level === ADMIN_LEVEL ? "Amministratore" : u.level === "MANAGER" ? "Manager" : u.level === "UTENTE" ? "Utente" : u.level),
      active: u.status !== "disattivato",
      account: inv?.registered_at ? "registrato" : sentAtOf(inv?.sent_at as string | undefined) ? "invitato" : "senza invito",
      ...(sentAtOf(inv?.sent_at as string | undefined) && { invitedAt: inv!.sent_at as string }),
      ...(inv?.registered_at && { registeredAt: inv.registered_at as string }),
      ...(terms.get(email) && { terms: terms.get(email) }),
    };
  });
  list.sort((a, b) => a.name.localeCompare(b.name, "it"));
  return NextResponse.json({ users: list });
}

/**
 * `POST { invite: { tenant, email } }`: staff (re)send the registration invite to a user of a company
 * (Spark panel → user list). The code is created once and reused; registered accounts are refused.
 */
async function sendTenantInvite(request: NextRequest, staffEmail: string, tenant: string, email: string) {
  if (!sendgridConfigured()) return NextResponse.json({ error: "email_config" }, { status: 503 });
  if (!tenant || !/^\S+@\S+\.\S+$/.test(email)) return NextResponse.json({ error: "email" }, { status: 400 });
  const db = getSupabaseAdmin();
  const [{ data: users, error: e1 }, { data: existing, error: e2 }] = await Promise.all([
    db.from("app_data").select("data").eq("tenant", tenant).eq("collection", "users").limit(10000),
    db.from("registration_invites").select("*").eq("email", email).maybeSingle(),
  ]);
  if (e1 || e2) return NextResponse.json({ error: "config" }, { status: 503 });
  const user = (users ?? []).map((r) => r.data as User).find((u) => (u.email ?? "").toLowerCase() === email);
  if (!user) return NextResponse.json({ error: "missing" }, { status: 404 });
  // an email belongs to one tenant only
  if (existing && (existing.tenant ?? "") !== tenant) return NextResponse.json({ error: "taken" }, { status: 409 });
  if (existing?.registered_at) return NextResponse.json({ error: "registered" }, { status: 409 });

  const name = `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim();
  const code = (existing?.code as string | undefined) ?? newInviteCode();
  const link = `${publicOrigin(request)}/registrazione?email=${encodeURIComponent(email)}&code=${encodeURIComponent(code)}`;
  try {
    await sendInviteEmail({ to: email, name: name || undefined, code, link });
  } catch (e) {
    console.error("tenant invite email failed", e);
    return NextResponse.json({ error: "send_failed" }, { status: 502 });
  }
  const sentAt = new Date().toISOString();
  const { error } = await db
    .from("registration_invites")
    .upsert({ email, code, full_name: name || null, invited_by: staffEmail, sent_at: sentAt, tenant }, { onConflict: "email" });
  if (error) return NextResponse.json({ error: "config" }, { status: 503 });
  return NextResponse.json({ ok: true, sentAt });
}

export interface TenantsOptions {
  /** Runs after a company is created, once the answer is sent (e.g. prepare its first data). */
  onCreated?: (tenantId: string) => Promise<unknown>;
}

/**
 * New tenant: creates the company and its first user (level ADMIN). **No email is sent** (owner,
 * 2026-12-02): staff send the registration invite by hand from the company's user list
 * (`POST { invite }`), which creates the code the first time.
 */
async function createTenant(request: NextRequest, opts: TenantsOptions) {
  const auth = await staffOnly();
  if (auth instanceof NextResponse) return auth;

  const body = (await request.json().catch(() => ({}))) as { name?: string; sector?: string; firstName?: string; lastName?: string; email?: string; invite?: { tenant?: string; email?: string } };
  if (body.invite) return sendTenantInvite(request, auth.email, String(body.invite.tenant ?? ""), String(body.invite.email ?? "").trim().toLowerCase());
  const name = String(body.name ?? "").trim();
  const sector = String(body.sector ?? "").trim().slice(0, 60);
  const firstName = String(body.firstName ?? "").trim();
  const lastName = String(body.lastName ?? "").trim();
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!name) return NextResponse.json({ error: "name" }, { status: 400 });
  if (!firstName || !lastName) return NextResponse.json({ error: "person" }, { status: 400 });
  if (!/^\S+@\S+\.\S+$/.test(email)) return NextResponse.json({ error: "email" }, { status: 400 });

  const db = getSupabaseAdmin();
  // an email belongs to one company: already invited, or already a user somewhere
  const [{ data: existing, error: readError }, { data: inUse, error: useError }] = await Promise.all([
    db.from("registration_invites").select("email").eq("email", email).maybeSingle(),
    db.from("app_data").select("id").eq("collection", "users").eq("data->>email", email).limit(1),
  ]);
  if (readError || useError) return NextResponse.json({ error: "config" }, { status: 503 });
  if (existing || inUse?.length) return NextResponse.json({ error: "taken" }, { status: 409 });

  const id = `${slug(name)}-${crypto.randomUUID().slice(0, 6)}`;
  const now = new Date().toISOString();
  const { error: e1 } = await db.from("tenants").insert({ id, name, created_by: auth.email });
  if (e1) return NextResponse.json({ error: "config" }, { status: 503 });

  const admin: User = {
    id: `u${Date.now()}`,
    firstName,
    lastName,
    email,
    level: ADMIN_LEVEL,
    team: "",
    company: name,
    role: "",
    status: "attivo",
    createdAt: now.slice(0, 10),
  };
  const rows = [
    { tenant: id, collection: "users", id: admin.id, data: admin, updated_at: now, updated_by: auth.email },
    { tenant: id, collection: "settings", id: "org", data: { id: "org", companies: [name], ...(sector && { sector }) }, updated_at: now, updated_by: auth.email },
  ];
  const { error: e2 } = await db.from("app_data").insert(rows);
  if (e2) return NextResponse.json({ error: "config" }, { status: 503 });
  const tenant: TenantDTO = { id, name, plan: "free", created_at: now, users: 1 };
  if (opts.onCreated) after(() => opts.onCreated!(id).catch((e) => console.error("tenant created hook", e)));
  return NextResponse.json({ tenant });
}

export const POST = (request: NextRequest) => createTenant(request, {});

/** /api/tenants with something to run when a company is created. */
export function createTenantsRoute(opts: TenantsOptions) {
  return { GET, PATCH, PUT, POST: (request: NextRequest) => createTenant(request, opts) };
}

/** Mark a company as a test company (`plan: "test"`, left out of every aggregated use) or back to free. */
export async function PATCH(request: NextRequest) {
  const auth = await staffOnly();
  if (auth instanceof NextResponse) return auth;
  const body = (await request.json().catch(() => ({}))) as { id?: string; plan?: string };
  const id = String(body.id ?? "");
  const plan = body.plan === "test" ? "test" : "free";
  if (!id) return NextResponse.json({ error: "missing" }, { status: 404 });
  const { data, error } = await getSupabaseAdmin().from("tenants").update({ plan }).eq("id", id).select("id").maybeSingle();
  if (error) return NextResponse.json({ error: "config" }, { status: 503 });
  if (!data) return NextResponse.json({ error: "missing" }, { status: 404 });
  return NextResponse.json({ ok: true, plan });
}

/** Pick the tenant to work on (`id: ""` goes back to the list). */
export async function PUT(request: NextRequest) {
  const auth = await staffOnly();
  if (auth instanceof NextResponse) return auth;
  const body = (await request.json().catch(() => ({}))) as { id?: string };
  const id = String(body.id ?? "");
  const jar = await cookies();
  if (!id) {
    jar.delete(TENANT_COOKIE);
    return NextResponse.json({ ok: true });
  }
  const { data, error } = await getSupabaseAdmin().from("tenants").select("id").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: "config" }, { status: 503 });
  if (!data) return NextResponse.json({ error: "missing" }, { status: 404 });
  jar.set(TENANT_COOKIE, id, cookieOptions(60 * 60 * 24 * 30));
  return NextResponse.json({ ok: true });
}
