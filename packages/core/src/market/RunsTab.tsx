"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { ChevronRight, Loader2, Plus } from "lucide-react";
import { Badge, Field, GhostButton, Modal, PrimaryButton, Switch, inputCls } from "../ui/ui";
import { tr } from "../i18n/i18n";
import { useCore } from "../shell/SparkProvider";
import { RUN_STATUS, SOURCE_LABELS, callMarket, fmtDate, fmtEur, fmtInt, marketError, num } from "./api";

interface Run {
  id: string;
  job: string;
  source: string | null;
  status: string;
  started_at: string;
  finished_at: string | null;
  rows_read: number;
  rows_inserted: number;
  rows_skipped: number;
  rows_error: number;
  errors: string[];
  cost_eur: string;
  meta: Record<string, unknown>;
}
interface Removal {
  id: string;
  kind: string;
  value: string;
  reason: string | null;
  requested_by: string | null;
  active: boolean;
  created_at: string;
}
interface RunsData {
  runs: Run[];
  costs: { day: string; provider: string; cost_eur: number; calls: number; has_estimates: boolean }[];
  settings: Record<string, unknown>;
  queue: { normalize: number; batches: number };
  spentToday: number;
  removals: Removal[];
  log: { at: string; actor: string; action: string; entity: string; entity_id: string | null }[];
}

const PROVIDERS = ["anthropic", "serp", "theirstack", "apify", "enrichment"];
const JOB_LABELS: Record<string, string> = {
  "collect-plan": "Piano di raccolta",
  collect: "Raccolta annunci",
  "ingest-apify": "Dati Apify",
  normalize: "Lettura annunci",
  enrich: "Dati aziende",
  internal: "Dati clienti",
  benchmarks: "Calcolo benchmark",
};
const REMOVAL_KINDS: Record<string, string> = { company: "Azienda", domain: "Sito", source: "Fonte", url: "Annuncio (link)" };

