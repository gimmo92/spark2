/**
 * Nightly company enrichment (04:00 UTC, internal secret):
 * 1. companies with valid ads and no data yet → the configured provider (VAT, ATECO, employees, revenue,
 *    province, group), within budget; each company tried once a month at most;
 * 2. probable CCNL from ATECO / sector + the CCNLs named in the company's ads (Claude, 25 companies per
 *    call), with confidence and reason: always shown as "probabile";
 * 3. ads leveled without company data whose company now has it go back to the normalisation queue.
 */
import { askJson } from "../_shared/ask.ts";
import { CCNL_DATA } from "../_shared/ccnlData.ts";
import { DEFAULT_PRICES, eur, type UnitPrices } from "../_shared/costs.ts";
import { finishRun, release, reserve, setting, settle, sql, startRun, today } from "../_shared/db.ts";
import { companyProvider } from "../_shared/enrichment.ts";
import { env, guard, internalOnly, json } from "../_shared/http.ts";

const LOOKUPS_PER_NIGHT = 200;
const CCNL_PER_CALL = 25;
const RELEVEL_PER_NIGHT = 500;

const CCNL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["aziende"],
  properties: {
    aziende: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "ccnl", "confidenza", "motivo"],
        properties: {
          id: { type: "string" },
          ccnl: { anyOf: [{ type: "string" }, { type: "null" }] },
          confidenza: { type: "number" },
          motivo: { type: "string" },
        },
      },
    },
  },
};

const CCNL_SYSTEM = `Per ogni azienda italiana indica il CCNL che applica più probabilmente ai propri dipendenti, scegliendo SOLO da questo elenco (scrivi l'etichetta esatta) o null se non è possibile dirlo:
${CCNL_DATA.map((c) => `- ${c.label}`).join("\n")}
Usa la sezione ATECO e il settore; i CCNL citati negli annunci dell'azienda sono l'indizio più forte. Le agenzie per il lavoro applicano spesso il CCNL dell'azienda utilizzatrice: in quel caso null.
confidenza tra 0 e 1; motivo in una riga, in italiano.`;

