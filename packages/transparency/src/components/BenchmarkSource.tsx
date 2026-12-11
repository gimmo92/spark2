"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { Badge, GhostButton, Modal, Tooltip, tr, useSparkConfig } from "@spark/core";
import type { BenchmarkScope } from "../lib/benchmark";
import { libraryMinimum } from "../lib/ccnl";
import { jobAdsStats, sparkRange, type JobAd } from "../lib/jobAds";
import { inpsAverage, sesAverage } from "../lib/inps";
import { INPS_YEAR } from "../lib/inpsData";

const eur = (n: number) => `${n.toLocaleString("it-IT")} €`;

/** Stable hash of a string (FNV-1a), to show the "Dati Spark" door on some benchmarks only. */
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Where a benchmark's figures come from: the market range is estimated by AI (anchored to INPS and
 * Eurostat), the INPS average of the role's qualification and the Eurostat average of its
 * occupation group are official data. With `door` (free plan smoke test) about 19 benchmarks in
 * 20 also show "Dati Spark (beta)" = the median of the job ads found for the role ± 10% (owner, 2026-12-11;
 * without ads the AI median ± 10%), an info icon saying it is an estimate until
 * companies share their pay; a click explains it and counts the company's interest (`_interest`,
 * shown to staff in the Spark panel). Never present it as real companies' data (owner, 2026-12-02).
 */
export function BenchmarkSource({
  qualification,
  isco,
  section,
  scope,
  door,
  byAds,
  ccnl,
  level,
}: {
  /** CCNL and level of the role: their official annual minimum (Spark library) is shown. */
  ccnl?: string;
  level?: string;
  qualification?: string;
  /** The range was brought to the level of the job ads (`adsRange`). */
  byAds?: boolean;
  isco?: string;
  section?: string;
  scope: BenchmarkScope;
  /** Role, a stable key of the benchmark (role + scope), its AI median and its job ads (undefined while they load). */
  door?: { role: string; seed: string; median: number; ads?: JobAd[] };
}) {
  const ref = inpsAverage(qualification, scope);
  const ses = sesAverage(isco, section, scope);
  const minimum = libraryMinimum(ccnl, level);
  const [open, setOpen] = useState(false);
  // clicks are counted and credits exist only on the free plan
  const free = !!useSparkConfig().multiTenant;
  const adsMedian = door?.ads ? jobAdsStats(door.ads)?.median : undefined;
  const spark = door?.ads && sparkRange(adsMedian ?? door.median);
  const showDoor = !!door && hash(door.seed) % 20 !== 0;

  const openDoor = () => {
    setOpen(true);
    if (!free) return;
    void fetch("/api/transparency/benchmark-search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ interest: "spark-data", role: door?.role }),
    }).catch(() => undefined);
  };

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-muted">
      <Tooltip
        label={byAds ? tr("Il livello della mediana viene dagli annunci di lavoro trovati per il ruolo; l'ampiezza del range è stimata dall'AI.") : tr(
          "Minimo, quartili, mediana e massimo sono stimati dall'AI per il ruolo e il perimetro, usando come riferimento le medie ufficiali INPS {0} e la struttura delle retribuzioni Eurostat (distribuzione, dimensione aziendale, settore).",
          [INPS_YEAR],
        )}
      >
        <span className="inline-flex items-center gap-1.5">
          <Badge tone="grey">{tr("Stima AI")}</Badge>
          {tr("Range di mercato")}
        </span>
      </Tooltip>
      {showDoor && door && (
        <Tooltip label={tr(adsMedian != null ? "Beta: stima dalla mediana degli annunci di lavoro (± 10%), in attesa delle retribuzioni condivise dalle aziende Spark" : "Beta: stima AI, in attesa delle retribuzioni condivise dalle aziende Spark")}>
          <button type="button" onClick={openDoor} className="inline-flex items-center gap-1.5 rounded-md hover:text-ink">
            <Badge>{tr("Dati Spark (beta)")}</Badge>
            {spark ? <span className="font-semibold text-ink">{`${eur(spark.low)} – ${eur(spark.high)}`}</span> : <span className="h-3 w-28 animate-pulse rounded bg-canvas" aria-label={tr("Caricamento…")} />}
            <Info className="h-3 w-3" />
          </button>
        </Tooltip>
      )}
      {ref && (
        <Tooltip label={tr("Retribuzione media annua dei dipendenti privati a tempo pieno tutto l'anno (Osservatorio INPS, {0}); comprende variabile e mensilità aggiuntive.", [ref.year])}>
          <span className="inline-flex items-center gap-1.5">
            <Badge tone="navy">INPS</Badge>
            {tr("Media {0} · {1}: {2}", [tr(ref.qualifica), tr(ref.where), eur(ref.value)])}
          </span>
        </Tooltip>
      )}
      {minimum && (
        <Tooltip label={tr("Minimo contrattuale annuo del livello (minimo mensile × mensilità): {0}", [minimum.table])}>
          <span className="inline-flex items-center gap-1.5">
            <Badge tone="amber">CCNL</Badge>
            {tr("Minimo livello {0}: {1}", [minimum.level, eur(minimum.annual)])}
          </span>
        </Tooltip>
      )}
      {ses && (
        <Tooltip label={tr("Retribuzione lorda media annua del gruppo professionale (indagine Eurostat sulle retribuzioni, Italia, {0}; per settore: aziende con almeno 10 dipendenti).", [ses.year])}>
          <span className="inline-flex items-center gap-1.5">
            <Badge tone="green">Eurostat</Badge>
            {tr("Media {0} · {1}: {2}", [tr(ses.group), tr(ses.context), eur(ses.value)])}
          </span>
        </Tooltip>
      )}
      {open && (
        <Modal title={tr("Dati Spark (beta)")} onClose={() => setOpen(false)} footer={<GhostButton onClick={() => setOpen(false)}>{tr("Chiudi")}</GhostButton>}>
          <div className="space-y-2.5 text-[13px] leading-relaxed">
            <p>{tr("Stiamo raccogliendo le retribuzioni reali di aziende come la tua, per confrontare ogni ruolo con quello che pagano davvero le aziende simili.")}</p>
            <p>{tr(adsMedian != null ? "Finché i dati condivisi non bastano, questa è una stima: la mediana degli annunci di lavoro trovati per il ruolo, più o meno il 10%. Diventa il dato reale appena abbastanza aziende lo condividono, in forma aggregata e anonima." : "Finché i dati condivisi non bastano, l'intervallo di questo ruolo è una stima AI. Diventa il dato reale appena abbastanza aziende lo condividono, in forma aggregata e anonima.")}</p>
            {free && <p className="text-muted">{tr("Puoi contribuire da Guadagna crediti: inserisci la retribuzione di un ruolo e ottieni un credito.")}</p>}
          </div>
        </Modal>
      )}
    </div>
  );
}
