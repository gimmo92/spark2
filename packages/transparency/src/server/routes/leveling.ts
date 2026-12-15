import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AI_MODEL, Anthropic, aiConfigured, claude, logActivity, requireCaller, throttled, type CallerConfig } from "@spark/core/server";
import { JOB_FAMILIES, STD_LEVEL_HINTS, STD_TRACKS, cleanLevel, type Confidence, type LevelInput } from "../../lib/leveling";

const MAX_ROLES = 400;
const BATCH = 40;

const SYSTEM = `Sei un esperto di job leveling (metodologie di livellamento delle posizioni usate nelle survey retributive internazionali).
Assegni a ogni ruolo una job family e un livello standard, comuni a tutte le aziende, così che ruoli con titoli diversi in aziende diverse siano confrontabili.
Job family ammesse: ${JOB_FAMILIES.join(", ")}.
Scala dei livelli:
${STD_TRACKS.map((t) => `${t.label} (${t.levels.join(", ")}):\n${t.levels.map((l) => `- ${l}: ${STD_LEVEL_HINTS[l]}`).join("\n")}`).join("\n")}

Usa insieme: il titolo, il livello e il contratto CCNL, la qualifica, la descrizione se c'è, il numero medio di riporti diretti e indiretti, il titolo del responsabile e la profondità nell'organigramma (1 = vertice), la RAL mediana del ruolo e la dimensione dell'azienda.
Il titolo da solo non basta: un "manager" senza riporti è un Professional; un responsabile con molti riporti indiretti sale nella scala Manager. In un'azienda piccola lo stesso titolo vale in genere un livello in meno che in una grande. La RAL conferma o corregge il livello quando il titolo è ambiguo, non lo decide da sola. I dirigenti (qualifica) sono in genere Executive o Manager alti.
Confidenza: "alta" se titolo, inquadramento e organigramma sono coerenti; "media" se manca qualche dato; "bassa" se il titolo è ambiguo o i dati si contraddicono.
Motivazione: una frase in italiano, al massimo 20 parole.
Restituisci un elemento per ogni ruolo ricevuto, con lo stesso "index".`;

const Answer = z.object({
  roles: z.array(
    z.object({
      index: z.number().int(),
      family: z.string(),
      livello: z.string(),
      confidenza: z.string(),
      motivazione: z.string(),
    }),
  ),
});

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const num = (v: unknown, max: number) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.min(max, Math.max(0, Number(v))) : undefined);

async function level(client: ReturnType<typeof claude>, roles: LevelInput[], offset: number, company?: string) {
  const list = roles.map((r, i) => ({
    index: offset + i,
    ruolo: r.role,
    persone: r.n,
    ...(r.level && { livello_ccnl: r.level }),
    ...(r.ccnl && { ccnl: r.ccnl }),
    ...(r.qualification && { qualifica: r.qualification }),
    ...(r.description && { descrizione: r.description }),
    ...(r.directReports != null && { riporti_diretti: r.directReports }),
    ...(r.indirectReports != null && { riporti_indiretti: r.indirectReports }),
    ...(r.managerRole && { responsabile: r.managerRole }),
    ...(r.orgDepth != null && { profondita_organigramma: r.orgDepth }),
    ...(r.pay && { ral_mediana: r.pay }),
    ...(r.companySize && { dimensione_azienda: r.companySize }),
  }));
  const message = await client.beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(Answer) },
    system: SYSTEM,
    messages: [{ role: "user", content: `${company ? `Azienda: ${company}\n\n` : ""}Ruoli (JSON):\n${JSON.stringify(list)}` }],
  });
  if (message.stop_reason === "refusal" || !message.parsed_output) throw new Error(`no_output:${message.stop_reason}`);
  return message.parsed_output.roles;
}

/**
 * POST /api/transparency/leveling `{ roles, company }`: proposes the job family and standard level of
 * each role (title, CCNL context, org chart figures, the role's median pay rounded to 1000 €, company
 * size; never names). Needs `transparency.manage`; HR confirms the proposals on the Job grading page.
 */
export function createLevelingRoute(config: CallerConfig) {
  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("transparency") || !caller.can(caller.person, "transparency.manage"))
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    if (!aiConfigured()) return NextResponse.json({ error: "ai_config" }, { status: 503 });

    const body = (await request.json().catch(() => null)) as { roles?: unknown; company?: unknown } | null;
    const company = text(body?.company, 600);
    if (!Array.isArray(body?.roles) || !body.roles.length || body.roles.length > MAX_ROLES) return NextResponse.json({ error: "body" }, { status: 400 });
    const roles: LevelInput[] = [];
    for (const raw of body.roles as Record<string, unknown>[]) {
      const role = text(raw?.role, 120);
      if (!role) return NextResponse.json({ error: "body" }, { status: 400 });
      const pay = num(raw.pay, 1_000_000);
      roles.push({
        role,
        n: Math.max(1, Math.round(Number(raw.n) || 1)),
        level: text(raw.level, 60),
        ccnl: text(raw.ccnl, 80),
        qualification: text(raw.qualification, 60),
        description: text(raw.description, 600),
        directReports: num(raw.directReports, 10_000),
        indirectReports: num(raw.indirectReports, 100_000),
        managerRole: text(raw.managerRole, 120),
        orgDepth: num(raw.orgDepth, 30),
        // only rounded: never a single person's exact pay
        ...(pay && { pay: Math.round(pay / 1000) * 1000 }),
        companySize: text(raw.companySize, 40),
      });
    }
    if (throttled(`leveling:${caller.tenant ?? ""}`, 10)) return NextResponse.json({ error: "rate" }, { status: 429 });

    const client = claude();
    const batches: LevelInput[][] = [];
    for (let i = 0; i < roles.length; i += BATCH) batches.push(roles.slice(i, i + BATCH));
    try {
      const answers = (await Promise.all(batches.map((b, i) => level(client, b, i * BATCH, company)))).flat();
      const out: { role: string; family: string; level: string; confidence: Confidence; reason: string }[] = [];
      for (const a of answers) {
        const r = roles[a.index];
        const clean = cleanLevel({ family: a.family, level: a.livello, confidence: a.confidenza });
        if (!r || !clean || out.some((o) => o.role === r.role)) continue;
        out.push({ role: r.role, ...clean, reason: a.motivazione.trim().slice(0, 200) });
      }
      logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "ai:job-leveling", detail: `${out.length} ruoli` });
      return NextResponse.json({ roles: out });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "rate" }, { status: 429 });
      console.error("job leveling failed", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
      return NextResponse.json({ error: "ai" }, { status: 502 });
    }
  }
  return { POST };
}
