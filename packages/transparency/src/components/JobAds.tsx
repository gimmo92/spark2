"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, Search } from "lucide-react";
import { Badge, GhostButton, Tooltip, localeTag, tr, useAccess } from "@spark/core";
import type { BenchmarkScope } from "../lib/benchmark";
import { jobAdsKey, jobAdsStats, type JobAdsResult } from "../lib/jobAds";
import { eur, gap } from "./format";

const ERRORS: Record<string, string> = {
  ai_config: "Servizio non configurato",
  rate: "Troppe ricerche, riprova tra un minuto",
  forbidden: "Non hai i permessi per cercare gli annunci",
};

const range = (min: number, max: number) => (min === max ? eur(min) : `${eur(min)} – ${eur(max)}`);

/**
 * "Annunci di lavoro": job ads found online that state a gross pay for the role in the scope's
 * geography (`/api/transparency/job-ads`), with a short summary and their figures against the market
 * median. The last search is kept per role and scope; without one, the search starts at once for HR
 * (`transparency.manage`), who can also repeat it.
 */
export function JobAds({ role, aliases, scope, marketMedian }: { role: string; aliases?: string[]; scope: BenchmarkScope; marketMedian?: number }) {
  const { allowed } = useAccess();
  const canSearch = allowed("transparency.manage");
  const key = jobAdsKey(role, aliases, scope);
  const [state, setState] = useState<{ key: string; result: JobAdsResult | null } | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // keys already searched automatically (once per role and scope)
  const started = useRef(new Set<string>());

  const call = async (run: boolean) => {
    const r = await fetch("/api/transparency/job-ads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role, aliases, scope, run }),
    });
    const body = (await r.json().catch(() => ({}))) as { result?: JobAdsResult | null; error?: string };
    if (!r.ok) throw new Error(body.error ?? "ai");
    return body.result ?? null;
  };

  // the last search saved for this role and scope
  useEffect(() => {
    let live = true;
    call(false)
      .then((result) => live && setState({ key, result }))
      .catch(() => live && setState({ key, result: null }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const search = async () => {
    setSearching(true);
    setError(null);
    try {
      setState({ key, result: await call(true) });
    } catch (e) {
      setError(tr(ERRORS[(e as Error).message] ?? "Ricerca non riuscita, riprova"));
    } finally {
      setSearching(false);
    }
  };

  const result = state?.key === key ? state.result : undefined;

  // no saved search: search at once
  useEffect(() => {
    if (result !== null || !canSearch || started.current.has(key)) return;
    started.current.add(key);
    void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, canSearch, key]);
  const stats = result ? jobAdsStats(result.ads) : null;

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="green">{tr("Annunci")}</Badge>
        <h2 className="text-[13px] font-semibold">{tr("Annunci di lavoro")}</h2>
        {result && (
          <span className="text-[11.5px] text-muted">
            {tr("Ricerca del {0}", [new Date(result.searchedAt).toLocaleDateString(localeTag())])}
            {result.engine === "google-jobs" && " · Google Jobs"}
          </span>
        )}
        <div className="ml-auto">
          {canSearch && result && !searching && (
            <Tooltip label={tr("Cerca di nuovo")}>
              <button type="button" aria-label={tr("Cerca di nuovo")} onClick={() => void search()} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-canvas hover:text-brand">
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      {searching ? (
        <p className="flex items-center gap-2 text-[12.5px] text-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> {tr("Ricerca negli annunci in corso, può richiedere un minuto…")}
        </p>
      ) : result === undefined ? (
        <div className="h-10 animate-pulse rounded-lg bg-canvas" aria-label={tr("Caricamento…")} />
      ) : !result ? (
        canSearch ? (
          <GhostButton onClick={() => void search()}>
            <Search className="h-3.5 w-3.5" /> {tr("Cerca negli annunci")}
          </GhostButton>
        ) : (
          <p className="text-[12.5px] text-muted">{tr("Nessuna ricerca negli annunci per questo ruolo")}</p>
        )
      ) : !stats ? (
        <p className="text-[12.5px] text-muted">{result.summary || tr("Nessun annuncio con retribuzione trovato")}</p>
      ) : (
        <>
          {result.summary && <p className="text-[13px] leading-relaxed">{result.summary}</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[
              { label: "Annunci con retribuzione", value: String(stats.n) },
              {
                label: "Mediana annunci",
                value: eur(stats.median),
                sub: marketMedian ? tr("{0} sulla mediana di mercato", [gap(((stats.median - marketMedian) / marketMedian) * 100)]) : undefined,
              },
              { label: "Range offerto", value: range(stats.low, stats.high) },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-line px-3 py-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(k.label)}</p>
                <p className="mt-0.5 text-[15px] font-bold tabular-nums">{k.value}</p>
                {k.sub && <p className="text-[11.5px] text-muted tabular-nums">{k.sub}</p>}
              </div>
            ))}
          </div>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {result.ads.map((a) => (
              <li key={a.url} className="flex items-start gap-3 px-3 py-2 text-[12.5px]">
                <div className="min-w-0 flex-1">
                  <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-full items-center gap-1 font-semibold hover:text-brand">
                    <span className="truncate">{a.title}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                  <p className="truncate text-[11.5px] text-muted">{[a.company, a.location, a.source, a.date].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold tabular-nums">{range(a.min, a.max)}</p>
                  {a.monthly && <p className="text-[11px] text-muted">{tr("da mensile lordo × 13")}</p>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p className="text-[12px] font-semibold text-red-600">{error}</p>}
    </div>
  );
}
