"use client";

import { useState } from "react";
import { Download, Loader2, Paperclip, Plus, X } from "lucide-react";
import { tr } from "../i18n/i18n";
import { Tooltip, inputCls } from "../ui/ui";
import { useCore, useOrg } from "../shell/SparkProvider";
import { fullName } from "../people/data";
import { ATTACHMENT_MAX, NUMERIC, isFile, valueText, type FieldValue, type TableRow, type WfColumn, type WfField, type WfFile } from "./model";

/** What a form keeps while it is being filled: text as typed, booleans, a file, table rows. */
export type FormValue = string | boolean | WfFile | TableRow[] | undefined;

const parseNum = (s: string) => {
  const t = s.trim().replace(/\s|€|%/g, "");
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isNaN(n) ? s : n;
};
const numericCol = (t: WfColumn["type"]) => t === "numero" || t === "importo" || t === "percentuale";

export function toFormValue(f: WfField, v: FieldValue | undefined): FormValue {
  if (v === undefined) return undefined;
  if (Array.isArray(v) || isFile(v) || typeof v === "boolean") return v;
  if (f.type === "data" && typeof v === "string") return v.slice(0, 10);
  return String(v);
}

/** A form value as stored in the run (numbers parsed, empty = undefined). */
export function fromFormValue(f: WfField, v: FormValue): FieldValue | undefined {
  if (v === undefined || v === "") return undefined;
  if (typeof v === "boolean" || isFile(v)) return v;
  if (Array.isArray(v))
    return v.map((row) => Object.fromEntries(Object.entries(row).map(([k, x]) => [k, typeof x === "string" && numericCol(f.columns?.find((c) => c.id === k)?.type ?? "testo") && x.trim() ? parseNum(x) : x])) as TableRow);
  return NUMERIC.includes(f.type) ? parseNum(v) : v;
}

export const formEmpty = (f: WfField, v: FormValue) => (f.type === "allegato" ? !isFile(v) : Array.isArray(v) ? !v.length : v === undefined || String(v).trim() === "");

/** Opens an attachment of a run (bytes served by /api/workflow). */
async function openFile(runId: string, file: WfFile) {
  const r = await fetch(`/api/workflow?file=${encodeURIComponent(`${runId}:${file.fileId}`)}`).catch(() => null);
  const res = (await r?.json().catch(() => null)) as { data?: string; name?: string } | null;
  if (!res?.data) return;
  const a = document.createElement("a");
  a.href = res.data;
  a.download = res.name ?? file.name;
  a.click();
}

export function FileLink({ runId, file }: { runId?: string; file: WfFile }) {
  const [busy, setBusy] = useState(false);
  if (!runId || file.data) return <span className="text-[12.5px] font-medium">{file.name}</span>;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await openFile(runId, file);
        setBusy(false);
      }}
      className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand hover:underline"
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />} {file.name}
    </button>
  );
}

