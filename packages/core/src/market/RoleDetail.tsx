"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, Archive, ExternalLink, GitMerge, Loader2, Pause, Pencil, Play } from "lucide-react";
import { Badge, GhostButton, Modal, PrimaryButton, Tooltip, inputCls } from "../ui/ui";
import { tr } from "../i18n/i18n";
import { useCore } from "../shell/SparkProvider";
import { RoleEditor } from "./RoleEditor";
import { PostingActions } from "./PostingFix";
import {
  ALERT_LABELS,
  CONFIDENCE_LABELS,
  REASON_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
  callMarket,
  fmtDate,
  fmtEur,
  fmtInt,
  levelText,
  marketError,
  num,
  ralRange,
  type Cell,
  type Posting,
  type SearchRoleFull,
} from "./api";

interface Detail {
  role: SearchRoleFull;
  cells: Cell[];
  postings: Posting[];
  alerts: { cell_key: string; kind: string; detail: unknown }[];
  roles: { id: string; name: string }[];
}

const SENIORITY = ["junior", "mid", "senior", "lead", "manager", "executive"];
const AREA_ORDER: Record<string, number> = { italia: 0, macro: 1, regione: 2, provincia: 3 };

/** One market role: counters, pay distribution P10–P90 by level / seniority / area, alerts, the latest 50 ads. */
export function RoleDetail({ id, families, onBack }: { id: string; families: string[]; onBack: () => void }) {
  const { notify } = useCore();
  const [data, setData] = useState<Detail | null>(null);
  const [edit, setEdit] = useState(false);
  const [merge, setMerge] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await callMarket<Detail>("roles.get", { id }));
    } catch (e) {
      notify(marketError(e));
    }
  }, [id, notify]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load from the server
    void load();
  }, [load]);

  const setStatus = async (status: string) => {
    try {
      await callMarket("roles.status", { id, status });
      await load();
    } catch (e) {
      notify(marketError(e));
    }
  };

  if (!data)
    return (
      <div className="grid h-40 place-items-center text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  const r = data.role;
  const cells = data.cells;
  const byLevel = cells.filter((c) => c.area_type === "italia" && c.level && !c.seniority).sort((a, b) => num(a.level!.slice(1)) - num(b.level!.slice(1)));
  const bySeniority = cells.filter((c) => c.area_type === "italia" && c.seniority && !c.level).sort((a, b) => SENIORITY.indexOf(a.seniority!) - SENIORITY.indexOf(b.seniority!));
  const byArea = cells
    .filter((c) => !c.level && !c.seniority)
    .sort((a, b) => AREA_ORDER[a.area_type]! - AREA_ORDER[b.area_type]! || num(b.n_postings + b.n_internal) - num(a.n_postings + a.n_internal));
  const italy = cells.find((c) => c.area_type === "italia" && !c.level && !c.seniority);
  const all = [...byLevel, ...bySeniority, ...byArea].filter((c) => c.p10 != null);
  const lo = Math.min(...all.map((c) => c.p10!), Infinity);
  const hi = Math.max(...all.map((c) => c.p90!), 0);

  const kpis: [string, string][] = [
    ["Raccolti", fmtInt(r.collected)],
    ["Con RAL", fmtInt(r.with_pay)],
    ["Validi", fmtInt(r.valid)],
    ["Dati clienti", fmtInt(r.internal)],
    ["Aziende", fmtInt(r.companies)],
    ["Osservazioni", `${fmtInt(r.observations ?? 0)} / ${r.target_obs}`],
    ["Costo 30 giorni", fmtEur(r.cost_30d, 2)],
    ["Ultimo annuncio", fmtDate(r.last_posting)],
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Tooltip label="Torna ai ruoli">
          <button type="button" aria-label={tr("Torna ai ruoli")} onClick={onBack} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
            <ArrowLeft className="h-4 w-4" />
          </button>
        </Tooltip>
        <h2 className="text-[15px] font-semibold">{r.name}</h2>
        <span className="text-[12px] text-muted">{r.family}</span>
        <Badge tone={r.status === "attivo" ? "green" : r.status === "proposto" ? "blue" : "grey"}>{tr(STATUS_LABELS[r.status] ?? r.status)}</Badge>
        {r.above_threshold ? <Badge tone="green">{tr("Sopra soglia")}</Badge> : <Badge tone="amber">{tr("Sotto soglia")}</Badge>}
        {r.confidence && <span className="text-[12px] text-muted">{tr(CONFIDENCE_LABELS[r.confidence] ?? r.confidence)}</span>}
        <span className="flex-1" />
        {r.status === "proposto" ? (
          <>
            <GhostButton onClick={() => void setStatus("archiviato")}>{tr("Rifiuta")}</GhostButton>
            <PrimaryButton onClick={() => void setStatus("attivo")}>{tr("Approva")}</PrimaryButton>
          </>
        ) : (
          <>
            <IconAction label="Modifica" icon={<Pencil className="h-4 w-4" />} onClick={() => setEdit(true)} />
            {r.status === "attivo" && <IconAction label="Metti in pausa" icon={<Pause className="h-4 w-4" />} onClick={() => void setStatus("in_pausa")} />}
            {(r.status === "in_pausa" || r.status === "archiviato") && <IconAction label="Riattiva" icon={<Play className="h-4 w-4" />} onClick={() => void setStatus("attivo")} />}
            <IconAction label="Unisci a un altro ruolo" icon={<GitMerge className="h-4 w-4" />} onClick={() => setMerge(true)} />
            {r.status !== "archiviato" && <IconAction label="Archivia" icon={<Archive className="h-4 w-4" />} onClick={() => void setStatus("archiviato")} />}
          </>
        )}
      </div>
      {r.proposed_reason && r.status === "proposto" && <p className="text-[12.5px] text-muted">{r.proposed_reason}</p>}

      <div className="grid grid-cols-8 gap-2">
        {kpis.map(([l, v]) => (
          <div key={l} className="card px-3 py-2">
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{tr(l)}</p>
            <p className="mt-0.5 text-[15px] font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      {data.alerts.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
          {data.alerts.map((a) => (
            <p key={a.cell_key + a.kind} className="flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> <span className="font-semibold">{tr(ALERT_LABELS[a.kind] ?? a.kind)}</span>
              <span className="truncate text-amber-800">{cellName(a.cell_key)}</span>
            </p>
          ))}
        </div>
      )}

      <section className="card p-4">
        <div className="flex items-baseline gap-3">
          <p className="text-[13px] font-semibold">{tr("Distribuzione RAL")}</p>
          {italy?.p50 != null && (
            <span className="text-[12px] text-muted">
              {tr("Italia")}: P50 {fmtEur(italy.p50)} · P10–P90 {fmtInt(italy.p10)}–{fmtEur(italy.p90)}
              {italy.ccnl_premium_pct != null && ` · ${tr("{0}% sul minimo CCNL", [Number(italy.ccnl_premium_pct).toLocaleString()])}`}
            </span>
          )}
        </div>
        {!all.length && <p className="mt-2 text-[12.5px] text-muted">{tr("Nessuna osservazione valida.")}</p>}
        {[
          ["Per livello", byLevel, (c: Cell) => c.level!],
          ["Per seniority", bySeniority, (c: Cell) => c.seniority!],
          ["Per area", byArea, (c: Cell) => (c.area_type === "italia" ? tr("Italia") : c.area)],
        ].map(([title, list, label]) =>
          (list as Cell[]).length ? (
            <div key={title as string} className="mt-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(title as string)}</p>
              <div className="mt-1 space-y-0.5">
                {(list as Cell[]).map((c) => (
                  <RangeRow key={c.cell_key} cell={c} label={(label as (c: Cell) => string)(c)} lo={lo} hi={hi} />
                ))}
              </div>
            </div>
          ) : null,
        )}
      </section>

      <section className="card overflow-hidden">
        <p className="px-4 pt-3 text-[13px] font-semibold">{tr("Ultimi annunci")}</p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-line text-left text-[10.5px] font-bold uppercase tracking-wide text-muted">
                <th className="px-4 py-1.5">{tr("Annuncio")}</th>
                <th className="px-2 py-1.5">{tr("Azienda")}</th>
                <th className="px-2 py-1.5 text-right">RAL</th>
                <th className="px-2 py-1.5">{tr("Livello")}</th>
                <th className="px-2 py-1.5 text-right">{tr("Confidenza")}</th>
                <th className="px-2 py-1.5">{tr("Stato")}</th>
                <th className="px-2 py-1.5" />
              </tr>
            </thead>
            <tbody>
              {data.postings.map((p) => (
                <tr key={p.raw_id} className={`border-b border-line last:border-0 ${p.status === "excluded" ? "text-muted" : ""}`}>
                  <td className="max-w-[300px] px-4 py-1.5">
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
                    <span className="text-[11px] text-faint">
                      {SOURCE_LABELS[p.source ?? ""] ?? p.source} · {fmtDate(p.published_at)}
                      {p.province && ` · ${p.province}`}
                    </span>
                  </td>
                  <td className="max-w-[160px] truncate px-2 py-1.5">{p.company ?? "—"}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                    {ralRange(p)}
                    {p.months_assumed && <span className="ml-1 text-[10.5px] text-amber-700">×13</span>}
                  </td>
                  <td className="px-2 py-1.5">
                    {p.level_reason ? (
                      <Tooltip label={p.level_reason}>
                        <span className="cursor-help underline decoration-dotted">{levelText(p)}</span>
                      </Tooltip>
                    ) : (
                      levelText(p)
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{p.confidence == null ? "—" : Number(p.confidence).toFixed(2)}</td>
                  <td className="px-2 py-1.5">
                    {p.status === "ok" ? <Badge tone="green">{tr("Valido")}</Badge> : <span className="text-[11.5px]">{tr(REASON_LABELS[p.excluded_reason ?? ""] ?? p.excluded_reason ?? "")}</span>}
                    {p.manual_override && <span className="ml-1 text-[10.5px] font-semibold text-brand">{tr("Manuale")}</span>}
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <PostingActions posting={p} roles={data.roles} onDone={() => void load()} />
                  </td>
                </tr>
              ))}
              {!data.postings.length && (
                <tr>
                  <td colSpan={7} className="px-4 py-4 text-center text-muted">
                    {tr("Nessun annuncio per questo ruolo.")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {edit && (
        <RoleEditor
          role={r}
          families={families}
          onClose={() => setEdit(false)}
          onSaved={() => {
            setEdit(false);
            void load();
          }}
        />
      )}
      {merge && <MergeModal role={r} roles={data.roles} onClose={() => setMerge(false)} onDone={onBack} />}
    </div>
  );
}

function IconAction({ label, icon, onClick }: { label: string; icon: React.ReactNode; onClick: () => void }) {
  return (
    <Tooltip label={label}>
      <button type="button" aria-label={tr(label)} onClick={onClick} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
        {icon}
      </button>
    </Tooltip>
  );
}

/** "r=java|f=*|l=L5|s=*|a=regione:Lombardia|z=*|t=*" → "L5 · Lombardia". */
export function cellName(key: string) {
  const parts = Object.fromEntries(key.split("|").map((p) => [p.slice(0, 1), p.slice(2)]));
  return [parts.f !== "*" && parts.f, parts.l !== "*" && parts.l, parts.s !== "*" && parts.s, parts.a === "italia" ? tr("Italia") : parts.a?.split(":")[1], parts.z !== "*" && parts.z, parts.t !== "*" && `ATECO ${parts.t}`]
    .filter(Boolean)
    .join(" · ");
}

function RangeRow({ cell: c, label, lo, hi }: { cell: Cell; label: string; lo: number; hi: number }) {
  const n = num(c.n_postings) + num(c.n_internal);
  const pos = (v: number) => `${((v - lo) / Math.max(1, hi - lo)) * 100}%`;
  return (
    <div className={`grid grid-cols-[130px_1fr_210px] items-center gap-3 text-[12px] ${c.published ? "" : "opacity-45"}`}>
      <span className="truncate font-medium">{label}</span>
      <div className="relative h-4">
        {c.p10 != null && (
          <>
            <span className="absolute top-1/2 h-px -translate-y-1/2 bg-brand/40" style={{ left: pos(c.p10), width: `calc(${pos(c.p90!)} - ${pos(c.p10)})` }} />
            <span className="absolute top-1/2 h-2 -translate-y-1/2 rounded-sm bg-brand/35" style={{ left: pos(c.p25!), width: `calc(${pos(c.p75!)} - ${pos(c.p25!)})` }} />
            <span className="absolute top-1/2 h-3 w-0.5 -translate-y-1/2 bg-brand" style={{ left: pos(c.p50!) }} />
          </>
        )}
      </div>
      <span className="tabular-nums text-muted">
        {c.p50 != null ? `${fmtEur(c.p50)} · ` : ""}n {n}
        {c.n_internal > 0 && ` (${tr("{0} clienti", [c.n_internal])})`}
        {!c.published && ` · ${tr("sotto soglia")}`}
      </span>
    </div>
  );
}

function MergeModal({ role, roles, onClose, onDone }: { role: SearchRoleFull; roles: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const { notify } = useCore();
  const [into, setInto] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await callMarket("roles.merge", { id: role.id, into });
      notify(tr("Ruoli uniti."));
      onDone();
    } catch (e) {
      notify(marketError(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Unisci a un altro ruolo"
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={() => void save()} disabled={busy || !into}>
            {tr("Unisci")}
          </PrimaryButton>
        </>
      }
    >
      <p className="mb-3 text-[13px]">{tr("Gli annunci e i titoli di «{0}» passano al ruolo scelto; «{0}» viene archiviato.", [role.name])}</p>
      <select className={inputCls} value={into} onChange={(e) => setInto(e.target.value)}>
        <option value="">{tr("Scegli il ruolo")}</option>
        {roles.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </Modal>
  );
}
