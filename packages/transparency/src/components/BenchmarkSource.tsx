"use client";

import { useState } from "react";
import { Bell, Check } from "lucide-react";
import { Badge, Tooltip, tr, useSparkConfig } from "@spark/core";
import { ALL_SECTORS, SENIORITIES, geoLabel, type BenchmarkScope, type StdLevel } from "../lib/benchmark";
import { libraryMinimum } from "../lib/ccnl";
import { jobAdsStats, sparkRange, type JobAd } from "../lib/jobAds";
import { MIN_ADS } from "../lib/adsRange";
import { inpsAverage, sesAverage } from "../lib/inps";
import { INPS_YEAR } from "../lib/inpsData";
import { levelLabel, type MarketResult, type Reliability } from "../lib/leveling";

const eur = (n: number) => `${n.toLocaleString("it-IT")} €`;

/** Size bands as written in a short note ("nessun dato per 250+"). */
const SIZE_SHORT: Record<string, string> = { micro: "meno di 10", piccola: "10–49", media: "50–249", grande: "250+" };
const RELIABILITY: Record<Reliability, { label: string; tone: "green" | "amber" | "grey" }> = {
  alta: { label: "Affidabilità alta", tone: "green" },
  media: { label: "Affidabilità media", tone: "amber" },
  bassa: { label: "Affidabilità bassa", tone: "grey" },
};

/**
 * Where a benchmark's figures come from, one label per source (owner 2026-12-15): "Stima di mercato"
 * (the range estimated for the role and scope, anchored to INPS and Eurostat), "Dati Spark" (the pays
 * of the customer companies, with how many companies and pays and a reliability; under 3 companies
 * an estimate until the market engine is switched on (owner 2026-12-16: the job ads' median ± 10%, else the
 * market median ± 10%, with a tooltip saying so), "Annunci di lavoro" (median of the ads included) and "Minimo CCNL".
 * INPS and Eurostat averages are of a qualification / occupation group, not of the role: they sit
 * apart as context.
 */
