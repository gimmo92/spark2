"use client";

import { useState } from "react";
import { Lock } from "lucide-react";
import { Badge, GhostButton, Modal, Tooltip, tr } from "@spark/core";
import type { BenchmarkScope } from "../lib/benchmark";
import { libraryMinimum } from "../lib/ccnl";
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
 * occupation group are official data. With `door` (free plan smoke test) about four benchmarks in
 * five also show a locked "Dati Spark" badge: a click explains it is coming and counts the
 * company's interest (`_interest`, shown to staff in the Spark panel). No figure is shown for it.
 */
export function BenchmarkSource({
  qualification,
  isco,
  section,
  scope,
  door,
  ccnl,
  level,
}: {
  /** CCNL and level of the role: their official annual minimum (Spark library) is shown. */
  ccnl?: string;
  level?: string;
  qualification?: string;
  isco?: string;
  section?: string;
  scope: BenchmarkScope;
  /** Role and a stable key of the benchmark (role + scope). */
  door?: { role: string; seed: string };
}) {
  const ref = inpsAverage(qualification, scope);
  const ses = sesAverage(isco, section, scope);
  const minimum = libraryMinimum(ccnl, level);
  const [open, setOpen] = useState(false);
  const showDoor = !!door && hash(door.seed) % 5 !== 0;

  const openDoor = () => {
    setOpen(true);
    void fetch("/api/transparency/benchmark-search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ interest: "spark-data", role: door?.role }),
    }).catch(() => undefined);
  };

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-muted">
      <Tooltip
        label={tr(
          "Minimo, quartili, mediana e massimo sono stimati dall'AI per il ruolo e il perimetro, usando come riferimento le medie ufficiali INPS {0} e la struttura delle retribuzioni Eurostat (distribuzione, dimensione aziendale, settore).",
          [INPS_YEAR],
        )}
      >
        <span className="inline-flex items-center gap-1.5">
          <Badge tone="grey">{tr("Stima AI")}</Badge>
          {tr("Range di mercato")}
        </span>
      </Tooltip>
      {showDoor && (
        <Tooltip label={tr("Confronto con le retribuzioni reali delle aziende Spark")}>
          <button type="button" onClick={openDoor} className="inline-flex items-center gap-1.5 rounded-md hover:text-ink">
            <Badge>{tr("Dati Spark")}</Badge>
            <Lock className="h-3 w-3" />
            <span className="font-semibold text-brand">{tr("In arrivo")}</span>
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
        <Modal title={tr("Dati Spark")} onClose={() => setOpen(false)} footer={<GhostButton onClick={() => setOpen(false)}>{tr("Chiudi")}</GhostButton>}>
          <div className="space-y-2.5 text-[13px] leading-relaxed">
            <p>{tr("Stiamo raccogliendo le retribuzioni reali di aziende come la tua, per confrontare ogni ruolo con quello che pagano davvero le aziende simili.")}</p>
            <p>{tr("Il dato di questo ruolo si sblocca appena abbastanza aziende lo condividono, in forma aggregata e anonima.")}</p>
            <p className="text-muted">{tr("Puoi contribuire da Guadagna crediti: inserisci la retribuzione di un ruolo e ottieni un credito.")}</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
