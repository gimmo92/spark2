"use client";

import { useEffect } from "react";
import { FlaskConical, Loader2, LogOut } from "lucide-react";
import { useCore } from "../shell/SparkProvider";
import { tr } from "../i18n/i18n";
import { DEMO_UNAVAILABLE, leaveDemo, openDemo } from "./demo";

/** Next to the lock of a menu entry: opens the feature on example data. */
export function DemoButton({ href, label }: { href: string; label: string }) {
  return (
    <button
      type="button"
      onClick={() => openDemo(href)}
      aria-label={tr("Demo di {0}", [tr(label)])}
      className="shrink-0 rounded-md bg-brand-soft px-1.5 py-0.5 text-[10.5px] font-bold text-brand transition-colors hover:bg-brand hover:text-white"
    >
      {tr("Demo")}
    </button>
  );
}

/** On every page of the demo: what the visitor is looking at, and the way out. */
export function DemoBar() {
  const { notify } = useCore();
  useEffect(() => {
    const on = () => notify(tr("Non disponibile nella demo"));
    window.addEventListener(DEMO_UNAVAILABLE, on);
    return () => window.removeEventListener(DEMO_UNAVAILABLE, on);
  }, [notify]);
  return (
    <div role="status" className="sticky top-0 z-40 mb-3 flex items-center gap-2 rounded-xl bg-ink px-3 py-2 text-[12.5px] text-white shadow-md print:hidden">
      <FlaskConical className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{tr("Demo")}</span> <span className="text-white/70">· {tr("azienda e dati di esempio, le modifiche non vengono salvate")}</span>
      </span>
      <button type="button" onClick={leaveDemo} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 font-semibold text-ink hover:bg-white/90">
        <LogOut className="h-3.5 w-3.5" /> {tr("Esci dalla demo")}
      </button>
    </div>
  );
}

export function DemoLoading() {
  return (
    <div className="grid min-h-screen place-items-center">
      <Loader2 className="h-6 w-6 animate-spin text-brand" aria-label={tr("Caricamento…")} />
    </div>
  );
}
