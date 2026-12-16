/**
 * What the normaliser tells Claude besides the ad: the role taxonomy, the corrections made by hand in
 * "Ruoli di mercato" (newest first) and the job grading points customers confirmed for the same roles
 * (calibration). Shared by market-normalize and "Prova ricerca".
 */
import type { Sql } from "./db.ts";
import { contextBlock, type Calibration, type Example, type RoleRef } from "./normalize.ts";
import { levelOf } from "./taxonomy.ts";

export async function normalizeContext(sql: Sql) {
  const roles = await sql<RoleRef[]>`
    select r.id, r.name, r.family, r.aliases from market.roles r
    join market.search_roles s on s.role_id = r.id and s.status in ('attivo', 'in_pausa')
    where r.merged_into is null order by r.name`;
  const corrections = await sql<{ title: string; override: Record<string, unknown>; flag_note: string | null }[]>`
    select coalesce(p.title_orig, r.title) as title, p.override, p.flag_note
    from market.postings p join market.raw_postings r on r.id = p.raw_id
    where p.manual_override order by p.override_at desc limit 30`;
  const examples: Example[] = corrections.map((c) => ({
    title: c.title,
    note: [
      c.override.role_id && `ruolo ${c.override.role_id}`,
      c.override.level && `livello ${c.override.level}`,
      c.override.ral_min && `RAL ${c.override.ral_min}–${c.override.ral_max}`,
      c.override.status === "excluded" && `da escludere${c.override.excluded_reason ? ` (${c.override.excluded_reason})` : ""}`,
      c.flag_note,
    ]
      .filter(Boolean)
      .join(", "),
  }));
  const cal = await sql<{ role: string; points: number; companies: number }[]>`
    select r.name as role, percentile_cont(0.5) within group (order by i.points)::int as points, count(distinct i.company_hash)::int as companies
    from market.internal_salaries i join market.roles r on r.id = i.role_id
    where i.points is not null group by r.name having count(distinct i.company_hash) >= 2 order by r.name`;
  const calibration: Calibration[] = cal.map((c) => ({ ...c, level: levelOf(c.points) }));
  const roleIds = new Set(roles.map((r) => r.id));
  return { text: contextBlock(roles, examples, calibration), roleIds };
}

/** The ad as the normaliser reads it, from the stored raw row and its company. */
export interface RawForModel {
  id: string;
  source: string;
  source_id: string;
  title: string;
  company: string | null;
  location: string | null;
  payload: unknown;
  employees: number | null;
  revenue_eur: string | null;
  ateco: string | null;
  is_group: boolean | null;
}

export const rawSelect = (sql: Sql, ids: number[]) => sql<RawForModel[]>`
  select r.id, r.source, r.source_id, r.title, r.company, r.location, r.payload, c.employees, c.revenue_eur, c.ateco, c.is_group
  from market.raw_postings r left join market.companies c on c.key = r.company_key
  where r.id = any(${ids}::bigint[])`;
