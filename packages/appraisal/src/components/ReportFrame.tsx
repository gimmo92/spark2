"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { tr } from "@spark/core";
import { itDate } from "../lib/appraisal";
import type { ReportDTO, ReportListDTO } from "../lib/report";
import { useReport } from "../store";
import { StatusPill } from "./ui";

const ERRORS: Record<string, string> = {
  forbidden: "Non hai accesso ai report delle valutazioni",
  module: "Funzione non attiva",
  missing: "Valutazione non trovata",
};

type View = "report" | "9box" | "calibrazione" | "skill-matrix";

/**
 * Header of the report pages: the appraisal picker (those the caller can see reports of), the tabs,
 * then the page body with the server-computed results. `refresh` reloads after a calibration.
 */
export function ReportFrame({ view, refresh = 0, children }: { view: View; refresh?: number; children: (r: ReportDTO) => React.ReactNode }) {
  const search = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const list = useReport<ReportListDTO>(null);
  const id = search.get("id") ?? list.data?.appraisals[0]?.id ?? null;
  const report = useReport<ReportDTO>(id, refresh);

  if (list.error) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr(ERRORS[list.error] ?? "Report non disponibile")}</div>;
  if (list.loading) return <div className="card h-40 animate-pulse" />;
  if (!list.data?.appraisals.length) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Nessuna valutazione avviata")}</div>;
  const current = list.data.appraisals.find((a) => a.id === id);
  const manage = report.data?.canCalibrate;
  const tabs = [
    ...(manage ? [{ key: "avanzamento", label: "Avanzamento", href: `/valutazioni/avanzamento?id=${id}` }] : []),
    { key: "report", label: "Report individuale", href: `/valutazioni/report?id=${id}` },
    { key: "9box", label: "9-box", href: `/valutazioni/9-box?id=${id}` },
    { key: "calibrazione", label: manage ? "Calibrazione" : "Distribuzione", href: `/valutazioni/calibrazione?id=${id}` },
    { key: "skill-matrix", label: "Skill matrix", href: `/valutazioni/skill-matrix?id=${id}` },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label={tr("Valutazione")}
          className="rounded-lg border border-transparent bg-transparent py-1 pr-2 text-[18px] font-bold outline-none hover:border-line focus:border-brand"
          value={id ?? ""}
          onChange={(e) => {
            const next = new URLSearchParams(search.toString());
            next.set("id", e.target.value);
            next.delete("persona");
            router.push(`${path}?${next.toString()}`);
          }}
        >
          {list.data.appraisals.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
        </select>
        {current && (
          <>
            <StatusPill status={current.status as "attiva" | "chiusa"} />
            <span className="text-[12.5px] text-muted">
              {itDate(current.startDate)} → {itDate(current.endDate)}
            </span>
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-1 border-b border-line print:hidden">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            className={`-mb-px border-b-2 px-3 py-2 text-[12.5px] font-semibold ${t.key === view ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"}`}
          >
            {tr(t.label)}
          </Link>
        ))}
      </div>
      {report.error ? (
        <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr(ERRORS[report.error] ?? "Report non disponibile")}</div>
      ) : !report.data ? (
        <div className="card h-56 animate-pulse" />
      ) : (
        children(report.data)
      )}
    </div>
  );
}
