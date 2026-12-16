"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { Badge, Tooltip } from "../ui/ui";
import { tr } from "../i18n/i18n";
import { ExportButton } from "../export/ExportButton";
import type { ExcelSheet } from "../export/excel";
import { CONFIDENCE_LABELS, REASON_LABELS, SOURCE_LABELS, callMarket, fmtEur, fmtInt, levelText, marketError, num, ralRange } from "./api";

interface Report {
  sources: { source: string; collected: number; with_pay: number; duplicates: number; valid: number; excluded: number }[];
  reasons: { reason: string; n: number }[];
  roles: { minObservations: number; active: number; above: number; list: { name: string; observations: number; above_threshold: boolean | null; valid: number; confidence: string | null }[] };
  costs: { byProvider: { provider: string; eur: number; estimated: boolean }[]; total: number; per1000Collected: number | null; per1000Valid: number | null };
  examples: {
    title: string;
    source: string;
    url: string | null;
    text: string;
    status: string;
    excluded_reason: string | null;
    role_id: string | null;
    seniority: string | null;
    level: string | null;
    level_min: string | null;
    level_max: string | null;
    points: number | null;
    level_reason: string | null;
    ral_min: number | null;
    ral_max: number | null;
    months_assumed: boolean;
    pay_stated: { testo?: string } | null;
    ccnl: string | null;
    ccnl_level: string | null;
    contract: string | null;
    province: string | null;
    confidence: string | null;
    issues: string[] | null;
  }[];
  calibration: { roles: { role: string; ads: number; internal: number; n_ads: number; companies: number }[]; sameLevel: number | null; withinOneLevel: number | null; meanAbsPoints: number | null };
}

const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);

