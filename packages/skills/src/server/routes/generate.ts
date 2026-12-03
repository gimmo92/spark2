import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AI_MODEL, Anthropic, aiConfigured, claude, logActivity, requireCaller, throttled, type CallerConfig } from "@spark/core/server";

const SYSTEM = `Sei un esperto HR di modelli di competenze per aziende italiane.
Ricevi dei ruoli aziendali, delle categorie di competenze (es. Hard skill, Soft skill, Manageriale) e una scala di livelli.
Proponi le competenze più rilevanti per quei ruoli, nelle categorie richieste: nomi brevi e concreti (2-4 parole), senza duplicati né sinonimi tra loro.
Per ogni competenza:
- una descrizione di una frase;
- il comportamento osservabile atteso a ciascun livello della scala, dal più basso al più alto (una frase per livello, concreta e verificabile, che cresce di livello in livello);
- se è trasversale (vale per tutti i ruoli indicati allo stesso livello) oppure i ruoli a cui serve, ciascuno con il livello atteso (numero da 1 al numero di livelli), coerente con la seniority del ruolo.
Usa solo i nomi di ruolo ricevuti, scritti esattamente così. Scrivi in italiano.`;

const Answer = z.object({
  competenze: z.array(
    z.object({
      nome: z.string(),
      descrizione: z.string(),
      categoria: z.string(),
      comportamenti: z.array(z.string()),
      trasversale: z.boolean(),
      livello_trasversale: z.number().int(),
      ruoli: z.array(z.object({ ruolo: z.string(), livello: z.number().int() })),
    }),
  ),
});

const list = (v: unknown, max: number, len: number) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, len)).filter(Boolean))].slice(0, max) : [];

/**
 * POST /api/skills/generate `{ roles, categories, perCategory, levels, existing? }` (skills.manage):
 * Claude proposes skills for those roles and categories, with the expected behaviour at each level and
 * the expected level per role. Only role titles, category names and level names are sent.
 */
export function createSkillsGenerateRoute(config: CallerConfig) {
  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("skills") || !(caller.isAdmin || caller.can(caller.person, "skills.manage"))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    if (!aiConfigured()) return NextResponse.json({ error: "ai_config" }, { status: 503 });
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const roles = list(body?.roles, 20, 120);
    const categories = list(body?.categories, 10, 60);
    const levels = list(body?.levels, 7, 40);
    const existing = list(body?.existing, 300, 80);
    const per = Math.min(8, Math.max(1, Number(body?.perCategory) || 4));
    if (!roles.length || !categories.length || levels.length < 3) return NextResponse.json({ error: "body" }, { status: 400 });
    if (throttled(`skills:${caller.tenant ?? ""}`, 20)) return NextResponse.json({ error: "rate" }, { status: 429 });

    const prompt = [
      `Ruoli: ${roles.join("; ")}`,
      `Categorie: ${categories.join("; ")} (circa ${per} competenze per categoria)`,
      `Scala (${levels.length} livelli, dal più basso): ${levels.map((l, i) => `${i + 1} ${l}`).join(", ")}`,
      existing.length && `Già presenti in libreria, non riproporle: ${existing.join("; ")}`,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      const message = await claude().beta.messages.parse({
        model: AI_MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: betaZodOutputFormat(Answer) },
        system: SYSTEM,
        messages: [{ role: "user", content: prompt }],
      });
      if (message.stop_reason === "refusal" || !message.parsed_output) throw new Error(`no_output:${message.stop_reason}`);
      const clamp = (n: number) => Math.min(levels.length, Math.max(1, Math.round(n)));
      const skills = message.parsed_output.competenze.map((c) => ({
        name: c.nome.trim().slice(0, 80),
        description: c.descrizione.trim().slice(0, 300),
        category: categories.find((x) => x.toLowerCase() === c.categoria.trim().toLowerCase()) ?? categories[0],
        behaviours: levels.map((_, i) => (c.comportamenti[i] ?? "").trim().slice(0, 300)),
        transversal: c.trasversale,
        transversalLevel: clamp(c.livello_trasversale || Math.ceil(levels.length / 2)),
        assignments: c.trasversale ? [] : c.ruoli.filter((r) => roles.includes(r.ruolo)).map((r) => ({ kind: "ruolo" as const, target: r.ruolo, level: clamp(r.livello) })),
      }));
      logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "ai:skills", detail: `${skills.length} competenze` });
      return NextResponse.json({ skills });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "rate" }, { status: 429 });
      console.error("skills generation failed", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
      return NextResponse.json({ error: "ai" }, { status: 502 });
    }
  }
  return { POST };
}
