"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, FileSpreadsheet, FolderOpen, Loader2, Sparkles, Trash2, Upload } from "lucide-react";
import { Badge, GhostButton, Modal, PrimaryButton, Tooltip, localeTag, tr, useCore } from "@spark/core";
import { COLUMN_ROLES, MAPPING_REQUIRED_ROLES, MAPPING_UI_SECTIONS, getRoleLabel, type ColumnMapping, type ColumnRole } from "../lib/columnRoles";
import { parseExcelFromFile, WorkbookParseError, type ParsedWorkbook } from "../lib/parseWorkbook";
import { mergeAiMapping, profileColumns } from "../lib/columnProfile";
import { TEA_V2_EXPECTED_HEADERS, type SchemaCheckResult } from "../lib/provaTrasparenzaAdapter";

// Steps of the data upload (Compensation → Caricamento dati): file, column check, saved data list.

/** Empty payroll template with the expected columns (the Spark / TEA layout). */
async function downloadTemplate() {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Dipendenti");
  ws.addRow(TEA_V2_EXPECTED_HEADERS);
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((c) => (c.width = 22));
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "tracciato-trasparenza-retributiva.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}

export function UploadStep({ canManage, onLoaded }: { canManage: boolean; onLoaded: (f: ParsedWorkbook & { fileName: string }) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  const load = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const parsed = await parseExcelFromFile(file);
      if (!parsed.headers.length || !parsed.rows.length) setError(tr("Il file non contiene righe di dati."));
      else onLoaded({ ...parsed, fileName: file.name });
    } catch (e) {
      setError(e instanceof WorkbookParseError && e.code === "empty" ? tr("Il file non contiene righe di dati.") : tr("Impossibile leggere il file."));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  if (!canManage) {
    return (
      <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Il caricamento dei dati è riservato a chi gestisce la trasparenza retributiva.")}</div>
    );
  }

  return (
    <div className="grid gap-3.5 lg:grid-cols-[1fr_300px]">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void load(e.dataTransfer.files[0]);
        }}
        className={`card flex flex-col items-center justify-center gap-3 border-2 border-dashed px-6 py-12 text-center transition-colors ${drag ? "border-brand bg-brand-soft/40" : "border-transparent"}`}
      >
        <div className="grid h-12 w-12 place-items-center rounded-full bg-brand-soft text-brand">
          <FileSpreadsheet className="h-6 w-6" />
        </div>
        <div>
          <p className="text-[14px] font-semibold">{tr("Carica il tracciato retributivo")}</p>
          <p className="mt-1 text-[12.5px] text-muted">{tr("File .xlsx o .csv, una riga per dipendente. Trascinalo qui o sceglilo dal computer.")}</p>
        </div>
        <input ref={input} type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => void load(e.target.files?.[0])} />
        <PrimaryButton disabled={busy} onClick={() => input.current?.click()} className="flex items-center gap-1.5">
          <Upload className="h-3.5 w-3.5" strokeWidth={3} /> {busy ? tr("Lettura file…") : tr("Scegli file")}
        </PrimaryButton>
        {error && <p className="max-w-md text-[12.5px] font-semibold text-red-600">{error}</p>}
        <p className="text-[11.5px] text-faint">{tr("Il file viene letto nel browser: nel database si salvano solo i dati dell'analisi, quando scegli di salvarla.")}</p>
      </div>
      <div className="card space-y-2.5 p-4 text-[12.5px]">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Come preparare il file")}</p>
        <ol className="list-decimal space-y-1.5 pl-4 text-muted">
          <li>{tr("Scarica il tracciato vuoto.")}</li>
          <li>{tr("Copia una riga per dipendente: sesso, livello CCNL, RAL e le altre voci retributive.")}</li>
          <li>{tr("Le voci fisse sono mensili, la RAL e le voci variabili sono annue.")}</li>
        </ol>
        <GhostButton onClick={() => void downloadTemplate()} className="!px-0 flex items-center gap-1.5 !text-brand hover:!bg-transparent">
          <Download className="h-3.5 w-3.5" /> {tr("Scarica il tracciato vuoto")}
        </GhostButton>
      </div>
    </div>
  );
}