/** First milestone report: what each source gave, why ads were left out, roles over the threshold, cost per 1,000 ads, examples, calibration. */
export function ReportTab() {
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    callMarket<Report>("report").then(setData, (e) => setError(marketError(e)));
  }, []);

  if (error) return <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">{error}</div>;
  if (!data)
    return (
      <div className="grid h-40 place-items-center text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );

  const sheets = (): ExcelSheet[] => [
    {
      name: tr("Fonti"),
      columns: [
        { header: tr("Fonte"), kind: "text" },
        { header: tr("Raccolti"), kind: "number" },
        { header: tr("Con RAL"), kind: "number" },
        { header: tr("Duplicati"), kind: "number" },
        { header: tr("Validi"), kind: "number" },
        { header: tr("Esclusi"), kind: "number" },
      ],
      rows: data.sources.map((s) => [SOURCE_LABELS[s.source] ?? s.source, s.collected, s.with_pay, s.duplicates, s.valid, s.excluded]),
    },
    {
      name: tr("Ruoli"),
      columns: [
        { header: tr("Ruolo"), kind: "text" },
        { header: tr("Osservazioni"), kind: "number" },
        { header: tr("Annunci validi"), kind: "number" },
        { header: tr("Sopra soglia"), kind: "text" },
        { header: tr("Affidabilità"), kind: "text" },
      ],
      rows: data.roles.list.map((r) => [r.name, num(r.observations), num(r.valid), r.above_threshold ? tr("Sì") : tr("No"), r.confidence ? tr(CONFIDENCE_LABELS[r.confidence] ?? r.confidence) : ""]),
    },
    {
      name: tr("Calibrazione"),
      columns: [
        { header: tr("Ruolo"), kind: "text" },
        { header: tr("Punti dagli annunci"), kind: "number" },
        { header: tr("Punti delle aziende clienti"), kind: "number" },
        { header: tr("Annunci"), kind: "number" },
        { header: tr("Aziende"), kind: "number" },
      ],
      rows: data.calibration.roles.map((c) => [c.role, c.ads, c.internal, c.n_ads, c.companies]),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <ExportButton name={tr("Report mercato")} sheets={sheets} />
      </div>
      <div className="grid grid-cols-4 gap-2">
        {[
          ["Annunci raccolti", fmtInt(data.sources.reduce((s, x) => s + x.collected, 0))],
          ["Con RAL", fmtInt(data.sources.reduce((s, x) => s + x.with_pay, 0))],
          [tr("Ruoli sopra {0} osservazioni", [data.roles.minObservations]), `${data.roles.above} / ${data.roles.active}`],
          ["Costo ogni 1.000 annunci validi", fmtEur(data.costs.per1000Valid, 2)],
        ].map(([l, v]) => (
          <div key={l} className="card px-3 py-2">
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{tr(l)}</p>
            <p className="mt-0.5 text-[16px] font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-4">
        <section className="card p-4">
          <p className="text-[13px] font-semibold">{tr("Per fonte")}</p>
          <table className="mt-2 w-full text-[12px]">
            <thead>
              <tr className="text-left text-[10.5px] font-bold uppercase tracking-wide text-muted">
                <th className="py-1">{tr("Fonte")}</th>
                <th className="py-1 text-right">{tr("Raccolti")}</th>
                <th className="py-1 text-right">{tr("Con RAL")}</th>
                <th className="py-1 text-right">{tr("Validi")}</th>
                <th className="py-1 text-right">{tr("Esclusi")}</th>
              </tr>
            </thead>
            <tbody>
              {data.sources.map((s) => (
                <tr key={s.source} className="border-t border-line">
                  <td className="py-1">{SOURCE_LABELS[s.source] ?? s.source}</td>
                  <td className="py-1 text-right tabular-nums">{fmtInt(s.collected)}</td>
                  <td className="py-1 text-right tabular-nums">{fmtInt(s.with_pay)}</td>
                  <td className="py-1 text-right tabular-nums">{fmtInt(s.valid)}</td>
                  <td className="py-1 text-right tabular-nums">{fmtInt(s.excluded)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card p-4">
          <p className="text-[13px] font-semibold">{tr("Motivi di esclusione")}</p>
          <ul className="mt-2 space-y-1 text-[12px]">
            {data.reasons.map((r) => (
              <li key={r.reason} className="flex justify-between">
                <span>{tr(REASON_LABELS[r.reason] ?? r.reason)}</span>
                <span className="tabular-nums text-muted">{fmtInt(r.n)}</span>
              </li>
            ))}
            {!data.reasons.length && <li className="text-muted">—</li>}
          </ul>
        </section>
        <section className="card p-4">
          <p className="text-[13px] font-semibold">{tr("Costi reali")}</p>
          <ul className="mt-2 space-y-1 text-[12px]">
            {data.costs.byProvider.map((c) => (
              <li key={c.provider} className="flex justify-between">
                <span>
                  {SOURCE_LABELS[c.provider] ?? c.provider}
                  {c.estimated && <span className="ml-1 text-[10.5px] text-muted">({tr("in parte stimato")})</span>}
                </span>
                <span className="tabular-nums">{fmtEur(c.eur, 2)}</span>
              </li>
            ))}
            <li className="flex justify-between border-t border-line pt-1 font-semibold">
              <span>{tr("Totale")}</span>
              <span className="tabular-nums">{fmtEur(data.costs.total, 2)}</span>
            </li>
            <li className="flex justify-between text-muted">
              <span>{tr("Ogni 1.000 annunci raccolti")}</span>
              <span className="tabular-nums">{fmtEur(data.costs.per1000Collected, 2)}</span>
            </li>
          </ul>
        </section>
      </div>

      <section className="card p-4">
        <div className="flex items-baseline gap-3">
          <p className="text-[13px] font-semibold">{tr("Calibrazione dei livelli")}</p>
          <span className="text-[12px] text-muted">
            {tr("Stesso livello: {0} · entro un livello: {1} · scarto medio {2} punti", [
              pct(data.calibration.sameLevel),
              pct(data.calibration.withinOneLevel),
              data.calibration.meanAbsPoints == null ? "—" : data.calibration.meanAbsPoints.toFixed(1),
            ])}
          </span>
        </div>
        {!data.calibration.roles.length ? (
          <p className="mt-2 text-[12.5px] text-muted">{tr("Nessun ruolo con punti confermati dalle aziende clienti.")}</p>
        ) : (
          <table className="mt-2 w-full text-[12px]">
            <thead>
              <tr className="text-left text-[10.5px] font-bold uppercase tracking-wide text-muted">
                <th className="py-1">{tr("Ruolo")}</th>
                <th className="py-1 text-right">{tr("Punti dagli annunci")}</th>
                <th className="py-1 text-right">{tr("Punti delle aziende clienti")}</th>
                <th className="py-1 text-right">{tr("Annunci")}</th>
                <th className="py-1 text-right">{tr("Aziende")}</th>
              </tr>
            </thead>
            <tbody>
              {data.calibration.roles.map((c) => (
                <tr key={c.role} className="border-t border-line">
                  <td className="py-1">{c.role}</td>
                  <td className="py-1 text-right tabular-nums">{c.ads}</td>
                  <td className="py-1 text-right tabular-nums">{c.internal}</td>
                  <td className="py-1 text-right tabular-nums">{c.n_ads}</td>
                  <td className="py-1 text-right tabular-nums">{c.companies}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card p-4">
        <p className="text-[13px] font-semibold">{tr("Esempi da controllare")}</p>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {data.examples.map((x, i) => (
            <div key={i} className="rounded-xl border border-line p-3 text-[12px]">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-semibold">{x.title}</span>
                {x.url && (
                  <Tooltip label="Apri l'annuncio originale">
                    <a href={x.url} target="_blank" rel="noreferrer" aria-label={tr("Apri l'annuncio originale")} className="text-faint hover:text-brand">
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </Tooltip>
                )}
                <span className="flex-1" />
                {x.status === "ok" ? <Badge tone="green">{tr("Valido")}</Badge> : <Badge tone="grey">{tr(REASON_LABELS[x.excluded_reason ?? ""] ?? x.excluded_reason ?? "")}</Badge>}
              </div>
              <p className="mt-1 line-clamp-3 text-muted">{x.text}</p>
              <dl className="mt-2 grid grid-cols-[110px_1fr] gap-x-2 gap-y-0.5">
                <dt className="text-muted">{tr("Retribuzione scritta")}</dt>
                <dd>{x.pay_stated?.testo ?? "—"}</dd>
                <dt className="text-muted">RAL</dt>
                <dd>
                  {ralRange(x)}
                  {x.months_assumed && ` (${tr("13 mensilità assunte")})`}
                </dd>
                <dt className="text-muted">{tr("Ruolo")}</dt>
                <dd>{[x.role_id, x.seniority].filter(Boolean).join(" · ") || "—"}</dd>
                <dt className="text-muted">{tr("Livello")}</dt>
                <dd>
                  {levelText(x)}
                  {x.points != null && ` · ${x.points} ${tr("punti")}`}
                  {x.level_reason && <span className="block text-muted">{x.level_reason}</span>}
                </dd>
                <dt className="text-muted">CCNL</dt>
                <dd>{[x.ccnl, x.ccnl_level].filter(Boolean).join(" · ") || "—"}</dd>
                <dt className="text-muted">{tr("Contratto · luogo")}</dt>
                <dd>{[x.contract, x.province].filter(Boolean).join(" · ") || "—"}</dd>
                <dt className="text-muted">{tr("Confidenza")}</dt>
                <dd>
                  {x.confidence == null ? "—" : Number(x.confidence).toFixed(2)}
                  {!!x.issues?.length && <span className="text-muted"> · {x.issues.join(" · ")}</span>}
                </dd>
              </dl>
            </div>
          ))}
          {!data.examples.length && <p className="text-[12.5px] text-muted">{tr("Nessun annuncio letto finora.")}</p>}
        </div>
      </section>
    </div>
  );
}