export function BenchmarkSource({
  role,
  qualification,
  isco,
  section,
  scope,
  spark,
  ads,
  estimate,
  byAds,
  ccnl,
  level,
}: {
  role: string;
  /** CCNL and level of the role: their official annual minimum (Spark library) is shown. */
  ccnl?: string;
  level?: string;
  qualification?: string;
  /** The range was brought to the level of the job ads (`adsRange`). */
  byAds?: boolean;
  isco?: string;
  section?: string;
  scope: BenchmarkScope;
  /** Dati Spark of the comparison: undefined while loading, null = not available. */
  spark?: { result: MarketResult | null | undefined };
  /** Job ads included in the analysis. */
  ads?: JobAd[];
  /** Median of the market range, and whether the job ads have loaded: the estimate shown without enough customer data. */
  estimate?: { median: number; ready: boolean; ads?: JobAd[] };
}) {
  const ref = inpsAverage(qualification, scope);
  const ses = sesAverage(isco, section, scope);
  const minimum = libraryMinimum(ccnl, level);
  const adStats = ads?.length ? jobAdsStats(ads) : null;
  // the "Avvisami" click is counted on the free plan only (Spark panel: interest per company)
  const free = !!useSparkConfig().multiTenant;
  const [asked, setAsked] = useState(false);
  const notify = () => {
    setAsked(true);
    void fetch("/api/transparency/benchmark-search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ interest: "spark-data", role }),
    }).catch(() => undefined);
  };
  const result = spark?.result;
  const estAds = estimate?.ads ?? ads;
  // the ads set the estimate only when they also set the figures on top (at least MIN_ADS ads), so the two agree
  const adsMedian = estAds && estAds.length >= MIN_ADS ? jobAdsStats(estAds)?.median : undefined;
  const est = estimate?.ready ? sparkRange(adsMedian ?? estimate.median) : undefined;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-muted">
        <Tooltip
          label={byAds ? tr("Il livello della mediana viene dagli annunci di lavoro trovati per il ruolo; l'ampiezza del range è stimata dall'AI.") : tr(
            "Minimo, quartili, mediana e massimo sono stimati dall'AI per il ruolo e il perimetro, usando come riferimento le medie ufficiali INPS {0} e la struttura delle retribuzioni Eurostat (distribuzione, dimensione aziendale, settore).",
            [INPS_YEAR],
          )}
        >
          <span className="inline-flex items-center gap-1.5">
            <Badge tone="grey">{tr("Stima di mercato")}</Badge>
            {tr("Range di mercato")}
          </span>
        </Tooltip>
        {spark && (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Badge>{tr("Dati Spark")}</Badge>
            {result === undefined || (!result?.stats && estimate && !est) ? (
              <span className="h-3 w-28 animate-pulse rounded bg-canvas" aria-label={tr("Caricamento…")} />
            ) : result?.stats ? (
              <>
                <Tooltip label={tr("Primo quartile – terzo quartile della retribuzione base a tempo pieno nelle aziende Spark del perimetro; mediana {0}.", [eur(result.stats.median)])}>
                  <span className="font-semibold text-ink tabular-nums">{`${eur(result.stats.q1)} – ${eur(result.stats.q3)}`}</span>
                </Tooltip>
                <span className="tabular-nums">{tr("n = {0} aziende · {1} retribuzioni", [result.companies, result.pays])}</span>
                {result.reliability && (
                  <Tooltip label={tr("Alta: almeno 5 aziende e 20 retribuzioni. Media: almeno 3 aziende e 10 retribuzioni.")}>
                    <span>
                      <Badge tone={RELIABILITY[result.reliability].tone}>{tr(RELIABILITY[result.reliability].label)}</Badge>
                    </span>
                  </Tooltip>
                )}
                {result.sizeAsked && result.size && (
                  <span className="font-semibold text-amber-800">{tr("Nessun dato per {0} dipendenti, mostriamo {1}", [tr(SIZE_SHORT[result.sizeAsked] ?? result.sizeAsked), tr(SIZE_SHORT[result.size] ?? result.size)])}</span>
                )}
              </>
            ) : est ? (
              <Tooltip
                label={tr(
                  adsMedian != null
                    ? "Stima dalla mediana degli annunci di lavoro (± 10%), in attesa delle retribuzioni condivise dalle aziende Spark"
                    : "Stima dalla mediana di mercato (± 10%), in attesa delle retribuzioni condivise dalle aziende Spark",
                )}
              >
                <span className="font-semibold text-ink tabular-nums">{`${eur(est.low)} – ${eur(est.high)}`}</span>
              </Tooltip>
            ) : (
              <>
                <span>{tr("Dati insufficienti")}</span>
                {free &&
                  (asked ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <Check className="h-3 w-3" /> {tr("Ti avvisiamo quando arrivano")}
                    </span>
                  ) : (
                    <button type="button" onClick={notify} className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
                      <Bell className="h-3 w-3" /> {tr("Avvisami quando arrivano")}
                    </button>
                  ))}
              </>
            )}
          </span>
        )}
        {adStats && (
          <Tooltip label={tr("Mediana dei punti medi delle retribuzioni indicate negli annunci inclusi nell'analisi.")}>
            <span className="inline-flex items-center gap-1.5">
              <Badge tone="green">{tr("Annunci di lavoro")}</Badge>
              {tr("Mediana {0} · {1} annunci", [eur(adStats.median), adStats.n])}
            </span>
          </Tooltip>
        )}
        {minimum && (
          <Tooltip label={tr("Minimo contrattuale annuo del livello (minimo mensile × mensilità): {0}", [minimum.table])}>
            <span className="inline-flex items-center gap-1.5">
              <Badge tone="amber">{tr("Minimo CCNL")}</Badge>
              {tr("Livello {0}: {1}", [minimum.level, eur(minimum.annual)])}
            </span>
          </Tooltip>
        )}
      </div>
      {(ref || ses) && (
        <p className="text-[11px] text-faint">
          <span className="font-semibold">{tr("Contesto")}:</span>{" "}
          {[
            ref && (
              <Tooltip key="inps" label={tr("Retribuzione media annua dei dipendenti privati a tempo pieno tutto l'anno (Osservatorio INPS, {0}); comprende variabile e mensilità aggiuntive. È la media della qualifica, non del ruolo.", [ref.year])}>
                <span>{tr("INPS, media {0} · {1}: {2}", [tr(ref.qualifica), tr(ref.where), eur(ref.value)])}</span>
              </Tooltip>
            ),
            ses && (
              <Tooltip key="ses" label={tr("Retribuzione lorda media annua del gruppo professionale (indagine Eurostat sulle retribuzioni, Italia, {0}; per settore: aziende con almeno 10 dipendenti). È la media del gruppo, non del ruolo.", [ses.year])}>
                <span>{tr("Eurostat, media {0} · {1}: {2}", [tr(ses.group), tr(ses.context), eur(ses.value)])}</span>
              </Tooltip>
            ),
          ]
            .filter(Boolean)
            .flatMap((el, i) => (i ? [<span key={`s${i}`}> · </span>, el] : [el]))}
        </p>
      )}
    </div>
  );
}

/** "Confronta per livello" / "Confronta per job title". */
export function CompareMode({ mode, onChange }: { mode: "livello" | "titolo"; onChange: (m: "livello" | "titolo") => void }) {
  return (
    <div className="flex rounded-lg bg-canvas p-0.5 text-[12px] font-semibold">
      {(
        [
          ["livello", "Confronta per livello"],
          ["titolo", "Confronta per job title"],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          className={`rounded-md px-2.5 py-1 transition-colors ${mode === id ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`}
        >
          {tr(label)}
        </button>
      ))}
    </div>
  );
}

/** The comparison in plain words: "Confronto: Engineering P3 · Metalmeccanico · 50–249 dipendenti · Lombardia". */
export function ComparePerimeter({ role, std, scope, sector }: { role: string; std?: StdLevel; scope: BenchmarkScope; sector?: string }) {
  const seniority = scope.seniority !== "auto" ? SENIORITIES.find((x) => x.id === scope.seniority)?.label : undefined;
  const parts = [
    std ? levelLabel(tr(std.family), std.level) : role,
    sector === ALL_SECTORS ? tr("Tutti i settori") : sector,
    scope.size ? tr("{0} dipendenti", [tr(SIZE_SHORT[scope.size] ?? scope.size)]) : tr("Qualsiasi dimensione"),
    tr(geoLabel(scope)),
    seniority && tr(seniority),
  ].filter(Boolean);
  return (
    <p className="text-[12.5px]">
      <span className="font-semibold">{tr("Confronto")}:</span> {parts.join(" · ")}
      {!std && <span className="text-muted"> · {tr("per job title")}</span>}
    </p>
  );
}