export function MappingStep({
  file,
  schema,
  mapping,
  onMapping,
  onBack,
  onConfirm,
}: {
  file: ParsedWorkbook & { fileName: string };
  schema: SchemaCheckResult;
  mapping: ColumnMapping;
  onMapping: (m: ColumnMapping) => void;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const { notify } = useCore();
  const fields = useMemo(() => {
    const all = MAPPING_UI_SECTIONS.flatMap((s) => s.fields);
    // a single "nome e cognome" column exists only in files outside the template
    return mapping[COLUMN_ROLES.employeeName] != null ? [all[0], { role: COLUMN_ROLES.employeeName }, ...all.slice(1)] : all;
  }, [mapping]);
  const missing = MAPPING_REQUIRED_ROLES.filter((r) => mapping[r] == null);
  const [showAll, setShowAll] = useState(missing.length > 0);
  const shown = showAll ? fields : fields.filter((f) => mapping[f.role] == null);
  const headers = useMemo(() => file.headers.map((h, i) => ({ i, label: String(h ?? "").trim() || tr("Colonna {0}", [i + 1]) })), [file.headers]);
  const set = (role: ColumnRole, v: string) => {
    const next = { ...mapping };
    if (v === "") delete next[role];
    else next[role] = Number(v);
    setAiRoles((s) => s.filter((r) => r !== role));
    onMapping(next);
  };

  // AI matching: automatic for files outside the Spark template, on request otherwise
  const [ai, setAi] = useState<{ busy: boolean; notes: string[]; error?: string }>({ busy: false, notes: [] });
  const [aiRoles, setAiRoles] = useState<ColumnRole[]>([]);
  const latest = useRef(mapping);
  useEffect(() => {
    latest.current = mapping;
  }, [mapping]);
  const ctl = useRef<AbortController | null>(null);
  const runAi = async () => {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setAi({ busy: true, notes: [] });
    try {
      const r = await fetch("/api/transparency/column-mapping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ columns: profileColumns(file.headers, file.rows) }),
        signal: c.signal,
      });
      const data = (await r.json().catch(() => ({}))) as { mapping?: ColumnMapping; notes?: string[]; error?: string };
      if (c.signal.aborted) return;
      if (!r.ok || !data.mapping) {
        const error =
          data.error === "ai_config"
            ? tr("Servizio AI non configurato: abbina le colonne a mano.")
            : data.error === "rate"
              ? tr("Troppe richieste: riprova tra qualche minuto.")
              : tr("Abbinamento con AI non riuscito: abbina le colonne a mano.");
        setAi({ busy: false, notes: [], error });
        return;
      }
      const { mapping: next, added } = mergeAiMapping(latest.current, data.mapping);
      setAiRoles((s) => [...s, ...added]);
      setAi({ busy: false, notes: data.notes ?? [] });
      onMapping(next);
      notify(added.length ? tr("{0} colonne abbinate con AI: controllale prima di procedere", [added.length]) : tr("Nessun altro abbinamento trovato"));
    } catch {
      if (!c.signal.aborted) setAi({ busy: false, notes: [], error: tr("Abbinamento con AI non riuscito: abbina le colonne a mano.") });
    }
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one AI matching when a file outside the template opens
    if (!schema.tea) void runAi();
    return () => ctl.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const usedCols = new Set(Object.values(mapping).filter((i): i is number => i != null));
  const freeCols = headers.filter((h) => String(file.headers[h.i] ?? "").trim() && !usedCols.has(h.i)).length;

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
        <FileSpreadsheet className="h-5 w-5 text-brand" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold">{file.fileName}</p>
          <p className="text-[12px] text-muted">
            {tr("{0} righe · {1} colonne riconosciute su {2}", [file.rows.length, usedCols.size, headers.filter((h) => String(file.headers[h.i] ?? "").trim()).length])}
          </p>
        </div>
        {(ai.busy || (freeCols > 0 && fields.some((f) => mapping[f.role] == null))) && (
          <GhostButton disabled={ai.busy} onClick={() => void runAi()} className="flex items-center gap-1.5">
            {ai.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} {ai.busy ? tr("Abbinamento in corso…") : tr("Abbina con AI")}
          </GhostButton>
        )}
        <GhostButton onClick={onBack} className="flex items-center gap-1.5">
          <ArrowLeft className="h-3.5 w-3.5" /> {tr("Scegli un altro file")}
        </GhostButton>
        <PrimaryButton disabled={ai.busy} onClick={onConfirm}>{tr("Esegui analisi")}</PrimaryButton>
      </div>

      {ai.busy && (
        <div className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-[12.5px] text-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" /> {tr("Il file non segue il tracciato di Spark: l'AI sta abbinando le colonne…")}
        </div>
      )}
      {ai.error && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-700">{ai.error}</div>}
      {ai.notes.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
          <p className="font-semibold">{tr("Da verificare")}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {ai.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      {ai.busy ? null : missing.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
          <span className="font-semibold">{tr("Colonne raccomandate mancanti")}:</span> {missing.map((r) => tr(getRoleLabel(r))).join(", ")}.{" "}
          {tr("L'analisi si può fare lo stesso: le voci mancanti contano zero.")}
        </div>
      ) : (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12.5px] font-semibold text-emerald-900">
          {tr("Tracciato riconosciuto: tutte le colonne raccomandate sono abbinate.")}
        </div>
      )}

      <div className="card overflow-x-auto">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Abbinamento colonne")}</p>
          <button type="button" onClick={() => setShowAll((v) => !v)} className="text-[12px] font-semibold text-brand hover:underline">
            {showAll ? tr("Mostra solo i non abbinati") : tr("Mostra tutti i campi")}
          </button>
        </div>
        {shown.length === 0 ? (
          <p className="px-4 py-6 text-center text-[12.5px] text-muted">{tr("Tutti i campi sono abbinati a una colonna.")}</p>
        ) : (
          <table className="w-full min-w-[520px] border-collapse text-left">
            <tbody>
              {shown.map((f) => (
                <tr key={f.role} className="border-b border-line last:border-0">
                  <td className="w-1/2 px-4 py-1.5 text-[12.5px]">
                    {tr(getRoleLabel(f.role))}
                    {f.badge === "required" && <span className="ml-2 text-[11px] font-semibold text-amber-700">{tr("raccomandato")}</span>}
                    {f.badge === "recommended" && <span className="ml-2 text-[11px] font-semibold text-amber-700">{tr("consigliato")}</span>}
                    {aiRoles.includes(f.role) && mapping[f.role] != null && (
                      <Tooltip label={tr("Abbinato dall'AI: controlla che sia corretto")}>
                        <span className="ml-2 inline-flex items-center gap-0.5 rounded bg-brand-soft px-1 py-px align-middle text-[10.5px] font-bold text-brand">
                          <Sparkles className="h-2.5 w-2.5" /> AI
                        </span>
                      </Tooltip>
                    )}
                  </td>
                  <td className="px-4 py-1.5">
                    <select
                      value={mapping[f.role] ?? ""}
                      onChange={(e) => set(f.role, e.target.value)}
                      className="w-full rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-brand"
                    >
                      <option value="">{tr("— Non abbinato —")}</option>
                      {headers.map((h) => (
                        <option key={h.i} value={h.i}>
                          {h.label}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export function History({
  items,
  canManage,
  onOpen,
  onRemove,
}: {
  items: { id: string; name: string; fileName: string; createdAt: string; count: number; test?: boolean }[];
  canManage: boolean;
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const [deleting, setDeleting] = useState<string | null>(null);
  if (!items.length) return <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Nessun dato caricato.")}</div>;
  const target = items.find((i) => i.id === deleting);
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-left">
        <thead>
          <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
            <th className="px-3 py-2.5 pl-4">{tr("Analisi")}</th>
            <th className="px-3 py-2.5">{tr("File")}</th>
            <th className="px-3 py-2.5">{tr("Data")}</th>
            <th className="px-3 py-2.5 text-right">{tr("Dipendenti")}</th>
            <th className="w-[80px] px-3 py-2.5 pr-4" />
          </tr>
        </thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.id} className="border-b border-line last:border-0 hover:bg-[#f8fafd]">
              <td className="px-3 py-[9px] pl-4">
                <button type="button" onClick={() => onOpen(d.id)} className="text-left text-[13px] font-semibold hover:text-brand">
                  {d.name}
                </button>
                {d.test && (
                  <Tooltip label={tr("Caricato dallo staff Spark: escluso dai dati aggregati")}>
                    <span className="ml-2 align-middle">
                      <Badge tone="amber">{tr("Test")}</Badge>
                    </span>
                  </Tooltip>
                )}
              </td>
              <td className="px-3 py-[9px] text-[12.5px] text-muted">{d.fileName}</td>
              <td className="px-3 py-[9px] text-[12.5px] text-muted">{new Date(d.createdAt).toLocaleDateString(localeTag())}</td>
              <td className="px-3 py-[9px] text-right text-[12.5px] font-semibold tabular-nums">{d.count}</td>
              <td className="px-3 py-[5px] pr-4">
                <div className="flex items-center justify-end gap-0.5">
                  <Tooltip label={tr("Apri")}>
                    <button type="button" aria-label={tr("Apri {0}", [d.name])} onClick={() => onOpen(d.id)} className="grid h-7 w-7 place-items-center rounded-md text-[#6c7486] hover:bg-brand-soft hover:text-brand">
                      <FolderOpen className="h-4 w-4" strokeWidth={2.2} />
                    </button>
                  </Tooltip>
                  {canManage && (
                    <Tooltip label={tr("Elimina")}>
                      <button type="button" aria-label={tr("Elimina {0}", [d.name])} onClick={() => setDeleting(d.id)} className="grid h-7 w-7 place-items-center rounded-md text-[#6c7486] hover:bg-red-50 hover:text-red-600">
                        <Trash2 className="h-4 w-4" strokeWidth={2.2} />
                      </button>
                    </Tooltip>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {target && (
        <Modal
          title="Eliminare l'analisi?"
          onClose={() => setDeleting(null)}
          width="max-w-md"
          footer={
            <>
              <GhostButton onClick={() => setDeleting(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                className="!bg-none !bg-red-600 !shadow-none"
                onClick={() => {
                  onRemove(target.id);
                  setDeleting(null);
                }}
              >
                {tr("Elimina")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px] leading-relaxed text-muted">
            <span className="font-semibold text-ink">{target.name}</span> {tr("e i dati dei suoi dipendenti vengono eliminati dallo storico.")}
          </p>
        </Modal>
      )}
    </div>
  );
}
