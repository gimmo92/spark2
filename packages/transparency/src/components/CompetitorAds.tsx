"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, Search } from "lucide-react";
import { REGIONS, Tooltip, inputCls, localeTag, tr, useAccess, useOrg } from "@spark/core";
import { SalaryMath } from "../lib/analysis/SalaryMath";
import type { CompetitorAd, CompetitorQuery, CompetitorResult } from "../lib/competitors";
import { eur } from "./format";

const API = "/api/transparency/competitors";

async function call(body: object): Promise<{ result?: CompetitorResult | null; error?: string }> {
  const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as { result?: CompetitorResult | null; error?: string } | null;
  return r?.ok ? (j ?? {}) : { error: j?.error ?? "network" };
}

const ERRORS: Record<string, string> = {
  ai_config: "Servizio non configurato.",
  rate: "Troppe ricerche ravvicinate: riprova tra poco.",
  forbidden: "Non hai i permessi per cercare.",
};

/**
 * Benchmarks → Concorrenti: job ads of the companies of a sector (and of competitors named by the
 * company) found online: who is hiring, for which jobs and where, with the pay when the ad states it.
 */
export function CompetitorAds() {
  const org = useOrg();
  const { allowed } = useAccess();
  const canRun = allowed("transparency.manage");
  const [sector, setSector] = useState(org.sector ?? "");
  const [companies, setCompanies] = useState("");
  const [role, setRole] = useState("");
  const [region, setRegion] = useState("");
  const [result, setResult] = useState<CompetitorResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [company, setCompany] = useState("");
  const [area, setArea] = useState("");

  const fill = (q: CompetitorQuery) => {
    setSector(q.sector);
    setCompanies(q.companies.join(", "));
    setRole(q.role ?? "");
    setRegion(q.region ?? "");
  };
  useEffect(() => {
    let live = true;
    void call({}).then((r) => {
      if (!live) return;
      setLoading(false);
      if (r.result) {
        setResult(r.result);
        fill(r.result.query);
      }
    });
    return () => {
      live = false;
    };
  }, []);

  const query: CompetitorQuery = {
    sector: sector.trim(),
    companies: companies
      .split(/[,;\n]/)
      .map((c) => c.trim())
      .filter(Boolean),
    ...(role.trim() && { role: role.trim() }),
    ...(region && { region }),
  };
  const run = async (q: CompetitorQuery = query) => {
    if (!q.sector) return;
    setRunning(true);
    setError("");
    const r = await call({ query: q, run: true });
    setRunning(false);
    if (r.error) setError(tr(ERRORS[r.error] ?? "Ricerca non riuscita, riprova."));
    else if (r.result) {
      setResult(r.result);
      setCompany("");
      setArea("");
    }
  };

  const ads = useMemo(() => result?.ads ?? [], [result]);
  const shown = ads.filter((a) => (!company || a.company === company) && (!area || (a.area ?? "Altro") === area));
  const byCompany = useMemo(() => {
    const m = new Map<string, CompetitorAd[]>();
    for (const a of ads) m.set(a.company, [...(m.get(a.company) ?? []), a]);
    return [...m]
      .map(([name, list]) => {
        const paid = list.filter((a) => a.min);
        const areas = count(list.map((a) => a.area ?? "Altro"));
        const places = [...new Set(list.map((a) => a.location?.split(",")[0]?.trim()).filter(Boolean))];
        return { name, n: list.length, areas, places, low: paid.length ? Math.min(...paid.map((a) => a.min!)) : null, high: paid.length ? Math.max(...paid.map((a) => a.max!)) : null };
      })
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "it"));
  }, [ads]);
  const areas = useMemo(() => count(ads.map((a) => a.area ?? "Altro")), [ads]);
  const paid = ads.filter((a) => a.min && a.max);
  const medianPay = paid.length ? SalaryMath.median(paid.map((a) => (a.min! + a.max!) / 2)) : null;

  return (
    <div className="space-y-3.5">
      <div className="card flex flex-wrap items-end gap-3 px-4 py-3">
        <label className="min-w-[200px] flex-1">
          <span className={labelCls}>{tr("Settore")}</span>
          <input className={inputCls} value={sector} onChange={(e) => setSector(e.target.value)} placeholder={tr("es. lavorazione carni e salumi")} />
        </label>
        <label className="min-w-[240px] flex-[1.5]">
          <span className={labelCls}>{tr("Aziende concorrenti")}</span>
          <input className={inputCls} value={companies} onChange={(e) => setCompanies(e.target.value)} placeholder={tr("Nomi separati da virgola (facoltativo)")} />
        </label>
        <label className="min-w-[160px] flex-1">
          <span className={labelCls}>{tr("Ruolo")}</span>
          <input className={inputCls} value={role} onChange={(e) => setRole(e.target.value)} placeholder={tr("Tutti i ruoli")} />
        </label>
        <label>
          <span className={labelCls}>{tr("Area geografica")}</span>
          <select className={`${inputCls} !w-auto`} value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="">{tr("Italia")}</option>
            {REGIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        {canRun && (
          <button
            type="button"
            disabled={!query.sector || running}
            onClick={() => void run()}
            className="btn-gradient flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-white disabled:opacity-60"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />} {tr("Cerca annunci")}
          </button>
        )}
      </div>

      {error && <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">{error}</div>}
      {running && <div className="card px-5 py-8 text-center text-[12.5px] text-muted">{tr("Cerco gli annunci delle aziende del settore… può richiedere un paio di minuti.")}</div>}

      {loading ? (
        <div className="card h-32 animate-pulse" />
      ) : !result ? (
        !running && <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Indica il settore (e se vuoi i concorrenti) e cerca gli annunci di lavoro aperti.")}</div>
      ) : (
        !running && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
              <span>
                {tr("Ricerca del {0}", [new Date(result.searchedAt).toLocaleDateString(localeTag())])} · {[result.query.sector, result.query.role, result.query.region].filter(Boolean).join(" · ")}
              </span>
              {canRun && (
                <Tooltip label={tr("Ripeti la ricerca")}>
                  <button
                    type="button"
                    aria-label={tr("Ripeti la ricerca")}
                    onClick={() => {
                      fill(result.query);
                      void run(result.query);
                    }}
                    className="rounded-lg p-1 hover:bg-canvas hover:text-ink"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              <Tile label="Annunci aperti" value={String(ads.length)} />
              <Tile label="Aziende che assumono" value={String(byCompany.length)} />
              <Tile label="Con retribuzione" value={String(paid.length)} />
              <Tile label="Mediana RAL dichiarata" value={medianPay ? eur(medianPay) : "–"} />
            </div>

            {!ads.length ? (
              <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Nessun annuncio trovato per questo settore.")}</div>
            ) : (
              <>
                <div className="card overflow-x-auto">
                  <table className="w-full min-w-[760px] border-collapse text-left text-[12.5px]">
                    <thead>
                      <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
                        <th className="px-3 py-2.5 pl-4">{tr("Azienda")}</th>
                        <th className="px-3 py-2.5 text-right">{tr("Annunci")}</th>
                        <th className="px-3 py-2.5">{tr("Aree")}</th>
                        <th className="px-3 py-2.5">{tr("Sedi")}</th>
                        <th className="px-3 py-2.5 pr-4 text-right">{tr("RAL dichiarata")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {byCompany.map((c) => (
                        <tr
                          key={c.name}
                          onClick={() => setCompany(company === c.name ? "" : c.name)}
                          className={`cursor-pointer border-b border-line last:border-0 hover:bg-[#f8fafd] ${company === c.name ? "bg-brand-soft/50" : ""}`}
                        >
                          <td className="px-3 py-2 pl-4 font-semibold">{c.name}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{c.n}</td>
                          <td className="px-3 py-2 text-muted">{c.areas.slice(0, 3).map(([a, n]) => `${tr(a)} (${n})`).join(", ")}</td>
                          <td className="max-w-[220px] truncate px-3 py-2 text-muted">{c.places.slice(0, 3).join(", ") || "–"}</td>
                          <td className="px-3 py-2 pr-4 text-right tabular-nums">{c.low ? (c.low === c.high ? eur(c.low) : `${eur(c.low)} – ${eur(c.high)}`) : "–"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {areas.map(([a, n]) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setArea(area === a ? "" : a)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] ${area === a ? "bg-brand text-white" : "bg-white text-ink shadow-[0_1px_2px_rgb(16_24_40/0.06)] hover:bg-canvas"}`}
                    >
                      {tr(a)} <span className="font-semibold tabular-nums">{n}</span>
                    </button>
                  ))}
                  {(company || area) && (
                    <button type="button" onClick={() => (setCompany(""), setArea(""))} className="px-2 text-[12px] font-semibold text-brand hover:underline">
                      {tr("Azzera")}
                    </button>
                  )}
                </div>

                <ul className="card divide-y divide-line">
                  {shown.map((a) => (
                    <li key={a.url} className="flex items-start gap-3 px-4 py-2.5 text-[12.5px]">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{a.title}</span>
                        <span className="block text-[11.5px] text-muted">{[a.company, a.location, a.area && tr(a.area), a.seniority, a.contract, a.experience].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className={`block tabular-nums ${a.min ? "font-semibold" : "text-[11.5px] text-muted"}`}>
                          {a.min ? (a.min === a.max ? eur(a.min) : `${eur(a.min)} – ${eur(a.max)}`) : tr("Retribuzione non indicata")}
                        </span>
                        <span className="block text-[11px] text-muted">{[a.source, a.date].filter(Boolean).join(" · ")}</span>
                      </span>
                      <Tooltip label={tr("Apri l'annuncio")}>
                        <a href={a.url} target="_blank" rel="noopener noreferrer" aria-label={tr("Apri l'annuncio")} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-brand">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </Tooltip>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )
      )}
    </div>
  );
}

const labelCls = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted";

const count = (xs: string[]) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
};

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="card px-3.5 py-2.5">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(label)}</p>
      <p className="text-[18px] font-semibold tabular-nums">{value}</p>
    </div>
  );
}
