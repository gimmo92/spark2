"use client";

import { useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { tr } from "../i18n/i18n";
import { downloadExcel, type ExcelSheet } from "./excel";

/**
 * "Esporta Excel" on a dashboard: `sheets` is called on click (build them from what the page shows,
 * with its filters), so nothing is computed until needed. Hidden while there is nothing to export.
 */
export function ExportButton({ name, sheets, disabled, className = "" }: { name: string; sheets: () => ExcelSheet[] | Promise<ExcelSheet[]>; disabled?: boolean; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={disabled || busy}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadExcel(name, await sheets());
        } finally {
          setBusy(false);
        }
      }}
      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[12.5px] font-semibold text-ink transition-colors hover:border-brand hover:text-brand disabled:opacity-50 print:hidden ${className}`}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />}
      {tr("Esporta Excel")}
    </button>
  );
}
