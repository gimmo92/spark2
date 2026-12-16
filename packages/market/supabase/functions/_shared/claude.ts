import Anthropic from "@anthropic-ai/sdk";

let client: Anthropic | null = null;
export const claude = () => (client ??= new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY") }));
export { Anthropic };
