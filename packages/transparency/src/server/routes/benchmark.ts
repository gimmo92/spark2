import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AI_MODEL, Anthropic, aiConfigured, claude, getSupabaseAdmin, requireCaller, throttled, type Caller, type CallerConfig } from "@spark/core/server";
import { libraryMinimum } from "../../lib/ccnl";
import { INPS_QUALIFICHE, inpsReference, istatReference, sesReference } from "../../lib/inps";
import { SES_OCCUPATIONS, SES_SECTIONS } from "../../lib/sesData";
import { ALL_SECTORS, SENIORITIES, SIZES, cleanScope, cleanStats, geoLabel, type BenchmarkInput, type BenchmarkScope, type BenchmarkStats, type StdLevel } from "../../lib/benchmark";
import { cleanLevel } from "../../lib/leveling";

const MAX_ROLES = 400;
const BATCH = 40;

const SYSTEM = `Sei un esperto di retribuzioni del mercato del lavoro italiano (compensation & benefits).
Per ogni ruolo stimi la retribuzione annua lorda (RAL) di mercato in euro, a tempo pieno, esclusi variabile e benefit, nel perimetro indicato:
area geografica (tutta Italia, macro-area, regione o città: tieni conto delle differenze territoriali), dimensione dell'azienda, settore e seniority.
Restituisci cinque valori crescenti: minimo, primo quartile, mediana, terzo quartile, massimo del mercato per quel ruolo in quel perimetro.
Usa il titolo del ruolo (e i suoi titoli equivalenti, se indicati: sono lo stesso lavoro), il livello e il contratto CCNL (i minimi tabellari sono un pavimento: se c'è "minimo_ccnl_annuo", minimo ufficiale annuo del livello, nessun valore può essere più basso) e la qualifica. Se la seniority è "dal livello CCNL", deducila dal livello.
Ti do anche le medie ufficiali INPS (per qualifica nell'area del perimetro e per settore): usale come ancora. La mediana di un ruolo tipico di una qualifica, nell'area e nel settore indicati, deve essere coerente con quelle medie, tenendo conto che la media INPS comprende variabile, straordinari e mensilità aggiuntive (la RAL senza variabile è quindi in genere un po' più bassa). Ruoli specialistici o di maggiore responsabilità possono scostarsene. Lo scostamento di una sezione ATECO dalla media indica la direzione dell'effetto settore, ma riflette anche il diverso mix di qualifiche (es. più quadri nella finanza): non applicarlo per intero.
Ti do infine la struttura delle retribuzioni Eurostat per gruppo professionale: individua il gruppo del ruolo e usala per l'ampiezza del range (minimo e massimo vicini al 1° e 9° decile, in proporzione alla mediana), per l'effetto della dimensione aziendale e per quello del settore a parità di professione. Usa i rapporti, non i livelli assoluti (sono anni passati): i livelli in euro restano ancorati a INPS.
Non sovrastimare. Le retribuzioni italiane reali sono più basse di quelle delle guide salariali delle società di selezione e dei siti di annunci, che descrivono soprattutto candidati ricollocati, grandi aziende e Milano: non usarle come riferimento di livello. I titoli in inglese sono inflazionati: "manager", "lead", "specialist" nel titolo non indicano da soli un livello dirigenziale o quadro (un project manager in un'azienda italiana è spesso un impiegato di 5°–7° livello, con RAL tipica tra 33.000 e 48.000 €). Se la qualifica non è indicata, ipotizza la più comune per quel ruolo in Italia, non la più alta. Gli effetti di settore, area e dimensione si applicano con moderazione: anche nei settori che pagano di più, un ruolo impiegatizio resta vicino alla media INPS degli impiegati. Per la seniority usa età e anzianità Eurostat: junior (0–3 anni) vicino a "sotto i 30" e "1–5 anni", intermedio (3–8 anni) vicino a "30–49", senior (oltre 8 anni) tra "30–49" e "50 e oltre" / "10–19 anni"; con seniority dal livello CCNL deducila dal livello.
Se il settore non è indicato, riconoscilo dall'insieme dei ruoli e dei contratti (es. assicurativo, tecnologia, servizi ambientali), usalo per le stime e restituiscilo in "settore" (due o tre parole, in italiano).
Per ogni ruolo restituisci anche "gruppo_isco": il codice del gruppo professionale Eurostat che hai usato (OC1, OC2, OC3, OC4, OC5, OC7, OC8 o OC9; stringa vuota se nessuno). In Italia OC1 (manager e direttori) è quasi solo personale dirigente: usalo solo per dirigenti e direttori generali o di funzione con qualifica di dirigente; i responsabili di funzione o di ufficio non dirigenti (quadri, impiegati direttivi) vanno in OC2 o OC3 secondo il contenuto del lavoro. Restituisci anche "qualifica_inps": la qualifica (Operai, Impiegati, Quadri, Dirigenti o Apprendisti) indicata per il ruolo o, se non indicata, quella che hai ipotizzato per la stima. In "sezione_ateco" restituisci la lettera della sezione ATECO del settore usato (B…S; stringa vuota se tutti i settori o non chiaro).
Se un ruolo ha "livello_standard" (job family e livello della scala comune: Support S1–S3, Professional P1–P5, Manager M1–M4, Executive E1–E3), stima il mercato di quel livello in quella family, non del solo titolo: il titolo è solo un indizio del contenuto.
Restituisci un elemento per ogni ruolo ricevuto, con lo stesso "index".`;

