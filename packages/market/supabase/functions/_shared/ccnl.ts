/**
 * Annual CCNL minima (first seniority class) of Spark's library (`CCNL_LIBRARY` of
 * @spark/transparency lib/ccnl.ts), copied in `ccnlData.ts` by test/ccnl.test.ts so the engine runs
 * without the app's packages. Run `WRITE_CCNL=1 npx vitest run packages/market` after editing the library.
 */
import { CCNL_DATA } from "./ccnlData.ts";

/** Level as written ("Livello 3", "liv. C3", "quadro") → key of the tables ("3", "c3", "quadro"). */
export const levelKey = (raw: unknown) =>
  String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^(livello|liv\.?|categoria|cat\.?)\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();

/** Annual minimum of a CCNL level, when the library has a table that fits the contract's name. */
export function ccnlMinimum(ccnl: string | null | undefined, level: string | null | undefined) {
  if (!ccnl?.trim() || !level?.trim()) return undefined;
  const executives = /dirigent/i.test(ccnl);
  for (const t of CCNL_DATA) {
    if (t.executives !== executives || !new RegExp(t.match, "i").test(ccnl)) continue;
    const annual = t.levels[levelKey(level)];
    if (annual) return { annual, table: t.label };
  }
  return undefined;
}
