/**
 * Cost of each call, in euro. Claude is computed from the tokens the API reports; Apify from the run's
 * `usageTotalUsd`; SerpApi and TheirStack from the unit prices in `market.settings` (your plan's price:
 * set them in Esecuzioni → Budget), because their answers don't carry a cost.
 */

/** Claude Opus 5.5, USD per million tokens. Batches cost half. */
export const OPUS_PRICE = { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 };
export const MODEL = "claude-opus-5-5";

export interface TokenUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

export function claudeUsd(u: TokenUsage, batch: boolean): number {
  const usd =
    ((u.input_tokens ?? 0) * OPUS_PRICE.input +
      (u.output_tokens ?? 0) * OPUS_PRICE.output +
      (u.cache_creation_input_tokens ?? 0) * OPUS_PRICE.cacheWrite +
      (u.cache_read_input_tokens ?? 0) * OPUS_PRICE.cacheRead) /
    1_000_000;
  return batch ? usd / 2 : usd;
}

export interface UnitPrices {
  usdToEur: number;
  serpUsdPerSearch: number;
  theirstackUsdPerCredit: number;
}

export const DEFAULT_PRICES: UnitPrices = { usdToEur: 0.92, serpUsdPerSearch: 0.015, theirstackUsdPerCredit: 0.01 };

export const eur = (usd: number, p: UnitPrices) => Math.round(usd * p.usdToEur * 10_000) / 10_000;

/** Estimate of one ad normalised in a batch (≈2.5k uncached input, 5k cached, 1.4k output with thinking). */
export const ESTIMATED_NORMALIZE_USD = claudeUsd({ input_tokens: 2_500, cache_read_input_tokens: 5_000, output_tokens: 1_400 }, true);