const Answer = z.object({
  settore: z.string(),
  sezione_ateco: z.string(),
  roles: z.array(
    z.object({
      index: z.number().int(),
      min: z.number(),
      q1: z.number(),
      median: z.number(),
      q3: z.number(),
      max: z.number(),
      gruppo_isco: z.string(),
      qualifica_inps: z.string(),
    }),
  ),
});

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

/** A valid family + standard level from untrusted input. */
export function cleanStd(v: unknown): StdLevel | undefined {
  const o = (v && typeof v === "object" ? v : {}) as { family?: unknown; level?: unknown };
  const c = cleanLevel(o);
  return c && { family: c.family, level: c.level };
}

/** The scope as the model reads it. */
function scopeText(s: BenchmarkScope, sector?: string) {
  const find = <T extends { id: string; label: string }>(list: readonly T[], id: string) => list.find((x) => x.id === id)?.label ?? id;
  return [
    `Area geografica: ${geoLabel(s)}`,
    `Dimensione azienda: ${s.size ? find(SIZES, s.size) : "qualsiasi"}`,
    `Settore: ${sector === ALL_SECTORS ? "tutti i settori (mercato complessivo)" : sector || "non indicato"}`,
    `Seniority: ${find(SENIORITIES, s.seniority)}`,
  ].join("\n");
}

async function estimate(client: ReturnType<typeof claude>, roles: BenchmarkInput[], offset: number, scope: BenchmarkScope, sector?: string) {
  const list = roles.map((r, i) => ({
    index: offset + i,
    ruolo: r.role,
    ...(r.aliases?.length && { titoli_equivalenti: r.aliases }),
    ...(r.level && { livello: r.level }),
    ...(r.ccnl && { ccnl: r.ccnl }),
    ...(libraryMinimum(r.ccnl, r.level) && { minimo_ccnl_annuo: libraryMinimum(r.ccnl, r.level)!.annual }),
    ...(r.qualification && { qualifica: r.qualification }),
    ...(r.std && { livello_standard: `${r.std.family} ${r.std.level}` }),
  }));
  const message = await client.beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(Answer) },
    system: SYSTEM,
    messages: [{ role: "user", content: `Perimetro:\n${scopeText(scope, sector)}\n\n${inpsReference(scope)}\n\n${istatReference()}\n\n${sesReference()}\n\nRuoli (JSON):\n${JSON.stringify(list)}` }],
  });
  if (message.stop_reason === "refusal" || !message.parsed_output) throw new Error(`no_output:${message.stop_reason}`);
  return message.parsed_output;
}

