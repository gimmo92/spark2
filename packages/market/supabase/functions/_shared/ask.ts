/** One structured answer from Claude Opus 5.5 (synchronous, for small jobs), with its cost in USD. */
import { claude } from "./claude.ts";
import { claudeUsd, MODEL } from "./costs.ts";

export async function askJson<T>(system: string, user: string, schema: Record<string, unknown>, maxTokens = 8_000): Promise<{ data: T | null; usd: number }> {
  const res = (await claude().beta.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    system,
    messages: [{ role: "user", content: user }],
  } as never)) as unknown as { stop_reason: string; content: { type: string; text?: string }[]; usage: Parameters<typeof claudeUsd>[0] };
  const usd = claudeUsd(res.usage, false);
  if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return { data: null, usd };
  const text = res.content.find((c) => c.type === "text")?.text;
  try {
    return { data: text ? (JSON.parse(text) as T) : null, usd };
  } catch {
    return { data: null, usd };
  }
}
