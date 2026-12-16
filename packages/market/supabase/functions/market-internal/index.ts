/**
 * Nightly import of the customers' pay (04:30 UTC, internal secret): `public.benchmark_export` (only
 * companies with `benchmark_consent`, test companies and staff uploads out, names never there) is copied
 * to `market.internal_salaries`, replacing it entirely (a company that withdraws consent leaves at once).
 * Job titles are mapped to the taxonomy once (`market.title_map`): by name / alias, else by Claude
 * (only titles are sent), else left unmapped (then they may become proposed roles on Sunday).
 */
import { askJson } from "../_shared/ask.ts";
import { ccnlMinimum } from "../_shared/ccnl.ts";
import { DEFAULT_PRICES, eur, type UnitPrices } from "../_shared/costs.ts";
import { finishRun, release, reserve, setting, settle, sql, startRun, today } from "../_shared/db.ts";
import { guard, internalOnly, json } from "../_shared/http.ts";
import { levelOf, roleKey } from "../_shared/taxonomy.ts";

const TITLES_PER_CALL = 100;

interface ExportRow {
  row_hash: string;
  company_hash: string;
  role_title: string;
  points: number | null;
  ccnl: string | null;
  ccnl_level: string | null;
  ral: number;
  province: string | null;
  region: string | null;
  ateco_section: string | null;
  size_band: string | null;
  year: number | null;
}

const MAP_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["titoli"],
  properties: {
    titoli: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["n", "ruolo_id"],
        properties: { n: { type: "integer" }, ruolo_id: { anyOf: [{ type: "string" }, { type: "null" }] } },
      },
    },
  },
};

Deno.serve((req) =>
  guard(async () => {
    const denied = internalOnly(req);
    if (denied) return denied;
    const runId = await startRun("internal", "interni", `internal:${today()}`);
    if (!runId) return json({ skipped: true });
    const prices = { ...DEFAULT_PRICES, ...(await setting<Partial<UnitPrices>>("prices", {})) };
    const errors: string[] = [];
    const rows = await sql<ExportRow[]>`select * from public.benchmark_export`;

    // titles → roles
    const roles = await sql<{ id: string; name: string; family: string; aliases: string[]; merged_into: string | null }[]>`
      select id, name, family, aliases, merged_into from market.roles`;
    const live = (id: string | null) => {
      let r = roles.find((x) => x.id === id);
      for (let i = 0; r?.merged_into && i < 5; i++) r = roles.find((x) => x.id === r!.merged_into);
      return r;
    };
    const byKey = new Map<string, string>();
    for (const r of roles.filter((r) => !r.merged_into)) for (const t of [r.name, ...r.aliases]) byKey.set(roleKey(t), r.id);
    const mapped = new Map((await sql<{ role_key: string; role_id: string | null }[]>`select role_key, role_id from market.title_map`).map((m) => [m.role_key, m.role_id]));
    const unknown = new Map<string, string>();
    for (const r of rows) {
      const k = roleKey(r.role_title);
      if (mapped.has(k)) continue;
      const hit = byKey.get(k);
      if (hit) {
        mapped.set(k, hit);
        await sql`insert into market.title_map (role_key, title, role_id, source) values (${k}, ${r.role_title}, ${hit}, 'nome') on conflict do nothing`;
      } else unknown.set(k, r.role_title);
    }
    const pending = [...unknown.entries()];
    const list = roles.filter((r) => !r.merged_into).map((r) => `${r.id}: ${r.name}`).join("\n");
    for (let i = 0; i < pending.length; i += TITLES_PER_CALL) {
      const group = pending.slice(i, i + TITLES_PER_CALL);
      const ref = `titles:${runId}:${i}`;
      if ((await reserve("anthropic", 0.1, ref, runId)) !== "ok") {
        errors.push("Budget raggiunto: alcuni titoli restano da abbinare");
        break;
      }
      try {
        const { data, usd } = await askJson<{ titoli: { n: number; ruolo_id: string | null }[] }>(
          `Abbina ogni job title italiano al ruolo di mercato equivalente di questo elenco (id: nome), oppure null se nessuno è lo stesso mestiere allo stesso livello di responsabilità. Non forzare: un "Responsabile IT" non è uno "Sviluppatore".\n${list}`,
          group.map(([, t], n) => `${n}: ${t}`).join("\n"),
          MAP_SCHEMA,
        );
        await settle("anthropic", ref, eur(usd, prices));
        for (const a of data?.titoli ?? []) {
          const g = group[a.n];
          if (!g) continue;
          const id = live(a.ruolo_id)?.id ?? null;
          mapped.set(g[0], id);
          await sql`insert into market.title_map (role_key, title, role_id, source) values (${g[0]}, ${g[1]}, ${id}, 'ai') on conflict do nothing`;
        }
      } catch (e) {
        await release("anthropic", ref);
        errors.push(`Abbinamento titoli: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
      }
    }

    const out = rows.map((r) => {
      const k = roleKey(r.role_title);
      const role = live(mapped.get(k) ?? null);
      return {
        row_hash: r.row_hash,
        company_hash: r.company_hash,
        role_title: r.role_title,
        role_key: k,
        role_id: role?.id ?? null,
        family: role?.family ?? null,
        points: r.points,
        level: r.points == null ? null : levelOf(r.points),
        ccnl: r.ccnl,
        ccnl_level: r.ccnl_level,
        ccnl_min_annual: ccnlMinimum(r.ccnl, r.ccnl_level)?.annual ?? null,
        ral: r.ral,
        province: r.province,
        region: r.region,
        ateco_section: r.ateco_section,
        size_band: r.size_band,
        year: r.year,
      };
    });
    await sql.begin(async (tx) => {
      await tx`delete from market.internal_salaries`;
      for (let i = 0; i < out.length; i += 1000) await tx`insert into market.internal_salaries ${tx(out.slice(i, i + 1000) as never)}`;
    });
    const companies = new Set(rows.map((r) => r.company_hash)).size;
    await finishRun(runId, "ok", { read: rows.length, inserted: out.length, skipped: out.filter((o) => !o.role_id).length }, errors, {
      companies,
      unmapped_titles: [...mapped.values()].filter((v) => !v).length,
      zero_ok: true,
    });
    return json({ rows: out.length, companies });
  }),
);
