"use client";

import { useEffect, useState } from "react";
import { Coins, Loader2, Search } from "lucide-react";
import { inputCls, localeTag, tr, useAccess, useOrg } from "@spark/core";
import { DEFAULT_SCOPE, QUALIFICATIONS, scopeParts, type BenchmarkCredits, type BenchmarkScope, type BenchmarkSearch as SearchDoc } from "../lib/benchmark";
import { BenchmarkScopeControls } from "./BenchmarkScopeControls";
import { eur } from "./format";

const API = "/api/transparency/benchmark-search";
const labelCls = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted";
const selectCls = "w-full rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-brand";

const ERRORS: Record<string, string> = {
  credits: "Crediti esauriti: contatta Spark per averne altri.",
  no_data: "Dati insufficienti per questo ruolo",
  rate: "Troppe ricerche in poco tempo: riprova tra qualche minuto.",
  forbidden: "Non hai il permesso di cercare benchmark.",
};

type Form = { role: string; level: string; ccnl: string; qualification: string; sector: string };

/**
 * Benchmarks → Cerca un ruolo: market range of any role typed by the user (title, CCNL level,
 * contract, qualification, sector, geography, company size, seniority). On the free plan every search
 * costs one credit (10 per company), shown next to the button.
 */
export function BenchmarkSearch() {
  const org = useOrg();
  const { allowed } = useAccess();
  const canManage = allowed("transparency.manage");
  const [searches, setSearches] = useState<SearchDoc[] | null>(null);
  const [credits, setCredits] = useState<BenchmarkCredits | null>(null);
  const [form, setForm] = useState<Form>({ role: "", level: "", ccnl: "", qualification: "", sector: "" });
  const [scope, setScope] = useState<BenchmarkScope>(DEFAULT_SCOPE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(API, { cache: "no-store" })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as { searches?: SearchDoc[]; credits?: BenchmarkCredits | null };
        if (!alive) return;
        setSearches(body.searches ?? []);
        setCredits(body.credits ?? null);
      })
      .catch(() => alive && setSearches([]));
    return () => {
      alive = false;
    };
  }, []);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const limited = !!credits && !credits.unlimited;
  const out = limited && credits.left <= 0;

  const submit = async () => {
    if (!form.role.trim() || busy || out) return;
    setBusy(true);
    setError(null);
    const r = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, sector: form.sector.trim() || org.sector || "", scope }),
    }).catch(() => null);
    const body = (await r?.json().catch(() => ({}))) as { search?: SearchDoc; credits?: BenchmarkCredits | null; error?: string };
    setBusy(false);
    if (body?.credits !== undefined) setCredits(body.credits);
    if (r?.ok && body.search) {
      setSearches((list) => [body.search!, ...(list ?? [])]);
      setForm((f) => ({ ...f, role: "" }));
    } else setError(ERRORS[body?.error ?? ""] ?? "Dati di mercato non disponibili al momento.");
  };

  return (
    <div className="space-y-3.5">
      {canManage && (
        <form
          className="card space-y-3 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1.4fr_1fr_1.4fr]">
            <label>
              <span className={labelCls}>{tr("Ruolo")}</span>
              <input required className={inputCls} value={form.role} onChange={set("role")} placeholder={tr("es. Liquidatore sinistri")} />
            </label>
            <label>
              <span className={labelCls}>{tr("Livello CCNL")}</span>
              <input className={inputCls} value={form.level} onChange={set("level")} placeholder={tr("es. 5")} />
            </label>
            <label>
              <span className={labelCls}>{tr("CCNL")}</span>
              <input className={inputCls} value={form.ccnl} onChange={set("ccnl")} placeholder={tr("es. ANIA")} />
            </label>
            <label>
              <span className={labelCls}>{tr("Qualifica")}</span>
              <select className={selectCls} value={form.qualification} onChange={set("qualification")}>
                <option value="">{tr("Qualsiasi")}</option>
                {QUALIFICATIONS.map((q) => (
                  <option key={q} value={q}>
                    {tr(q)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={labelCls}>{tr("Settore")}</span>
              <input className={inputCls} value={form.sector} onChange={set("sector")} placeholder={org.sector || tr("es. Assicurativo")} />
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <BenchmarkScopeControls scope={scope} onChange={setScope} hideSector />
            <div className="ml-auto flex items-center gap-3">
              {limited && (
                <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${out ? "text-red-600" : "text-muted"}`}>
                  <Coins className="h-3.5 w-3.5" />
                  {tr("{0} di {1} crediti", [credits.left, credits.total])}
                </span>
              )}
              <button
                type="submit"
                disabled={busy || out || !form.role.trim()}
                className="btn-gradient flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-white disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                {limited ? tr("Cerca · 1 credito") : tr("Cerca")}
              </button>
            </div>
          </div>
          {(error || out) && <p className="text-[12.5px] font-semibold text-red-600">{tr(error ?? ERRORS.credits)}</p>}
        </form>
      )}

      {searches === null ? (
        <div className="card h-24 animate-pulse" />
      ) : searches.length === 0 ? (
        <div className="card px-5 py-8 text-center text-[12.5px] text-muted">{tr("Nessuna ricerca.")}</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
                <th className="px-3 py-2.5 pl-4">{tr("Ruolo")}</th>
                <th className="px-3 py-2.5 text-right">{tr("Minimo")}</th>
                <th className="px-3 py-2.5 text-right">Q1</th>
                <th className="px-3 py-2.5 text-right">{tr("Mediana")}</th>
                <th className="px-3 py-2.5 text-right">Q3</th>
                <th className="px-3 py-2.5 text-right">{tr("Massimo")}</th>
                <th className="w-[160px] px-3 py-2.5" />
                <th className="px-3 py-2.5 pr-4 text-right">{tr("Data")}</th>
              </tr>
            </thead>
            <tbody>
              {searches.map((s) => (
                <tr key={s.id} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 pl-4">
                    <div className="text-[13px] font-semibold">{s.role}</div>
                    <div className="text-[11.5px] text-muted">
                      {[s.level && `${tr("Livello")} ${s.level}`, s.ccnl, s.qualification && tr(s.qualification), ...scopeParts(s.scope, s.sector).map((p) => tr(p))].filter(Boolean).join(" · ")}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right text-[12.5px] tabular-nums text-muted">{eur(s.stats.min)}</td>
                  <td className="px-3 py-2 text-right text-[12.5px] tabular-nums">{eur(s.stats.q1)}</td>
                  <td className="px-3 py-2 text-right text-[12.5px] font-semibold tabular-nums">{eur(s.stats.median)}</td>
                  <td className="px-3 py-2 text-right text-[12.5px] tabular-nums">{eur(s.stats.q3)}</td>
                  <td className="px-3 py-2 text-right text-[12.5px] tabular-nums text-muted">{eur(s.stats.max)}</td>
                  <td className="px-3 py-2">
                    <RangeBar stats={s.stats} />
                  </td>
                  <td className="px-3 py-2 pr-4 text-right text-[12px] text-muted">{new Date(s.createdAt).toLocaleDateString(localeTag())}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Min–max line with the interquartile band and the median. */
function RangeBar({ stats }: { stats: SearchDoc["stats"] }) {
  const span = stats.max - stats.min || 1;
  const at = (v: number) => `${((v - stats.min) / span) * 100}%`;
  return (
    <div className="relative h-3" aria-hidden>
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[#cfd5df]" />
      <div className="absolute top-0 h-3 rounded-[3px] bg-brand/25" style={{ left: at(stats.q1), width: `calc(${at(stats.q3)} - ${at(stats.q1)})` }} />
      <div className="absolute top-0 h-3 w-0.5 -translate-x-1/2 bg-brand" style={{ left: at(stats.median) }} />
    </div>
  );
}
