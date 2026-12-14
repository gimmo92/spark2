"use client";

import { useEffect, useState } from "react";
import type { ReportLite } from "../lib/succession";

/** Results of the appraisals (Valutazioni module on), read from /api/appraisal/report; [] when off or not allowed. */
export function useAppraisalReports(on: boolean) {
  const [reports, setReports] = useState<ReportLite[] | null>(on ? null : []);
  useEffect(() => {
    if (!on) return;
    let live = true;
    (async () => {
      const list = (await fetch("/api/appraisal/report", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)) as { appraisals: { id: string }[] } | null;
      const out: ReportLite[] = [];
      for (const a of list?.appraisals ?? []) {
        const r = await fetch(`/api/appraisal/report?id=${encodeURIComponent(a.id)}`, { cache: "no-store" }).catch(() => null);
        if (r?.ok) out.push((await r.json()) as ReportLite);
      }
      if (live) setReports(out);
    })();
    return () => {
      live = false;
    };
  }, [on]);
  return reports;
}
