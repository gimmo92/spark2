"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Eye, EyeOff, ExternalLink, Loader2, RefreshCw, Search } from "lucide-react";
import { Badge, GhostButton, Tooltip, localeTag, tr, useAccess } from "@spark/core";
import type { BenchmarkScope } from "../lib/benchmark";
import { jobAdsKey, jobAdsStats, type JobAd, type JobAdsResult } from "../lib/jobAds";
import { eur, gap } from "./format";

const ERRORS: Record<string, string> = {
  ai_config: "Servizio non configurato",
  rate: "Troppe ricerche, riprova tra un minuto",
  forbidden: "Non hai i permessi per cercare gli annunci",
};

/** Colour of the job ads in charts and lists. */
export const AD_COLOR = "#0f9f6e";

const range = (min: number, max: number) => (min === max ? eur(min) : `${eur(min)} – ${eur(max)}`);

export type JobAdsData = ReturnType<typeof useJobAds>;

/**
 * Job ads of a role in a scope (`/api/transparency/job-ads`): the last search saved; without one the
 * search starts at once for HR (`transparency.manage`). Ads can be left out of the analysis (saved
 * with the search): `included` are the others, used by the figures and the charts.
 */
export function useJobAds(role: string | undefined, aliases: string[] | undefined, scope: BenchmarkScope) {
  const { allowed } = useAccess();
  const canSearch = allowed("transparency.manage");
  const key = role ? jobAdsKey(role, aliases, scope) : "";
  const [state, setState] = useState<{ key: string; result: JobAdsResult | null } | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // keys already searched automatically (once per role and scope)
  const started = useRef(new Set<string>());

  const call = async (extra: { run?: boolean; excluded?: string[] }) => {
    const r = await fetch("/api/transparency/job-ads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role, aliases, scope, ...extra }),
    });
    const body = (await r.json().catch(() => ({}))) as { result?: JobAdsResult | null; error?: string };
    if (!r.ok) throw new Error(body.error ?? "ai");
    return body.result ?? null;
  };

  // the last search saved for this role and scope
  useEffect(() => {
    if (!key) return;
    let live = true;
    call({})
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
      setState({ key, result: await call({ run: true }) });
    } catch (e) {
      setError(tr(ERRORS[(e as Error).message] ?? "Ricerca non riuscita, riprova"));
    } finally {
      setSearching(false);
    }
  };

  const result = key && state?.key === key ? state.result : undefined;

  // no saved search: search at once
  useEffect(() => {
    if (result !== null || !canSearch || !key || started.current.has(key)) return;
    started.current.add(key);
    void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, canSearch, key]);

  /** Leaves an ad out of the analysis (or brings it back), saved with the search. */
  const toggle = (url: string) => {
    if (!result) return;
    const prev = result;
    const excluded = prev.excluded?.includes(url) ? prev.excluded.filter((u) => u !== url) : [...(prev.excluded ?? []), url];
    setState({ key, result: { ...prev, excluded } });
    call({ excluded })
      .then((saved) => saved && setState((s) => (s?.key === key ? { key, result: saved } : s)))
      .catch(() => {
        setState((s) => (s?.key === key ? { key, result: prev } : s));
        setError(tr("Modifica non salvata, riprova"));
      });
  };

  const excluded = new Set(result?.excluded ?? []);
  const included = (result?.ads ?? []).filter((a) => !excluded.has(a.url));
  return { result, included, excluded, searching, error, search, toggle, canSearch };
}

/**
 * "Annunci di lavoro" panel, next to a chart: summary, figures of the ads included (vs the market
 * median) and the list, where HR leaves an ad out of the analysis or brings it back.
 */