/** Latest runs with rows and costs, daily budget and its split, costs per day, removal requests, audit log. */
export function RunsTab() {
  const { notify } = useCore();
  const [data, setData] = useState<RunsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [removal, setRemoval] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await callMarket<RunsData>("runs"));
    } catch (e) {
      setError(marketError(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load from the server
    void load();
  }, [load]);

  const saveSetting = async (key: string, value: unknown) => {
    try {
      await callMarket("settings.save", { key, value });
      notify(tr("Impostazione salvata."));
      await load();
    } catch (e) {
      notify(marketError(e));
    }
  };
  const toggleRemoval = async (r: Removal) => {
    try {
      await callMarket("removals.save", { id: r.id, kind: r.kind, value: r.value, active: !r.active });
      await load();
    } catch (e) {
      notify(marketError(e));
    }
  };

  if (error) return <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">{error}</div>;
  if (!data)
    return (
      <div className="grid h-40 place-items-center text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );

  const budget = num(data.settings.daily_budget_eur);
  const shares = (data.settings.budget_shares ?? {}) as Record<string, number>;
  const prices = (data.settings.prices ?? {}) as Record<string, number>;
  const days = [...new Set(data.costs.map((c) => c.day))].slice(0, 14);
  const cost = (day: string, p: string) => data.costs.find((c) => c.day === day && c.provider === p);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[1.2fr_1fr] gap-4">
        <section className="card p-4">
          <p className="text-[13px] font-semibold">{tr("Budget giornaliero")}</p>
          <div className="mt-2 grid grid-cols-3 gap-3">
            <Field label="Euro al giorno">
              <NumberInput value={budget} onSave={(v) => void saveSetting("daily_budget_eur", v)} />
            </Field>
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Speso oggi")}</p>
              <p className="py-2 text-[15px] font-semibold tabular-nums">
                {fmtEur(data.spentToday, 2)} <span className="text-[12px] font-normal text-muted">/ {fmtEur(budget, 0)}</span>
              </p>
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("In coda")}</p>
              <p className="py-2 text-[13px] tabular-nums">
                {tr("{0} annunci · {1} batch", [fmtInt(data.queue.normalize), data.queue.batches])}
              </p>
            </div>
          </div>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Quota del budget per fonte (%)")}</p>
          <div className="mt-1 grid grid-cols-4 gap-2">
            {["anthropic", "serp", "theirstack", "apify"].map((p) => (
              <label key={p} className="text-[12px]">
                <span className="text-muted">{SOURCE_LABELS[p]}</span>
                <NumberInput value={Math.round(num(shares[p]) * 100)} onSave={(v) => void saveSetting("budget_shares", { ...shares, [p]: v / 100 })} />
              </label>
            ))}
          </div>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Prezzi del tuo piano")}</p>
          <div className="mt-1 grid grid-cols-3 gap-2">
            {[
              ["serpUsdPerSearch", "SerpApi, $ per ricerca"],
              ["theirstackUsdPerCredit", "TheirStack, $ per credito"],
              ["usdToEur", "Cambio $ → €"],
            ].map(([k, l]) => (
              <label key={k} className="text-[12px]">
                <span className="text-muted">{tr(l)}</span>
                <NumberInput value={num(prices[k])} step={0.001} onSave={(v) => void saveSetting("prices", { ...prices, [k]: v })} />
              </label>
            ))}
          </div>
        </section>

        <section className="card overflow-x-auto p-4">
          <p className="text-[13px] font-semibold">{tr("Costi per giorno")}</p>
          <table className="mt-2 w-full text-[12px]">
            <thead>
              <tr className="text-left text-[10.5px] font-bold uppercase tracking-wide text-muted">
                <th className="py-1">{tr("Giorno")}</th>
                {PROVIDERS.map((p) => (
                  <th key={p} className="py-1 text-right">
                    {SOURCE_LABELS[p]}
                  </th>
                ))}
                <th className="py-1 text-right">{tr("Totale")}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d} className="border-t border-line">
                  <td className="py-1">{fmtDate(d)}</td>
                  {PROVIDERS.map((p) => {
                    const c = cost(d, p);
                    return (
                      <td key={p} className={`py-1 text-right tabular-nums ${c?.has_estimates ? "text-muted italic" : ""}`}>
                        {c ? fmtEur(c.cost_eur, 2) : ""}
                      </td>
                    );
                  })}
                  <td className="py-1 text-right font-semibold tabular-nums">{fmtEur(PROVIDERS.reduce((s, p) => s + num(cost(d, p)?.cost_eur), 0), 2)}</td>
                </tr>
              ))}
              {!days.length && (
                <tr>
                  <td colSpan={7} className="py-3 text-center text-muted">
                    {tr("Nessun costo registrato.")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>

      <section className="card overflow-x-auto">
        <p className="px-4 pt-3 text-[13px] font-semibold">{tr("Esecuzioni")}</p>
        <table className="mt-2 w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[10.5px] font-bold uppercase tracking-wide text-muted">
              <th className="w-6" />
              <th className="px-2 py-1.5">{tr("Inizio")}</th>
              <th className="px-2 py-1.5">{tr("Job")}</th>
              <th className="px-2 py-1.5">{tr("Fonte")}</th>
              <th className="px-2 py-1.5">{tr("Esito")}</th>
              <th className="px-2 py-1.5 text-right">{tr("Lette")}</th>
              <th className="px-2 py-1.5 text-right">{tr("Inserite")}</th>
              <th className="px-2 py-1.5 text-right">{tr("Scartate")}</th>
              <th className="px-2 py-1.5 text-right">{tr("Durata")}</th>
              <th className="px-2 py-1.5 text-right">{tr("Costo")}</th>
            </tr>
          </thead>
          <tbody>
            {data.runs.map((r) => {
              const s = RUN_STATUS[r.status] ?? { label: r.status, tone: "grey" as const };
              const secs = r.finished_at ? Math.round((new Date(r.finished_at).getTime() - new Date(r.started_at).getTime()) / 1000) : null;
              const hasMore = r.errors.length > 0;
              return (
                <Fragment key={r.id}>
                  <tr onClick={() => hasMore && setOpen(open === r.id ? null : r.id)} className={`border-b border-line ${hasMore ? "cursor-pointer hover:bg-canvas/60" : ""}`}>
                    <td className="pl-2">{hasMore && <ChevronRight className={`h-3.5 w-3.5 text-muted transition-transform ${open === r.id ? "rotate-90" : ""}`} />}</td>
                    <td className="whitespace-nowrap px-2 py-1.5">{fmtDate(r.started_at, true)}</td>
                    <td className="px-2 py-1.5">{tr(JOB_LABELS[r.job] ?? r.job)}</td>
                    <td className="px-2 py-1.5">{r.source ? (SOURCE_LABELS[r.source] ?? r.source) : "—"}</td>
                    <td className="px-2 py-1.5">
                      <Badge tone={s.tone}>{tr(s.label)}</Badge>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(r.rows_read)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(r.rows_inserted)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(r.rows_skipped)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{secs == null ? "—" : `${secs}s`}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{num(r.cost_eur) ? fmtEur(r.cost_eur, 2) : ""}</td>
                  </tr>
                  {open === r.id && (
                    <tr className="border-b border-line bg-canvas/40">
                      <td />
                      <td colSpan={9} className="px-2 py-2 text-[12px] text-muted">
                        {r.errors.map((e, i) => (
                          <p key={i}>{e}</p>
                        ))}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!data.runs.length && (
              <tr>
                <td colSpan={10} className="px-4 py-4 text-center text-muted">
                  {tr("Nessuna esecuzione.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <div className="grid grid-cols-2 gap-4">
        <section className="card p-4">
          <div className="flex items-center">
            <p className="flex-1 text-[13px] font-semibold">{tr("Richieste di rimozione")}</p>
            <GhostButton onClick={() => setRemoval(true)} className="inline-flex items-center gap-1">
              <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi")}
            </GhostButton>
          </div>
          <ul className="mt-1 divide-y divide-line text-[12.5px]">
            {data.removals.map((r) => (
              <li key={r.id} className="flex items-center gap-2 py-1.5">
                <span className="w-24 text-muted">{tr(REMOVAL_KINDS[r.kind] ?? r.kind)}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{r.value}</span>
                <span className="truncate text-[11.5px] text-muted">{r.reason}</span>
                <Switch checked={r.active} label="Annunci esclusi" onChange={() => void toggleRemoval(r)} />
              </li>
            ))}
            {!data.removals.length && <li className="py-2 text-muted">{tr("Nessuna richiesta.")}</li>}
          </ul>
        </section>
        <section className="card p-4">
          <p className="text-[13px] font-semibold">{tr("Registro delle modifiche")}</p>
          <ul className="mt-1 max-h-72 divide-y divide-line overflow-y-auto text-[12px]">
            {data.log.map((l, i) => (
              <li key={i} className="flex gap-2 py-1">
                <span className="w-28 shrink-0 text-muted">{fmtDate(l.at, true)}</span>
                <span className="w-40 shrink-0 truncate">{l.actor}</span>
                <span className="truncate">
                  {l.action} · {l.entity}
                  {l.entity_id && ` ${l.entity_id}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {removal && <RemovalModal onClose={() => setRemoval(false)} onDone={() => void load()} />}
    </div>
  );
}

function NumberInput({ value, onSave, step = 1 }: { value: number; onSave: (v: number) => void; step?: number }) {
  const [v, setV] = useState(String(value));
  return (
    <input
      className={inputCls}
      type="number"
      step={step}
      min={0}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => Number(v) !== value && v !== "" && onSave(Number(v))}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

function RemovalModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { notify } = useCore();
  const [kind, setKind] = useState("company");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await callMarket<{ applied?: number }>("removals.save", { kind, value, reason });
      notify(tr("Annunci esclusi: {0}.", [r.applied ?? 0]));
      onDone();
      onClose();
    } catch (e) {
      notify(marketError(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Escludi annunci"
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={() => void save()} disabled={busy || !value.trim()}>
            {tr("Escludi")}
          </PrimaryButton>
        </>
      }
    >
      <div className="grid grid-cols-[150px_1fr] gap-3">
        <Field label="Tipo">
          <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(REMOVAL_KINDS).map(([k, l]) => (
              <option key={k} value={k}>
                {tr(l)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Valore">
          <input className={inputCls} value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === "source" ? "theirstack" : kind === "domain" ? "azienda.it" : ""} />
        </Field>
      </div>
      <div className="mt-3">
        <Field label="Motivo">
          <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
