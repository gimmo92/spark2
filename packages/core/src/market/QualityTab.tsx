"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { Tooltip } from "../ui/ui";
import { tr } from "../i18n/i18n";
import { PostingActions } from "./PostingFix";
import { cellName } from "./RoleDetail";
import { ALERT_LABELS, callMarket, fmtDate, fmtEur, levelText, marketError, ralRange, type Posting } from "./api";

interface Alert {
  cell_key: string;
  kind: string;
  role_name: string | null;
  search_role_id: string | null;
  p10: number | null;
  p50: number | null;
  p90: number | null;
  observations: number | null;
  first_seen: string;
  detail: Record<string, unknown> | null;
}
interface QualityData {
  alerts: Alert[];
  review: (Posting & { level_confidence: string | null })[];
  roles: { id: string; name: string }[];
}

/** Benchmark cells with active alerts, and the latest uncertain ads to check by hand. */
export function QualityTab({ open }: { open: (searchRoleId: string) => void }) {
  const [data, setData] = useState<QualityData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await callMarket<QualityData>("quality"));
    } catch (e) {
      setError(marketError(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load from the server
    void load();
  }, [load]);

  if (error) return <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">{error}</div>;
  if (!data)
    return (
      <div className="grid h-40 place-items-center text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );

  return (
    <div className="space-y-4">
      <section className="card overflow-x-auto">
        <p className="px-4 pt-3 text-[13px] font-semibold">
          {tr("Alert attivi")} <span className="font-normal text-muted">· {data.alerts.length}</span>
        </p>
        <table className="mt-2 w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[10.5px] font-bold uppercase tracking-wide text-muted">
              <th className="px-4 py-1.5">{tr("Ruolo")}</th>
              <th className="px-2 py-1.5">{tr("Cella")}</th>
              <th className="px-2 py-1.5">{tr("Problema")}</th>
              <th className="px-2 py-1.5 text-right">P10</th>
              <th className="px-2 py-1.5 text-right">P50</th>
              <th className="px-2 py-1.5 text-right">P90</th>
              <th className="px-2 py-1.5 text-right">n</th>
              <th className="px-2 py-1.5">{tr("Dal")}</th>
            </tr>
          </thead>
          <tbody>
            {data.alerts.map((a) => (
              <tr
                key={a.cell_key + a.kind}
                onClick={() => a.search_role_id && open(a.search_role_id)}
                className={`border-b border-line last:border-0 ${a.search_role_id ? "cursor-pointer hover:bg-canvas/60" : ""}`}
              >
                <td className="px-4 py-1.5 font-medium">{a.role_name ?? "—"}</td>
                <td className="px-2 py-1.5 text-muted">{cellName(a.cell_key)}</td>
                <td className="px-2 py-1.5">{tr(ALERT_LABELS[a.kind] ?? a.kind)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{fmtEur(a.p10)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{fmtEur(a.p50)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{fmtEur(a.p90)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{a.observations ?? "—"}</td>
                <td className="px-2 py-1.5">{fmtDate(a.first_seen)}</td>
              </tr>
            ))}
            {!data.alerts.length && (
              <tr>
                <td colSpan={8} className="px-4 py-4 text-center text-muted">
                  {tr("Nessun alert attivo.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="card overflow-x-auto">
        <p className="px-4 pt-3 text-[13px] font-semibold">
          {tr("Annunci da rivedere")} <span className="font-normal text-muted">· {data.review.length}</span>
        </p>
        <table className="mt-2 w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[10.5px] font-bold uppercase tracking-wide text-muted">
              <th className="px-4 py-1.5">{tr("Annuncio")}</th>
              <th className="px-2 py-1.5">{tr("Ruolo")}</th>
              <th className="px-2 py-1.5 text-right">RAL</th>
              <th className="px-2 py-1.5">{tr("Livello")}</th>
              <th className="px-2 py-1.5 text-right">{tr("Confidenza")}</th>
              <th className="px-2 py-1.5">{tr("Note")}</th>
              <th className="px-2 py-1.5" />
            </tr>
          </thead>
          <tbody>
            {data.review.map((p) => (
              <tr key={p.raw_id} className="border-b border-line last:border-0">
                <td className="max-w-[280px] px-4 py-1.5">
                  <span className="flex items-center gap-1">
                    <span className="truncate font-medium">{p.title}</span>
                    {p.url && (
                      <Tooltip label="Apri l'annuncio originale">
                        <a href={p.url} target="_blank" rel="noreferrer" aria-label={tr("Apri l'annuncio originale")} className="text-faint hover:text-brand">
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </Tooltip>
                    )}
                  </span>
                  <span className="text-[11px] text-faint">{p.company ?? "—"}</span>
                </td>
                <td className="px-2 py-1.5">{p.role_name ?? "—"}</td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{ralRange(p)}</td>
                <td className="px-2 py-1.5">
                  {p.level_reason ? (
                    <Tooltip label={p.level_reason}>
                      <span className="cursor-help underline decoration-dotted">{levelText(p)}</span>
                    </Tooltip>
                  ) : (
                    levelText(p)
                  )}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">
                  {p.confidence == null ? "—" : Number(p.confidence).toFixed(2)}
                  {p.level_confidence != null && <span className="text-faint"> · {Number(p.level_confidence).toFixed(2)}</span>}
                </td>
                <td className="max-w-[220px] truncate px-2 py-1.5 text-[11.5px] text-muted">{(p.issues ?? []).join(" · ")}</td>
                <td className="px-2 py-1.5 text-right">
                  <PostingActions posting={p} roles={data.roles} onDone={() => void load()} />
                </td>
              </tr>
            ))}
            {!data.review.length && (
              <tr>
                <td colSpan={7} className="px-4 py-4 text-center text-muted">
                  {tr("Nessun annuncio da rivedere.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