export function JobAds({ data, marketMedian }: { data: JobAdsData; marketMedian?: number }) {
  const { result, included, excluded, searching, error, search, toggle, canSearch } = data;
  const stats = jobAdsStats(included);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="flex min-w-0 flex-col gap-3">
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
      ) : !result.ads.length ? (
        <p className="text-[12.5px] text-muted">{result.summary || tr("Nessun annuncio con retribuzione trovato")}</p>
      ) : (
        <>
          {result.summary && <p className="text-[12.5px] leading-relaxed">{result.summary}</p>}
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Annunci", value: excluded.size ? `${included.length}/${result.ads.length}` : String(included.length) },
              {
                label: "Mediana",
                value: stats ? eur(stats.median) : "–",
                sub: stats && marketMedian ? tr("{0} sul mercato", [gap(((stats.median - marketMedian) / marketMedian) * 100)]) : undefined,
              },
              { label: "Range", value: stats ? `${Math.round(stats.low / 1000)}–${Math.round(stats.high / 1000)}k` : "–" },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-line px-2.5 py-1.5">
                <p className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{tr(k.label)}</p>
                <p className="text-[14px] font-bold tabular-nums">{k.value}</p>
                {k.sub && <p className="text-[11px] text-muted tabular-nums">{k.sub}</p>}
              </div>
            ))}
          </div>
          <ul className="max-h-[460px] divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {result.ads.map((a) => {
              const out = excluded.has(a.url);
              return (
                <li key={a.url} className="text-[12px]">
                  <div className={`flex items-start gap-2 px-2.5 py-2 ${out ? "opacity-45" : ""}`}>
                  <button type="button" aria-expanded={open === a.url} onClick={() => setOpen(open === a.url ? null : a.url)} className="flex min-w-0 flex-1 items-start gap-1.5 text-left">
                    <ChevronDown className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-muted transition-transform ${open === a.url ? "" : "-rotate-90"}`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate font-semibold hover:text-brand ${out ? "line-through" : ""}`}>{a.title}</span>
                      <span className="block truncate text-[11px] text-muted">{[a.company, a.location, a.sector].filter(Boolean).join(" · ")}</span>
                    </span>
                  </button>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold tabular-nums">{range(a.min, a.max)}</p>
                    {a.monthly && <p className="text-[10.5px] text-muted">{tr("da mensile lordo × 13")}</p>}
                  </div>
                  {canSearch && (
                    <Tooltip label={tr(out ? "Includi nell'analisi" : "Escludi dall'analisi")}>
                      <button
                        type="button"
                        aria-label={tr(out ? "Includi nell'analisi" : "Escludi dall'analisi")}
                        onClick={() => toggle(a.url)}
                        className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink"
                      >
                        {out ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </Tooltip>
                  )}
                  </div>
                  {open === a.url && <AdDetail ad={a} />}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {error && <p className="text-[12px] font-semibold text-red-600">{error}</p>}
    </div>
  );
}

/** What an ad says beyond its pay: where, sector, seniority, contract, hours, experience, text, highlights. */
function AdDetail({ ad }: { ad: JobAd }) {
  const facts = [
    { label: "Zona", value: ad.location },
    { label: "Settore", value: ad.sector },
    { label: "Seniority", value: ad.seniority },
    { label: "Contratto", value: ad.contract },
    { label: "Orario", value: ad.schedule },
    { label: "Esperienza", value: ad.experience },
    { label: "Azienda", value: ad.company },
    { label: "Fonte", value: ad.source },
    { label: "Pubblicato", value: ad.date },
  ].filter((f) => f.value);
  return (
    <div className="space-y-2.5 border-t border-line bg-canvas px-3 py-2.5">
      {facts.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{tr(f.label)}</dt>
              <dd className="truncate text-[12px]">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {ad.highlights?.map((h) => (
        <div key={h.title}>
          {h.title && <p className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{h.title}</p>}
          <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-[12px] leading-snug">
            {h.items.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      ))}
      {ad.description && !ad.highlights?.length && <p className="max-h-40 overflow-y-auto whitespace-pre-line text-[12px] leading-relaxed text-[#3f4757]">{ad.description}</p>}
      <a href={ad.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline">
        {tr("Apri l'annuncio")} <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );
}

/**
 * The ads drawn on a chart row: each ad's range (thin line) and midpoint (dot); hover shows the ad.
 * `x` maps a pay to the chart's x; `y` is the row's centre.
 */
export function AdMarks({ ads, x, y, hover, onHover }: { ads: JobAd[]; x: (v: number) => number; y: number; hover: number | null; onHover: (i: number | null) => void }) {
  return (
    <g>
      {ads.map((a, i) => {
        const cy = y + ((i % 5) - 2) * 4;
        return (
          <g key={a.url} onMouseEnter={() => onHover(i)} onMouseLeave={() => onHover(null)} className="cursor-default">
            {a.max > a.min && <line x1={x(a.min)} x2={x(a.max)} y1={cy} y2={cy} stroke={AD_COLOR} strokeOpacity={hover === i ? 0.9 : 0.35} strokeWidth={2} strokeLinecap="round" />}
            <rect x={x((a.min + a.max) / 2) - (hover === i ? 6 : 4.5)} y={cy - (hover === i ? 6 : 4.5)} width={hover === i ? 12 : 9} height={hover === i ? 12 : 9} rx={2} fill={AD_COLOR} stroke="#ffffff" strokeWidth={2} />
          </g>
        );
      })}
    </g>
  );
}

/** Tooltip of a hovered ad, just below its row (`left` and `top` in % of the chart's width / height). */
export function AdTooltip({ ad, left, top }: { ad: JobAd; left: number; top: number }) {
  return (
    <div className="pointer-events-none absolute z-10 max-w-[260px] -translate-x-1/2 rounded-lg bg-ink px-2.5 py-1.5 text-[11.5px] text-white shadow-lg" style={{ left: `${left}%`, top: `calc(${top}% + 12px)` }}>
      <p className="truncate font-semibold">{ad.title}</p>
      <p className="truncate text-white/70">{[ad.company, ad.location].filter(Boolean).join(" · ")}</p>
      <p className="tabular-nums">{range(ad.min, ad.max)}</p>
    </div>
  );
}

/** Legend entry of the ads. */
export function AdLegend() {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: AD_COLOR }} />
      {tr("Annunci di lavoro")}
    </span>
  );
}
