"use client";

import { useEffect, useState } from "react";
import type { BenchmarkScope, StdLevel } from "../lib/benchmark";
import type { MarketResult } from "../lib/leveling";

export interface MarketQuery {
  mode: "livello" | "titolo";
  std?: StdLevel;
  titles: string[];
  scope: BenchmarkScope;
  /** Effective sector ("*" = every sector). */
  sector?: string;
}

/** Answers kept for the browser session (the figures change slowly). */
const answers = new Map<string, MarketResult | null>();

/**
 * "Dati Spark" of a comparison: the range from the pays of the customer companies with how many
 * companies and pays it comes from (route /api/transparency/market). undefined while loading, null
 * when not available.
 */
export function useSparkMarket(q: MarketQuery | undefined): MarketResult | null | undefined {
  const key = q ? JSON.stringify([q.mode, q.std, q.mode === "titolo" ? q.titles : [], q.scope, q.sector]) : "";
  const [state, setState] = useState<{ key: string; value: MarketResult | null } | null>(null);
  useEffect(() => {
    if (!key || answers.has(key)) return;
    let alive = true;
    fetch("/api/transparency/market", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: q!.mode, family: q!.std?.family, level: q!.std?.level, titles: q!.titles, scope: q!.scope, sector: q!.sector }),
    })
      .then(async (r) => (r.ok ? ((await r.json()) as MarketResult) : null))
      .catch(() => null)
      .then((value) => {
        answers.set(key, value);
        if (alive) setState({ key, value });
      });
    return () => {
      alive = false;
    };
    // the key covers the query
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return null;
  if (answers.has(key)) return answers.get(key)!;
  return state?.key === key ? state.value : undefined;
}
