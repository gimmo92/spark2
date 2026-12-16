#!/usr/bin/env node
// Installs the market engine in ONE Supabase project (free's), safely re-runnable.
//
//   SUPABASE_ACCESS_TOKEN=<personal token of the account that owns free> \
//   MARKET_PROJECT_REF=<free's project ref> node packages/market/scripts/setup.mjs [--check] [--deploy] [--secrets]
//
// Never uses the Supabase CLI's stored login: the token is passed to every command, and the script stops
// if the token also sees projects of the account that must not be touched (FORBIDDEN_REFS).
// Steps: checks → Vault secrets → migrations (only when the `market` schema is missing) → with --deploy the
// Edge Functions → with --secrets the functions' secrets (generated ones + provider keys found in the env).
// Generated secrets are kept in packages/market/.env.market (git-ignored, reused on later runs).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FORBIDDEN_REFS = ["buujjzeywfdpktygwgto", "palzbjtsafzvfgghuhiq", "wrqlmluupvanmgihmtjy", "xkofjgzaominsxrekyef", "sifupsowhzivjgywajwc", "nygrjulgtpxkjtnybrqz"];
const PROVIDER_KEYS = ["ANTHROPIC_API_KEY", "SERP_API_KEY", "THEIRSTACK_API_KEY", "APIFY_TOKEN", "SENDGRID_API_KEY", "SENDGRID_FROM"];

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.MARKET_PROJECT_REF;
const args = new Set(process.argv.slice(2));
const die = (m) => {
  console.error(`✗ ${m}`);
  process.exit(1);
};
if (!token) die("SUPABASE_ACCESS_TOKEN missing (personal token of the account that owns free; the stored CLI login is never used)");
if (!ref || !/^[a-z0-9]{20}$/.test(ref)) die("MARKET_PROJECT_REF missing or malformed");
if (FORBIDDEN_REFS.includes(ref)) die(`${ref} belongs to the account that must not be touched`);

const api = async (path, init = {}) => {
  const res = await fetch(`https://api.supabase.com${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers } });
  const text = await res.text();
  if (!res.ok) die(`${init.method ?? "GET"} ${path} → ${res.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
};
const sql = (query) => api(`/v1/projects/${ref}/database/query`, { method: "POST", body: JSON.stringify({ query }) });
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const cli = (cmd) => execFileSync("npx", ["supabase", ...cmd, "--project-ref", ref], { cwd: root, stdio: "inherit", shell: true, env: { ...process.env, SUPABASE_ACCESS_TOKEN: token } });

// 1. the token belongs to the right account and sees the project
const projects = await api("/v1/projects");
const wrong = projects.filter((p) => FORBIDDEN_REFS.includes(p.id ?? p.ref));
if (wrong.length) die(`this token sees projects of the forbidden account (${wrong.map((p) => p.name).join(", ")}): use the token of the account that owns free`);
const project = projects.find((p) => (p.id ?? p.ref) === ref);
if (!project) die(`project ${ref} not visible with this token`);
console.log(`✓ project ${project.name} (${ref}, ${project.region})`);

// 2. free's tables exist (benchmark_export reads them)
const [t] = await sql("select to_regclass('public.app_data') is not null as app_data, to_regclass('public.tenants') is not null as tenants, to_regnamespace('market') is not null as market");
if (!t.app_data || !t.tenants) die("public.app_data / public.tenants missing: this is not free's database");
console.log(`✓ app_data and tenants found · market schema ${t.market ? "already installed" : "not installed yet"}`);
if (args.has("--check")) process.exit(0);

// generated secrets, kept locally and reused
const envFile = join(root, ".env.market");
const local = Object.fromEntries(existsSync(envFile) ? readFileSync(envFile, "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]) : []);
for (const k of ["MARKET_INTERNAL_SECRET", "MARKET_SALT", "MARKET_ADMIN_SECRET", "WEBHOOK_SECRET"]) local[k] ||= randomBytes(30).toString("base64url");
writeFileSync(envFile, Object.entries(local).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");

// 3. Vault secrets (created once)
const vault = { market_project_url: `https://${ref}.supabase.co`, market_internal_secret: local.MARKET_INTERNAL_SECRET, market_salt: local.MARKET_SALT };
const have = new Set((await sql(`select name from vault.secrets where name in (${Object.keys(vault).map(lit).join(",")})`)).map((r) => r.name));
for (const [name, value] of Object.entries(vault)) if (!have.has(name)) await sql(`select vault.create_secret(${lit(value)}, ${lit(name)})`);
console.log(`✓ Vault secrets (${Object.keys(vault).length - have.size} created)`);

// 4. migrations, only on a project without the market schema
if (!t.market) {
  const dir = join(root, "supabase", "migrations");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await sql(readFileSync(join(dir, f), "utf8"));
    console.log(`✓ migration ${f}`);
  }
}
const [s] = await sql("select (select value from market.settings where key = 'daily_budget_eur') as budget, (select value from market.settings where key = 'environment') as env, (select count(*) from market.roles) as roles, (select count(*) from cron.job where jobname like 'market%') as jobs");
console.log(`✓ market: budget ${s.budget} €/day · environment ${s.env} · ${s.roles} roles · ${s.jobs} cron jobs`);

// 5. Edge Functions
if (args.has("--deploy")) {
  cli(["functions", "deploy", "--use-api"]);
  console.log("✓ functions deployed");
}

// 6. functions' secrets
if (args.has("--secrets")) {
  const set = { MARKET_INTERNAL_SECRET: local.MARKET_INTERNAL_SECRET, MARKET_ADMIN_SECRET: local.MARKET_ADMIN_SECRET, WEBHOOK_SECRET: local.WEBHOOK_SECRET, MARKET_ALERT_EMAIL: process.env.MARKET_ALERT_EMAIL ?? "gbasso@tryspark.co" };
  for (const k of PROVIDER_KEYS) if (process.env[k]) set[k] = process.env[k];
  await api(`/v1/projects/${ref}/secrets`, { method: "POST", body: JSON.stringify(Object.entries(set).map(([name, value]) => ({ name, value }))) });
  console.log(`✓ secrets set: ${Object.keys(set).join(", ")}`);
  const missing = PROVIDER_KEYS.filter((k) => !process.env[k]);
  if (missing.length) console.log(`  not given (sources skipped until set): ${missing.join(", ")}`);
}
console.log(`\nVercel (free): MARKET_ADMIN_SECRET is in ${envFile}`);