/** A table value, read-only (run page, letters). */
export function TableView({ f, rows, nameOf }: { f: WfField; rows: TableRow[]; nameOf: (id?: string) => string }) {
  const cols = f.columns ?? [];
  const person = rows.some((r) => r._person);
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-[12px]">
        <thead className="bg-canvas text-left text-[10.5px] uppercase tracking-wide text-muted">
          <tr>
            {person && <th className="px-2 py-1.5">{tr("Persona")}</th>}
            {cols.map((c) => (
              <th key={c.id} className="px-2 py-1.5">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {person && <td className="px-2 py-1.5 font-semibold">{nameOf(String(r._person ?? ""))}</td>}
              {cols.map((c) => (
                <td key={c.id} className="px-2 py-1.5">
                  {r[c.id] === undefined || r[c.id] === "" ? "—" : valueText({ id: c.id, label: c.label, type: c.type }, r[c.id])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One field of a form, any type. `computed`: shown value of a "calcolato" field. */
export function FieldInput({ f, value, error, onChange, computed, runId }: { f: WfField; value: FormValue; error: boolean; onChange: (v: FormValue) => void; computed?: FieldValue; runId?: string }) {
  const { users } = useCore();
  const { teams, companies } = useOrg();
  const cls = `${inputCls} ${error ? "border-red-400" : ""}`;
  const v = typeof value === "string" ? value : "";
  const wide = f.type === "testo_lungo" || f.type === "tabella";
  const label = (
    <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">
      {f.label}
      {f.required && f.type !== "si_no" && f.type !== "calcolato" && <span className="text-red-500"> *</span>}
    </span>
  );
  const nameOf = (id?: string) => {
    const u = users.find((x) => x.id === id);
    return u ? fullName(u) : "—";
  };
  let input: React.ReactNode;
  if (f.type === "testo_lungo") input = <textarea value={v} onChange={(e) => onChange(e.target.value)} rows={3} className={cls} />;
  else if (f.type === "si_no")
    input = (
      <div className="flex rounded-lg bg-canvas p-0.5 text-[12.5px] font-semibold">
        {[
          [true, "Sì"],
          [false, "No"],
        ].map(([b, l]) => (
          <button key={String(b)} type="button" onClick={() => onChange(b as boolean)} className={`flex-1 rounded-md px-2 py-1.5 ${value === b ? "bg-white text-ink shadow-sm" : "text-muted"}`}>
            {tr(l as string)}
          </button>
        ))}
      </div>
    );
  else if (f.type === "scelta") {
    const options = f.optionsFrom === "team" ? [...new Set(teams.map((t) => t.name))] : f.optionsFrom === "societa" ? companies : (f.options ?? []);
    input = (
      <select value={v} onChange={(e) => onChange(e.target.value)} className={cls}>
        <option value="">—</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  } else if (f.type === "persona")
    input = (
      <select value={v} onChange={(e) => onChange(e.target.value)} className={cls}>
        <option value="">—</option>
        {users
          .filter((u) => u.status !== "disattivato")
          .sort((a, b) => fullName(a).localeCompare(fullName(b)))
          .map((u) => (
            <option key={u.id} value={u.id}>
              {fullName(u)}
            </option>
          ))}
      </select>
    );
  else if (f.type === "calcolato") input = <div className="rounded-lg bg-canvas px-3 py-2 text-[13px] font-semibold tabular-nums">{valueText(f, computed)}</div>;
  else if (f.type === "allegato") input = <AttachmentInput value={isFile(value) ? value : undefined} error={error} onChange={onChange} runId={runId} />;
  else if (f.type === "tabella") input = <TableInput f={f} rows={Array.isArray(value) ? value : []} onChange={onChange} nameOf={nameOf} />;
  else
    input = (
      <div className="relative">
        <input type={f.type === "data" ? "date" : "text"} inputMode={NUMERIC.includes(f.type) ? "decimal" : undefined} value={v} onChange={(e) => onChange(e.target.value)} className={cls} />
        {(f.type === "importo" || f.type === "percentuale") && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-muted">{f.type === "importo" ? "€" : "%"}</span>}
      </div>
    );
  return (
    <div className={`block ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      {input}
    </div>
  );
}

function AttachmentInput({ value, error, onChange, runId }: { value?: WfFile; error: boolean; onChange: (v: FormValue) => void; runId?: string }) {
  const [problem, setProblem] = useState<string | null>(null);
  const pick = (file?: File) => {
    if (!file) return;
    if (file.size > ATTACHMENT_MAX) return setProblem(tr("File troppo grande (massimo {0} MB)", [ATTACHMENT_MAX / 1024 / 1024]));
    setProblem(null);
    const reader = new FileReader();
    reader.onload = () => onChange({ fileId: "nuovo", name: file.name, size: file.size, data: String(reader.result) });
    reader.readAsDataURL(file);
  };
  return (
    <div>
      {value ? (
        <div className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5">
          <Paperclip className="h-3.5 w-3.5 text-muted" />
          <FileLink runId={runId} file={value} />
          <Tooltip label="Togli il file">
            <button type="button" onClick={() => onChange(undefined)} aria-label={tr("Togli il file")} className="ml-auto text-muted hover:text-red-600">
              <X className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
      ) : (
        <label className={`flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed px-3 py-2 text-[12.5px] text-muted hover:border-brand hover:text-brand ${error ? "border-red-400" : "border-[#c9d0db]"}`}>
          <Paperclip className="h-3.5 w-3.5" /> {tr("Allega un file")}
          <input type="file" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
      )}
      {problem && <p className="mt-1 text-[11.5px] text-red-600">{problem}</p>}
    </div>
  );
}

function TableInput({ f, rows, onChange, nameOf }: { f: WfField; rows: TableRow[]; onChange: (v: FormValue) => void; nameOf: (id?: string) => string }) {
  const cols = f.columns ?? [];
  const person = f.rowsFrom === "riporti" || rows.some((r) => r._person);
  const set = (i: number, k: string, x: string) => onChange(rows.map((r, n) => (n === i ? { ...r, [k]: x } : r)));
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-[12px]">
        <thead className="bg-canvas text-left text-[10.5px] uppercase tracking-wide text-muted">
          <tr>
            {person && <th className="px-2 py-1.5">{tr("Persona")}</th>}
            {cols.map((c) => (
              <th key={c.id} className="px-2 py-1.5">
                {c.label}
              </th>
            ))}
            {!person && <th className="w-8" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {person && <td className="whitespace-nowrap px-2 py-1 font-semibold">{nameOf(String(r._person ?? ""))}</td>}
              {cols.map((c) => (
                <td key={c.id} className="px-1 py-1">
                  {c.type === "scelta" ? (
                    <select value={String(r[c.id] ?? "")} onChange={(e) => set(i, c.id, e.target.value)} className={`${inputCls} py-1`}>
                      <option value="">—</option>
                      {(c.options ?? []).map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={c.type === "data" ? "date" : "text"}
                      inputMode={numericCol(c.type) ? "decimal" : undefined}
                      value={String(r[c.id] ?? "")}
                      onChange={(e) => set(i, c.id, e.target.value)}
                      className={`${inputCls} min-w-[90px] py-1`}
                    />
                  )}
                </td>
              ))}
              {!person && (
                <td className="px-1">
                  <Tooltip label="Togli la riga">
                    <button type="button" onClick={() => onChange(rows.filter((_, n) => n !== i))} aria-label={tr("Togli la riga")} className="text-muted hover:text-red-600">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                </td>
              )}
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={cols.length + 1} className="px-2 py-3 text-center text-muted">
                {tr(person ? "Nessun riporto diretto" : "Nessuna riga")}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {!person && (
        <button type="button" onClick={() => onChange([...rows, {}])} className="flex items-center gap-1 px-2 py-1.5 text-[12px] font-semibold text-brand hover:underline">
          <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi riga")}
        </button>
      )}
    </div>
  );
}