/** Market range of each role (batches in parallel) and the sector used or recognised. */
export async function estimateRoles(roles: BenchmarkInput[], scope: BenchmarkScope, given?: string) {
  const client = claude();
  const batches: BenchmarkInput[][] = [];
  for (let i = 0; i < roles.length; i += BATCH) batches.push(roles.slice(i, i + BATCH));
  const results = await Promise.all(batches.map((b, i) => estimate(client, b, i * BATCH, scope, given)));
  const out: { role: string; stats: BenchmarkStats | null; isco?: string; qualifica?: string }[] = [];
  for (const a of results.flatMap((x) => x.roles)) {
    const r = roles[a.index];
    if (!r || out.some((o) => o.role === r.role)) continue;
    const isco = SES_OCCUPATIONS[a.gruppo_isco.trim().toUpperCase()] ? a.gruppo_isco.trim().toUpperCase() : undefined;
    const qualifica = INPS_QUALIFICHE.find((q) => q.toLowerCase() === a.qualifica_inps.trim().toLowerCase());
    // the official CCNL minimum of the level is a floor for every figure
    const floor = libraryMinimum(r.ccnl, r.level)?.annual;
    const raw = floor ? { min: Math.max(a.min, floor), q1: Math.max(a.q1, floor), median: Math.max(a.median, floor), q3: Math.max(a.q3, floor), max: Math.max(a.max, floor) } : a;
    out.push({ role: r.role, stats: cleanStats(raw), ...(isco && { isco }), ...(qualifica && { qualifica }) });
  }
  // the sector the model recognised, when none was given
  const sector = given || results[0]?.settore.trim().slice(0, 60) || undefined;
  // ATECO section of the sector, for the Eurostat reference shown next to the figures
  const letter = results[0]?.sezione_ateco.trim().toUpperCase();
  const section = letter && SES_SECTIONS[letter] ? letter : undefined;
  return { roles: out, sector, section };
}

/** Role titles of the company's uploaded data (`payAnalyses`), lower case. */
async function uploadedRoles(caller: Caller) {
  const q = getSupabaseAdmin().from("app_data").select("data->snapshot->employees").eq("collection", "payAnalyses");
  const { data, error } = await (caller.tenant === undefined ? q : q.eq("tenant", caller.tenant)).limit(200);
  if (error) throw new Error(error.message);
  const roles = new Set<string>();
  for (const row of (data ?? []) as { employees?: { role?: unknown }[] | null }[])
    for (const e of row.employees ?? []) if (typeof e?.role === "string" && e.role.trim()) roles.add(e.role.trim().toLowerCase());
  return roles;
}

/**
 * POST /api/transparency/benchmark `{ roles, scope }`: market salary range of each role in a scope
 * (geography, company size, sector, seniority), estimated by Claude from title, CCNL level and
 * qualification (no names, no company pay). Needs
 * `transparency.manage` and ANTHROPIC_API_KEY.
 */
export function createBenchmarkRoute(config: CallerConfig, opts: { onlyUploadedRoles?: boolean } = {}) {
  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("transparency") || !caller.can(caller.person, "transparency.manage"))
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    if (!aiConfigured()) return NextResponse.json({ error: "ai_config" }, { status: 503 });

    const body = (await request.json().catch(() => null)) as { roles?: unknown; scope?: unknown; sector?: unknown } | null;
    if (!Array.isArray(body?.roles) || !body.roles.length || body.roles.length > MAX_ROLES) return NextResponse.json({ error: "body" }, { status: 400 });
    const roles: BenchmarkInput[] = [];
    for (const raw of body.roles as Record<string, unknown>[]) {
      const role = text(raw?.role, 120);
      if (!role) return NextResponse.json({ error: "body" }, { status: 400 });
      const aliases = Array.isArray(raw.aliases) ? raw.aliases.map((a) => text(a, 120)).filter((a): a is string => !!a).slice(0, 30) : undefined;
      const std = cleanStd(raw.std);
      roles.push({ role, ...(aliases?.length && { aliases }), level: text(raw.level, 60), ccnl: text(raw.ccnl, 80), qualification: text(raw.qualification, 60), ...(std && { std }) });
    }
    const scope = cleanScope(body.scope);
    const given = text(body.sector, 60);
    if (throttled(`bench:${caller.tenant ?? ""}`, 20)) return NextResponse.json({ error: "rate" }, { status: 429 });
    // free plan: unlimited figures only for the roles of the uploaded data (other roles go through
    // the credit-based search, /api/transparency/benchmark-search); staff are not limited
    if (opts.onlyUploadedRoles && !caller.staff) {
      try {
        const own = await uploadedRoles(caller);
        if (roles.some((r) => !own.has(r.role.toLowerCase()))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
      } catch (e) {
        console.error("benchmark roles check", e);
        return NextResponse.json({ error: "config" }, { status: 503 });
      }
    }

    try {
      const { roles: out, sector, section } = await estimateRoles(roles, scope, given);
      return NextResponse.json({ roles: out, scope, sector, section, source: AI_MODEL });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "rate" }, { status: 429 });
      console.error("benchmark failed", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
      return NextResponse.json({ error: "ai" }, { status: 502 });
    }
  }
  return { POST };
}
