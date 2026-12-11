"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Coins, Gift, Loader2, Search, Trash2 } from "lucide-react";
import { GhostButton, Modal, PrimaryButton, Tooltip, inputCls, localeTag, tr, useAccess, useOrg } from "@spark/core";
import { BenchmarkSource } from "./BenchmarkSource";
import { AdLegend, AdMarks, AdTooltip, JobAds, jobAdsReady, useJobAds } from "./JobAds";
import type { JobAd } from "../lib/jobAds";
import { MIN_ADS, adsRange } from "../lib/adsRange";
import { DEFAULT_SCOPE, QUALIFICATIONS, profileScope, marketBand, scopeParts, type BenchmarkCredits, type BenchmarkScope, type BenchmarkSearch, type BenchmarkStats, type MarketBand } from "../lib/benchmark";
import { BenchmarkScopeControls } from "./BenchmarkScopeControls";
import { eur, gap, num } from "./format";
import { EXAMPLES_EVENT } from "./ExampleBenchmarks";

const API = "/api/transparency/benchmark-search";
const NO_STATS: BenchmarkStats = { min: 0, q1: 0, median: 0, q3: 0, max: 0 };
const labelCls = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted";
const selectCls = "w-full rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-brand";
const gradientCls = "btn-gradient flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-white disabled:opacity-50";

const ERRORS: Record<string, string> = {
  credits: "Crediti esauriti: guadagnane altri inserendo i dati di un tuo ruolo.",
  no_data: "Dati insufficienti per questo ruolo",
  rate: "Troppe ricerche in poco tempo: riprova tra qualche minuto.",
  forbidden: "Non hai il permesso di cercare benchmark.",
  pay: "Inserisci una RAL annua valida.",
};
const BAND_LABEL: Record<MarketBand, string> = { sotto: "Sotto il Q1", q1: "Tra Q1 e mediana", q3: "Tra mediana e Q3", sopra: "Sopra il Q3" };

type Result = { search?: BenchmarkSearch; error?: string };

/**
 * Roles searched by hand (any title, not only the uploaded ones) and the company's credits: on the
 * free plan every search costs one credit (5 per new company); giving the company's own pay for a role
 * ("Guadagna crediti") earns one credit and that role's benchmark. null credits = unlimited.
 */
/** Last answer of the GET, kept for the browser session so the bar shows at once on the next visits. */
let cached: { searches: BenchmarkSearch[]; credits: BenchmarkCredits | null } | null = null;

export function useBenchmarkSearches(enabled = true) {
  const [searches, setSearches] = useState<BenchmarkSearch[] | null>(cached?.searches ?? null);
  // undefined = still loading, null = no credits (unlimited)
  const [credits, setCredits] = useState<BenchmarkCredits | null | undefined>(cached ? cached.credits : undefined);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () => fetch(API, { cache: "no-store" })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as { searches?: BenchmarkSearch[]; credits?: BenchmarkCredits | null };
        if (!alive) return;
        if (r.ok) cached = { searches: body.searches ?? [], credits: body.credits ?? null };
        setSearches(body.searches ?? []);
        setCredits(body.credits ?? null);
      })
      .catch(() => {
        if (!alive) return;
        setSearches((s) => s ?? []);
        setCredits((c) => (c === undefined ? null : c));
      });
    void load();
    // the example benchmarks have just been generated
    const again = () => void load();
    window.addEventListener(EXAMPLES_EVENT, again);
    return () => {
      alive = false;
      window.removeEventListener(EXAMPLES_EVENT, again);
    };
  }, [enabled]);
  // keep the session cache in step with searches and credits changed here
  useEffect(() => {
    if (searches && credits !== undefined) cached = { searches, credits };
  }, [searches, credits]);

  const call = useCallback(async (method: "POST" | "PATCH", input: Record<string, unknown>): Promise<Result> => {
    const r = await fetch(API, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }).catch(() => null);
    const body = (await r?.json().catch(() => ({}))) as { search?: BenchmarkSearch; credits?: BenchmarkCredits | null; error?: string };
    if (body?.credits !== undefined) setCredits(body.credits);
    if (r?.ok && body.search) {
      const s = body.search;
      setSearches((list) => (s.saved ? [s, ...(list ?? []).filter((x) => x.id !== s.id)] : (list ?? []).filter((x) => x.id !== s.id)));
      return { search: s };
    }
    return { error: ERRORS[body?.error ?? ""] ?? "Dati di mercato non disponibili al momento." };
  }, []);

  const search = useCallback((input: Record<string, unknown>) => call("POST", input), [call]);
  const setSaved = useCallback((id: string, saved: boolean) => call("PATCH", { id, saved }), [call]);
  const limited = !!credits && !credits.unlimited;
  return { searches, credits: credits ?? null, creditsLoading: credits === undefined, limited, out: limited && credits.left <= 0, search, setSaved };
}

