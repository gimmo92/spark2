"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { Eye, Upload, X } from "lucide-react";
import { localeTag, tr, useAccess, useData } from "@spark/core";
import { CompensationAnalysis } from "../lib/analysis/CompensationAnalysis";
import { DEMO_NAME, demoAnalysis } from "../lib/demoData";
import { usePayAnalyses } from "../store";
import { Results, type ResultsView } from "./Results";

const VIEWS: ResultsView[] = ["dashboard", "ccnl", "qualifica", "ruolo", "cdr", "parivalore", "dipendenti", "storico"];

/**
 * Trasparenza salariale: gender pay gaps (EU directive 2023/970) of the data loaded in Compensation →
 * Caricamento dati. The analysis and the view live in the URL (?analisi=…&vista=…; default the
 * latest data), so coming back from an employee's page reopens them. The route needs <Suspense>.
 */
export function TransparencyPage({ uploadHref = "/caricamento-dati", demoView = false }: { uploadHref?: string; /** Offer "Guarda la demo" while no data is uploaded (free plan). */ demoView?: boolean }) {
  const { analyses } = usePayAnalyses();
  const { allowed } = useAccess();
  const { hydrated } = useData();
  const canManage = allowed("transparency.manage");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const urlView = params.get("vista") as ResultsView | null;
  const view = urlView && VIEWS.includes(urlView) ? urlView : undefined;
  const doc = analyses.find((a) => a.id === params.get("analisi")) ?? analyses[0];
  const analysis = useMemo(() => (doc ? CompensationAnalysis.fromSnapshot(doc.snapshot) : null), [doc]);
  const remember = (id: string, v?: ResultsView) => router.replace(`${pathname}?analisi=${encodeURIComponent(id)}${v ? `&vista=${v}` : ""}`, { scroll: false });
  // demo view with invented people, offered while no data has been uploaded (?demo=1)
  const demo = demoView && !doc && params.get("demo") === "1";
  const setDemo = (on: boolean, v?: ResultsView) => router.replace(on ? `${pathname}?demo=1${v ? `&vista=${v}` : ""}` : pathname, { scroll: false });

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[14px] font-semibold">{tr("Trasparenza salariale")}</h1>
        </div>
        {analyses.length > 1 && doc && (
          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            {tr("Dati")}
            <select
              value={doc.id}
              onChange={(e) => remember(e.target.value, view)}
              className="rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-[12.5px] font-semibold text-ink outline-none focus:border-brand"
            >
              {analyses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {new Date(a.createdAt).toLocaleDateString(localeTag())}
                </option>
              ))}
            </select>
          </label>
        )}
        {canManage && (
          <Link href={uploadHref} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold text-brand hover:bg-brand-soft">
            <Upload className="h-3.5 w-3.5" /> {tr("Carica dati")}
          </Link>
        )}
      </div>

      {!hydrated ? (
        <div className="card h-40 animate-pulse" />
      ) : demo ? (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">
            <Eye className="h-4 w-4 shrink-0" />
            <span className="flex-1">{tr("Demo con dati di esempio: persone e retribuzioni sono inventate.")}</span>
            {canManage && (
              <Link href={uploadHref} className="rounded-lg px-2 py-1 underline hover:bg-amber-100">
                {tr("Carica i tuoi dati")}
              </Link>
            )}
            <button type="button" onClick={() => setDemo(false)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-amber-100">
              <X className="h-3.5 w-3.5" /> {tr("Esci dalla demo")}
            </button>
          </div>
          <Results key="demo" demo analysis={demoAnalysis()} name={DEMO_NAME} analysisId="demo" initialView={view} onView={(v) => setDemo(true, v)} />
        </>
      ) : !doc ? (
        <div className="card flex flex-col items-center gap-3 px-5 py-12 text-center">
          <div className="text-[13.5px] font-semibold">{tr("Carica i dati per vedere i divari retributivi della tua azienda")}</div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {canManage && (
              <Link
                href={uploadHref}
                className="btn-gradient flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-white"
              >
                <Upload className="h-3.5 w-3.5" /> {tr("Carica dati")}
              </Link>
            )}
            {demoView && (
            <button
              type="button"
              onClick={() => setDemo(true)}
              className="flex items-center gap-1.5 rounded-lg border border-[#dfe3ea] bg-white px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-brand hover:bg-brand-soft"
            >
              <Eye className="h-3.5 w-3.5" /> {tr("Guarda la demo")}
            </button>
            )}
          </div>
        </div>
      ) : !analysis ? (
        <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Questi dati sono in un formato precedente: caricali di nuovo.")}</div>
      ) : (
        <Results
          key={doc.id}
          analysis={analysis}
          name={doc.name}
          analysisId={doc.id}
          initialView={view}
          onView={(v) => remember(doc.id, v)}
          history={analyses}
        />
      )}
    </div>
  );
}