Deno.serve((req) =>
  guard(async () => {
    const denied = internalOnly(req);
    if (denied) return denied;
    const runId = await startRun("enrich", null, `enrich:${today()}`);
    if (!runId) return json({ skipped: true });
    const prices = { ...DEFAULT_PRICES, ...(await setting<Partial<UnitPrices>>("prices", {})) };
    const errors: string[] = [];
    const counts = { read: 0, inserted: 0, skipped: 0, errors: 0 };
    let budget = false;

    // 1. provider
    const provider = companyProvider(env("MARKET_ENRICH_PROVIDER") || undefined);
    if (provider) {
      const todo = await sql<{ id: string; name: string; vat: string | null; domain: string | null }[]>`
        select c.id, c.name, c.vat, c.domain from market.companies c
        where not c.removed and c.fetched_at is null and (c.enrich_tried_at is null or c.enrich_tried_at < now() - interval '30 days')
          and exists (select 1 from market.postings p where p.company_id = c.id and p.status = 'ok')
        order by c.id limit ${LOOKUPS_PER_NIGHT}`;
      for (const c of todo) {
        const ref = `enrich:${provider.id}:${c.id}:${today()}`;
        const r = await reserve("enrichment", provider.eurPerLookup, ref, runId);
        if (r === "over") {
          budget = true;
          break;
        }
        if (r === "done") continue;
        counts.read++;
        try {
          const f = await provider.lookup(c);
          await settle("enrichment", ref, provider.eurPerLookup, 1);
          await sql`update market.companies set enrich_tried_at = now(),
            vat = coalesce(${f?.vat ?? null}, vat), ateco = coalesce(${f?.ateco ?? null}, ateco),
            ateco_section = coalesce(${f?.atecoSection ?? null}, ateco_section), employees = coalesce(${f?.employees ?? null}, employees),
            revenue_eur = coalesce(${f?.revenueEur ?? null}, revenue_eur),
            province = coalesce((select sigla from market.provinces where sigla = ${f?.province ?? null}), province),
            is_group = coalesce(${f?.isGroup ?? null}, is_group),
            source = case when ${!!f} then ${provider.id} else source end, fetched_at = case when ${!!f} then now() else fetched_at end,
            updated_at = now()
            where id = ${c.id}`;
          if (f) counts.inserted++;
        } catch (e) {
          await release("enrichment", ref);
          await sql`update market.companies set enrich_tried_at = now() where id = ${c.id}`;
          counts.errors++;
          errors.push(`${provider.id} ${c.name}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
        }
      }
    }

    // 2. probable CCNL
    const noCcnl = await sql<{ id: string; name: string; ateco: string | null; section: string | null; is_agency: boolean | null; named: string[] | null; titles: string[] }[]>`
      select c.id, c.name, c.ateco, s.label as section, c.is_agency,
        (select array_agg(distinct p.ccnl) from market.postings p where p.company_id = c.id and p.ccnl is not null) as named,
        (select coalesce(array_agg(distinct p.title_orig), '{}') from (select title_orig from market.postings p where p.company_id = c.id limit 8) p) as titles
      from market.companies c left join market.ateco_sections s on s.code = c.ateco_section
      where not c.removed and (c.ccnl_checked_at is null or (c.ccnl_probable is null and c.updated_at > c.ccnl_checked_at))
        and exists (select 1 from market.postings p where p.company_id = c.id and p.status = 'ok')
      order by c.id limit 500`;
    for (let i = 0; i < noCcnl.length && !budget; i += CCNL_PER_CALL) {
      const group = noCcnl.slice(i, i + CCNL_PER_CALL);
      const ref = `ccnl:${runId}:${i}`;
      const r = await reserve("anthropic", 0.05, ref, runId);
      if (r === "over") {
        budget = true;
        break;
      }
      try {
        const user = group
          .map((c) => `id ${c.id}: ${c.name}${c.ateco ? ` · ATECO ${c.ateco}` : ""}${c.section ? ` · ${c.section}` : ""}${c.is_agency ? " · agenzia per il lavoro" : ""}${c.named?.length ? ` · CCNL negli annunci: ${c.named.join(", ")}` : ""}${c.titles.length ? ` · ruoli cercati: ${c.titles.join(", ")}` : ""}`)
          .join("\n");
        const { data, usd } = await askJson<{ aziende: { id: string; ccnl: string | null; confidenza: number; motivo: string }[] }>(CCNL_SYSTEM, user, CCNL_SCHEMA);
        await settle("anthropic", ref, eur(usd, prices));
        const labels = new Set(CCNL_DATA.map((c) => c.label));
        for (const a of data?.aziende ?? []) {
          const ccnl = a.ccnl && labels.has(a.ccnl) ? a.ccnl : null;
          await sql`update market.companies set ccnl_probable = ${ccnl}, ccnl_confidence = ${Math.max(0, Math.min(1, a.confidenza))},
                    ccnl_reason = ${a.motivo.slice(0, 300)}, ccnl_checked_at = now() where id = ${a.id}`;
          counts.inserted++;
        }
      } catch (e) {
        await release("anthropic", ref);
        counts.errors++;
        errors.push(`CCNL probabile: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
      }
    }

    // 3. re-level ads now that the company is known
    const relevel = await sql<{ raw_id: string }[]>`
      select p.raw_id from market.postings p join market.companies c on c.id = p.company_id
      where p.status = 'ok' and not p.company_context and not p.manual_override and (c.employees is not null or c.revenue_eur is not null)
        and not exists (select 1 from pgmq.q_market_normalize q where (q.message ->> 'raw_id')::bigint = p.raw_id)
      limit ${RELEVEL_PER_NIGHT}`;
    for (const p of relevel) await sql`select market.enqueue('market_normalize', ${sql.json({ raw_id: Number(p.raw_id), relevel: true })})`;
    counts.skipped = relevel.length;

    await finishRun(runId, budget ? "budget" : counts.errors && !counts.inserted ? "error" : "ok", counts, budget ? [...errors, "Budget giornaliero raggiunto"] : errors, {
      provider: provider?.id ?? null,
      relevel: relevel.length,
      zero_ok: true,
    });
    return json({ ...counts, relevel: relevel.length });
  }),
);