type Form = { role: string; level: string; ccnl: string; qualification: string; sector: string; pay: string; variable: string; people: string };

/**
 * Popup to get the market range of a role (title, CCNL level, contract, qualification, sector, scope).
 * `contribute`: the company also gives its own pay for the role (earns a credit, benchmark free and
 * saved at once). Otherwise the result is shown and the user decides whether to save it.
 */
export function BenchmarkSearchModal({
  contribute,
  credits,
  limited,
  onSearch,
  onSave,
  onDone,
  onClose,
  sparkDataDoor,
}: {
  /** Smoke test: locked "Dati Spark" badge on some results (free). */
  sparkDataDoor?: boolean;
  contribute?: boolean;
  credits: BenchmarkCredits | null;
  limited: boolean;
  onSearch: (input: Record<string, unknown>) => Promise<Result>;
  onSave: (id: string) => Promise<Result>;
  onDone: (s: BenchmarkSearch) => void;
  onClose: () => void;
}) {
  const org = useOrg();
  const [form, setForm] = useState<Form>({ role: "", level: "", ccnl: "", qualification: "", sector: "", pay: "", variable: "", people: "" });
  const [scope, setScope] = useState<BenchmarkScope>(() => profileScope(org.profile));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BenchmarkSearch | null>(null);
  const jobAds = useJobAds(result?.role, undefined, result?.scope ?? DEFAULT_SCOPE, result?.sectorAsked);
  const resultByAds = jobAds.included.length >= MIN_ADS;
  const stats = result ? adsRange(result.stats, jobAds.included, result.ccnl, result.level) : NO_STATS;
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const out = !contribute && limited && (credits?.left ?? 0) <= 0;
  const amount = (v: string) => Number(v.replace(/[^\d,.]/g, "").replace(/\./g, "").replace(",", "."));
  const ready = !!form.role.trim() && (!contribute || amount(form.pay) > 0);

  const submit = async () => {
    if (!ready || busy || out) return;
    setBusy(true);
    setError(null);
    const { pay, variable, people, ...rest } = form;
    const res = await onSearch({
      ...rest,
      sector: form.sector.trim() || org.sector || "",
      scope,
      ...(contribute && { contribution: { pay: amount(pay), variable: amount(variable) || undefined, people: Number(people) || undefined } }),
    });
    setBusy(false);
    if (!res.search) return setError(res.error ?? null);
    if (contribute) onDone(res.search);
    else setResult(res.search);
  };

  const keep = async () => {
    if (!result) return;
    setBusy(true);
    const res = await onSave(result.id);
    setBusy(false);
    if (res.search) onDone(res.search);
    else setError(res.error ?? null);
  };

  const creditsNote = limited && credits && (
    <span className={`mr-auto inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${out ? "text-red-600" : "text-muted"}`}>
      <Coins className="h-3.5 w-3.5" />
      {tr("{0} crediti disponibili", [credits.left])}
    </span>
  );

  if (result)
    return (
      <Modal
        title={result.role}
        onClose={onClose}
        width="max-w-2xl"
        footer={
          <>
            {creditsNote}
            <GhostButton onClick={() => setResult(null)}>{tr("Nuova ricerca")}</GhostButton>
            <PrimaryButton disabled={busy} onClick={() => void keep()}>
              {tr("Salva nei benchmark")}
            </PrimaryButton>
          </>
        }
      >
        <p className="text-[12px] text-muted">{metaLine(result)}</p>
        <div className="mt-3">
          <StatTiles stats={stats} />
        </div>
        <div className="mt-2.5">
          <BenchmarkSource byAds={resultByAds} ccnl={result.ccnl} level={result.level} qualification={result.qualification || result.inpsQualifica} isco={result.isco} section={result.section} scope={result.scope} door={sparkDataDoor ? { role: result.role, seed: `${result.role.toLowerCase()}|${JSON.stringify(result.scope)}`, median: stats.median, ads: jobAdsReady(jobAds) } : undefined} />
        </div>
        <div className="mt-3">
          {jobAds.included.length > 0 && (
            <div className="mb-1 text-[11.5px] text-muted">
              <AdLegend />
            </div>
          )}
          <MarketChart stats={stats} ads={jobAds.included} />
        </div>
        <div className="mt-3">
          <JobAds data={jobAds} marketMedian={resultByAds ? undefined : stats.median} />
        </div>
        {error && <p className="mt-2 text-[12.5px] font-semibold text-red-600">{tr(error)}</p>}
      </Modal>
    );

  return (
    <Modal
      title={contribute ? tr("Guadagna crediti") : tr("Cerca il benchmark di un ruolo")}
      onClose={onClose}
      width="max-w-3xl"
      footer={
        <>
          {creditsNote}
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <button type="button" disabled={busy || out || !ready} onClick={() => void submit()} className={gradientCls}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : contribute ? <Gift className="h-3.5 w-3.5" /> : <Search className="h-3.5 w-3.5" />}
            {contribute ? tr("Invia e ottieni il benchmark") : limited ? tr("Cerca · usa 1 credito") : tr("Cerca")}
          </button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {contribute && (
          <p className="rounded-lg bg-brand-soft px-3 py-2 text-[12.5px] text-brand">
            {tr("Inserisci la retribuzione di un ruolo della tua azienda: ricevi 1 credito e il benchmark di questo ruolo con il confronto. I dati restano riservati e sono usati solo in forma aggregata e anonima.")}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className={labelCls}>{tr("Ruolo")}</span>
            <input autoFocus required className={inputCls} value={form.role} onChange={set("role")} placeholder={tr("es. Project manager")} />
          </label>
          {contribute && (
            <>
              <label>
                <span className={labelCls}>{tr("RAL annua a tempo pieno (€)")}</span>
                <input required inputMode="numeric" className={inputCls} value={form.pay} onChange={set("pay")} placeholder={tr("es. 38.000")} />
              </label>
              <label>
                <span className={labelCls}>{tr("Variabile annuo (€, opzionale)")}</span>
                <input inputMode="numeric" className={inputCls} value={form.variable} onChange={set("variable")} placeholder={tr("es. 3.000")} />
              </label>
              <label>
                <span className={labelCls}>{tr("Persone in questo ruolo (opzionale)")}</span>
                <input inputMode="numeric" className={inputCls} value={form.people} onChange={set("people")} placeholder={tr("es. 4")} />
              </label>
            </>
          )}
          <label>
            <span className={labelCls}>{tr("CCNL")}</span>
            <input className={inputCls} value={form.ccnl} onChange={set("ccnl")} placeholder={tr("es. Commercio")} />
          </label>
          <label>
            <span className={labelCls}>{tr("Livello CCNL")}</span>
            <input className={inputCls} value={form.level} onChange={set("level")} placeholder={tr("es. 5")} />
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
            <input className={inputCls} value={form.sector} onChange={set("sector")} placeholder={org.sector || tr("es. Manifatturiero")} />
          </label>
        </div>
        <BenchmarkScopeControls scope={scope} onChange={setScope} hideSector />
        {(error || out) && <p className="text-[12.5px] font-semibold text-red-600">{tr(error ?? ERRORS.credits)}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** "Livello 5 · Commercio · Impiegato · Tutta Italia · …" */
function metaLine(s: BenchmarkSearch) {
  return [s.level && `${tr("Livello")} ${s.level}`, s.ccnl, s.qualification && tr(s.qualification), ...scopeParts(s.scope, s.sector).map((p) => tr(p))].filter(Boolean).join(" · ");
}

/** Saved role searches, newest first (`highlight` = the one just added); a row opens its page. */
export function BenchmarkSearchList({
  searches,
  highlight,
  href,
  onRemove,
}: {
  searches: BenchmarkSearch[];
  highlight?: string;
  href: (s: BenchmarkSearch) => string;
  onRemove?: (s: BenchmarkSearch) => void;
}) {
  const router = useRouter();
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left">
        <thead>
          <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
            <th className="px-3 py-2.5 pl-4">{tr("Ruolo")}</th>
            <th className="px-3 py-2.5 text-right">Q1</th>
            <th className="px-3 py-2.5 text-right">{tr("Mediana")}</th>
            <th className="px-3 py-2.5 text-right">Q3</th>
            <th className="px-3 py-2.5 text-right">{tr("La tua RAL")}</th>
            <th className="w-[150px] px-3 py-2.5" />
            <th className="px-3 py-2.5 text-right">{tr("Data")}</th>
            <th className="w-10 px-3 py-2.5 pr-4" />
          </tr>
        </thead>
        <tbody>
          {searches.map((s) => (
            <tr
              key={s.id}
              onClick={() => router.push(href(s))}
              className={`cursor-pointer border-b border-line last:border-0 hover:bg-[#f8fafd] ${s.id === highlight ? "bg-brand-soft/50" : ""}`}
            >
              <td className="px-3 py-2 pl-4">
                <Link href={href(s)} onClick={(e) => e.stopPropagation()} className="text-[13px] font-semibold text-brand hover:underline">
                  {s.role}
                </Link>
                <div className="text-[11.5px] text-muted">{metaLine(s)}</div>
              </td>
              <td className="px-3 py-2 text-right text-[12.5px] tabular-nums">{eur(s.stats.q1)}</td>
              <td className="px-3 py-2 text-right text-[12.5px] font-semibold tabular-nums">{eur(s.stats.median)}</td>
              <td className="px-3 py-2 text-right text-[12.5px] tabular-nums">{eur(s.stats.q3)}</td>
              <td className="px-3 py-2 text-right text-[12.5px] tabular-nums">
                {s.own ? (
                  <>
                    {eur(s.own.pay)}
                    <span className="ml-1 text-[11.5px] text-muted">{gap(((s.own.pay - s.stats.median) / s.stats.median) * 100)}</span>
                  </>
                ) : (
                  "–"
                )}
              </td>
              <td className="px-3 py-2">
                <RangeBar stats={s.stats} pay={s.own?.pay} />
              </td>
              <td className="px-3 py-2 text-right text-[12px] text-muted">{new Date(s.createdAt).toLocaleDateString(localeTag())}</td>
              <td className="px-3 py-2 pr-4 text-right">
                {onRemove && (
                  <Tooltip label={tr("Togli dall'elenco")}>
                    <button
                      type="button"
                      aria-label={tr("Togli {0} dall'elenco", [s.role])}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemove(s);
                      }}
                      className="inline-grid h-7 w-7 place-items-center rounded-md text-[#6c7486] hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Min–max line with the interquartile band, the median and, if given, the company's pay. */
function RangeBar({ stats, pay }: { stats: BenchmarkStats; pay?: number }) {
  const lo = Math.min(stats.min, pay ?? stats.min);
  const span = Math.max(stats.max, pay ?? stats.max) - lo || 1;
  const at = (v: number) => `${((v - lo) / span) * 100}%`;
  return (
    <div className="relative h-3" aria-hidden>
      <div className="absolute top-1/2 h-px -translate-y-1/2 bg-[#cfd5df]" style={{ left: at(stats.min), width: `calc(${at(stats.max)} - ${at(stats.min)})` }} />
      <div className="absolute top-0 h-3 rounded-[3px] bg-brand/25" style={{ left: at(stats.q1), width: `calc(${at(stats.q3)} - ${at(stats.q1)})` }} />
      <div className="absolute top-0 h-3 w-0.5 -translate-x-1/2 bg-ink" style={{ left: at(stats.median) }} />
      {pay != null && <div className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#257de0]" style={{ left: at(pay) }} />}
    </div>
  );
}

function StatTiles({ stats }: { stats: BenchmarkStats }) {
  return (
    <div className="grid grid-cols-5 gap-2">
      {[
        { label: "Minimo", v: stats.min },
        { label: "Q1", v: stats.q1 },
        { label: "Mediana", v: stats.median },
        { label: "Q3", v: stats.q3 },
        { label: "Massimo", v: stats.max },
      ].map((k) => (
        <div key={k.label} className={`rounded-xl border px-3 py-2 ${k.label === "Mediana" ? "border-brand/40 bg-brand-soft/40" : "border-line"}`}>
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(k.label)}</p>
          <p className="mt-0.5 text-[15px] font-bold tabular-nums">{eur(k.v)}</p>
        </div>
      ))}
    </div>
  );
}

const W = 640;
const PAD = 16;

/** Market range (min–max whisker, Q1–Q3 band, median) with the pays to compare as dots. */
function MarketChart({ stats, marks = [], ads = [] }: { stats: BenchmarkStats; marks?: { label: string; pay: number }[]; ads?: JobAd[] }) {
  const [adHover, setAdHover] = useState<number | null>(null);
  const values = [stats.min, stats.max, ...marks.map((m) => m.pay), ...ads.flatMap((a) => [a.min, a.max])];
  const raw = (Math.max(...values) - Math.min(...values)) / 5;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
  const lo = Math.floor(Math.min(...values) / step) * step;
  const hi = Math.ceil(Math.max(...values) / step) * step;
  const x = (v: number) => PAD + ((v - lo) / (hi - lo || 1)) * (W - 2 * PAD);
  const ticks: number[] = [];
  for (let t = lo; t <= hi + 1e-6; t += step) ticks.push(t);
  const AD_ROW = 36;
  const H = 110 + (ads.length ? AD_ROW : 0);
  const adY = 74 + AD_ROW / 2 + 4;
  const hoveredAd = adHover == null ? null : ads[adHover];
  return (
    <div className="relative">
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={tr("Range di mercato del ruolo")}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={24} y2={H - 22} stroke="#eef0f4" />
          <text x={x(t)} y={H - 6} textAnchor="middle" fontSize="10.5" fill="#8a93a3">
            {`${Math.round(t / 1000)}k`}
          </text>
        </g>
      ))}
      <line x1={x(stats.min)} x2={x(stats.max)} y1={56} y2={56} stroke="#9aa2b1" strokeWidth={2} strokeLinecap="round" />
      <rect x={x(stats.q1)} y={38} width={Math.max(2, x(stats.q3) - x(stats.q1))} height={36} rx={4} fill="#e3ecfb" />
      <line x1={x(stats.median)} x2={x(stats.median)} y1={24} y2={H - 22} stroke="#191919" strokeWidth={2} />
      <text x={x(stats.median)} y={18} textAnchor="middle" fontSize="10.5" fontWeight={700} fill="#191919">
        {tr("mediana {0}", [`${Math.round(stats.median / 1000)}k`])}
      </text>
      {marks.map((m) => (
        <g key={m.label}>
          <circle cx={x(m.pay)} cy={56} r={6} fill="#257de0" stroke="#ffffff" strokeWidth={2} />
          <text x={x(m.pay)} y={H - 26} textAnchor="middle" fontSize="10.5" fontWeight={700} fill="#257de0">
            {m.label}
          </text>
        </g>
      ))}
      {ads.length > 0 && <AdMarks ads={ads} x={x} y={adY} hover={adHover} onHover={setAdHover} />}
    </svg>
    {hoveredAd && <AdTooltip ad={hoveredAd} left={(x((hoveredAd.min + hoveredAd.max) / 2) / W) * 100} top={(adY / H) * 100} />}
    </div>
  );
}

/**
 * Page /benchmarks/ricerca?id=…: a searched role against the market, like the uploaded roles' page:
 * the market range, the company's own pay when it was given (Guadagna crediti) and any pay typed to
 * compare (compa-ratio, position). The route needs <Suspense>.
 */
export function BenchmarkSearchPage({ backHref = "/benchmarks?tab=cercati", sparkDataDoor = false }: { backHref?: string; /** Smoke test: locked "Dati Spark" badge on some benchmarks (free). */ sparkDataDoor?: boolean }) {
  const id = useSearchParams().get("id");
  const { searches } = useBenchmarkSearches();
  const { allowed } = useAccess();
  const saved = searches?.find((x) => x.id === id);
  const [typed, setTyped] = useState("");
  const typedPay = Number(typed.replace(/\./g, "").replace(",", "."));
  const compare = typedPay >= 8_000 ? typedPay : saved?.own?.pay;
  const jobAds = useJobAds(saved?.role, undefined, saved?.scope ?? DEFAULT_SCOPE, saved?.sectorAsked);
  const byAds = jobAds.included.length >= MIN_ADS;
  const s = saved && { ...saved, stats: adsRange(saved.stats, jobAds.included, saved.ccnl, saved.level) };

  return (
    <div className="space-y-3.5">
      <Link href={backHref} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-brand hover:underline">
        <ArrowLeft className="h-3.5 w-3.5" /> {tr("Benchmarks")}
      </Link>
      {searches === null ? (
        <div className="card h-56 animate-pulse" />
      ) : !s || !allowed("transparency.view") ? (
        <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Benchmark non trovato.")}</div>
      ) : (
        <>
          <div>
            <h1 className="text-[14px] font-semibold">{s.role}</h1>
            <p className="mt-0.5 text-[12.5px] text-muted">
              {metaLine(s)} · {new Date(s.createdAt).toLocaleDateString(localeTag())}
            </p>
          </div>
          <div className="card space-y-4 p-4">
            <StatTiles stats={s.stats} />
            <BenchmarkSource byAds={byAds} ccnl={s.ccnl} level={s.level} qualification={s.qualification || s.inpsQualifica} isco={s.isco} section={s.section} scope={s.scope} door={sparkDataDoor ? { role: s.role, seed: `${s.role.toLowerCase()}|${JSON.stringify(s.scope)}`, median: s.stats.median, ads: jobAdsReady(jobAds) } : undefined} />
            {compare != null && <Comparison stats={s.stats} pay={compare} own={compare === s.own?.pay ? s.own : undefined} />}
            <div>
              <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-5 rounded-sm bg-[#e3ecfb]" />
                  {tr("Mercato Q1–Q3")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-3 w-0.5 bg-ink" />
                  {tr("Mediana")}
                </span>
                {compare != null && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#257de0]" />
                    {tr("RAL confrontata")}
                  </span>
                )}
                {jobAds.included.length > 0 && <AdLegend />}
              </div>
              <MarketChart stats={s.stats} marks={compare != null ? [{ label: eur(compare), pay: compare }] : []} ads={jobAds.included} />
            </div>
            <label className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <span className="font-semibold">{tr("Confronta una RAL")}</span>
              <input inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={s.own ? eur(s.own.pay) : tr("es. 38.000")} className={`${inputCls} w-40`} />
            </label>
            <div className="border-t border-line pt-4">
              <JobAds data={jobAds} marketMedian={byAds ? undefined : s.stats.median} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** Compa-ratio and position of one pay in the market range. */
function Comparison({ stats, pay, own }: { stats: BenchmarkStats; pay: number; own?: BenchmarkSearch["own"] }) {
  const band = marketBand(pay, stats);
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {[
        { label: own ? "La tua RAL" : "RAL confrontata", value: eur(pay), sub: gap(((pay - stats.median) / stats.median) * 100) },
        { label: "Compa-ratio", value: num(pay / stats.median, 2), sub: tr("RAL / mediana") },
        { label: "Posizione", value: tr(BAND_LABEL[band]) },
        ...(own?.variable ? [{ label: "Variabile annuo", value: eur(own.variable), sub: own.people ? tr("{0} persone", [own.people]) : undefined }] : own?.people ? [{ label: "Persone", value: String(own.people) }] : []),
      ].map((k) => (
        <div key={k.label} className="rounded-xl border border-line px-3 py-2">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(k.label)}</p>
          <p className="mt-0.5 text-[15px] font-bold tabular-nums">{k.value}</p>
          {k.sub && <p className="text-[11.5px] text-muted tabular-nums">{k.sub}</p>}
        </div>
      ))}
    </div>
  );
}
