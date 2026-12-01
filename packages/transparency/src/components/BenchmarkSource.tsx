"use client";

import { Badge, Tooltip, tr } from "@spark/core";
import type { BenchmarkScope } from "../lib/benchmark";
import { inpsAverage, sesAverage } from "../lib/inps";
import { INPS_YEAR } from "../lib/inpsData";

const eur = (n: number) => `${n.toLocaleString("it-IT")} €`;

/**
 * Where a benchmark's figures come from: the market range is estimated by AI (anchored to the
 * INPS averages), the INPS average of the role's qualification in the scope is official data.
 */
export function BenchmarkSource({ qualification, isco, section, scope }: { qualification?: string; isco?: string; section?: string; scope: BenchmarkScope }) {
  const ref = inpsAverage(qualification, scope);
  const ses = sesAverage(isco, section, scope);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-muted">
      <Tooltip label={tr("Minimo, quartili, mediana e massimo sono stimati dall'AI per il ruolo e il perimetro, usando come riferimento le medie ufficiali INPS {0} e la struttura delle retribuzioni Eurostat (distribuzione, dimensione aziendale, settore).", [INPS_YEAR])}>
        <span className="inline-flex items-center gap-1.5">
          <Badge tone="grey">{tr("Stima AI")}</Badge>
          {tr("Range di mercato")}
        </span>
      </Tooltip>
      {ref && (
        <Tooltip label={tr("Retribuzione media annua dei dipendenti privati a tempo pieno tutto l'anno (Osservatorio INPS, {0}); comprende variabile e mensilità aggiuntive.", [ref.year])}>
          <span className="inline-flex items-center gap-1.5">
            <Badge tone="navy">INPS</Badge>
            {tr("Media {0} · {1}: {2}", [tr(ref.qualifica), tr(ref.where), eur(ref.value)])}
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
    </div>
  );
}
