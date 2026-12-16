"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, X } from "lucide-react";
import { Badge, GhostButton, PrimaryButton, Tooltip, tr, useAccess, useData, useOrg } from "@spark/core";
import { CompensationAnalysis } from "../lib/analysis/CompensationAnalysis";
import { rolesOf } from "../lib/roleWeights";
import { useBenchmarks, usePayAnalyses } from "../store";
import { personPay } from "../lib/analysis/RgaComponents";
import { SalaryMath } from "../lib/analysis/SalaryMath";
import { BenchmarkSource, ComparePerimeter, CompareMode } from "./BenchmarkSource";
import { AdLegend, AdMarks, AdTooltip, JobAds, useJobAds } from "./JobAds";
import type { JobAd } from "../lib/jobAds";
import { benchmarkKey, effectiveSector, familyId, marketBand, uncovered, type BenchmarkScope, type BenchmarkStats, type MarketBand, type RoleFamilyDoc, type StdLevel } from "../lib/benchmark";
import type { MarketResult } from "../lib/leveling";
import { useLeveling } from "./levelRunner";
import { useSparkMarket } from "./marketData";
import { BenchmarkScopeControls } from "./BenchmarkScopeControls";
import { useBenchmarkRunner } from "./benchmarkRunner";
import type { Employee } from "../lib/models/Employee";
import { SALARY_METRICS } from "../lib/models/constants";
import { eur, gap, kEur, num } from "./format";

/** Categorical slots 1–2 of the validated reference palette (blue / orange, CVD-safe on white). */
/** Categorical slot 1 of the validated reference palette. */
const DOT = "#257de0";
const BAND_LABEL: Record<MarketBand, string> = { sotto: "Sotto il Q1", q1: "Tra Q1 e mediana", q3: "Tra mediana e Q3", sopra: "Sopra il Q3" };

const W = 640;
const PAD_L = 72;
const PAD_R = 16;
const ROW = 46;

/** Round step for the axis ticks (1, 2, 5 × 10^n). */
function niceStep(span: number, target = 5) {
  const raw = span / target;
  const p = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p) as number;
}

/**
 * Page /benchmarks/dettaglio?analysis=…&role=…: one role against its market benchmark, with its
 * market synonyms (proposed once and stored, so the same role always gets the same set; editable and
 * saved by the user; used on the market side: estimate today, market search later) and its own
 * comparison scope (starts from the company default). The route needs <Suspense>.
 */
export function BenchmarkDetailPage({ backHref = "/benchmarks?tab=ruoli", gradingHref = "/job-grading" }: { backHref?: string; /** Job grading page (standard levels). */ gradingHref?: string }) {
  const params = useSearchParams();
  const { analyses } = usePayAnalyses();
  const { get, sectorOf, familyOf, setFamily } = useBenchmarks();
  const { run, scope: defaultScope, isRunning } = useBenchmarkRunner();
  const { allowed } = useAccess();
  const email = useData().viewer?.email;
  const canManage = allowed("transparency.manage");
  const [own, setOwn] = useState<BenchmarkScope | null>(null);
  const scope = own ?? defaultScope;
  const [failed, setFailed] = useState(false);
  const [familyFailed, setFamilyFailed] = useState(false);
  const doc = analyses.find((a) => a.id === params.get("analysis"));
  const roleName = params.get("role") ?? "";
  const people = useMemo(() => (doc ? (CompensationAnalysis.fromSnapshot(doc.snapshot)?.employees ?? []) : []), [doc]);
  const info = useMemo(() => rolesOf(people).find((r) => r.role === roleName), [people, roleName]);

  const family = familyOf(roleName);
  // first time: propose the market synonyms and store them (coherent from then on)
  const needFamily = !!info && !family && canManage && !familyFailed;
  useEffect(() => {
    if (!needFamily) return;
    let alive = true;
    fetch("/api/transparency/equivalents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role: roleName, level: info?.level, qualification: info?.qualification }) })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as { titles?: string[] };
        if (!alive) return;
        if (r.ok && body.titles) setFamily({ id: familyId(roleName), kind: "family", role: roleName, titles: body.titles, source: "auto", updatedAt: new Date().toISOString(), updatedBy: email });
        else setFamilyFailed(true);
      })
      .catch(() => alive && setFamilyFailed(true));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needFamily, roleName]);
  const titlesKey = (family?.titles ?? []).join("|");
  const titles = useMemo(() => (titlesKey ? titlesKey.split("|") : []), [titlesKey]);
  const familyReady = !!family || familyFailed || !canManage;

  const aliases = useMemo(() => ({ [roleName]: titles }), [roleName, titles]);
  const org = useOrg();
  const sector = effectiveSector(scope, org.sector, doc ? sectorOf(doc.id) : undefined);
  // by family + standard level when the role is leveled, else by job title (the user may switch)
  const { levels, levelOf } = useLeveling();
  const saved = info ? levels.get(info.role) : undefined;
  const [ownMode, setMode] = useState<"livello" | "titolo" | null>(null);
  const mode = ownMode ?? (saved ? "livello" : "titolo");
  const lv = info ? levelOf(info) : undefined;
  const std: StdLevel | undefined = mode === "livello" && lv ? { family: lv.family, level: lv.level } : undefined;
  const stdMap = useMemo(() => (std ? { [roleName]: std } : undefined), [roleName, std?.family, std?.level]); // eslint-disable-line react-hooks/exhaustive-deps
  const none = !!info && uncovered(info.role);
  const cached = info && sector && !none ? get(benchmarkKey({ ...info, aliases: titles, std }, scope, sector)) : undefined;
  const loading = !!doc && isRunning(doc.id, scope, aliases, stdMap);
  const market = useSparkMarket(info ? { mode, std, titles: [info.role, ...titles], scope, sector } : undefined);
  const jobAds = useJobAds(info && cached?.stats ? info.role : undefined, titles, scope);

  // this role (with its titles) in this scope not computed yet: compute it (short pause while editing)
  const need = !!doc && !!info && familyReady && !none && !cached && canManage && !loading && !failed;
  const needKey = need ? `${JSON.stringify(scope)}|${titlesKey}|${JSON.stringify(std ?? null)}` : "";
  useEffect(() => {
    if (!needKey || !doc || !info) return;
    const t = setTimeout(() => void run(doc.id, info.people, scope, aliases, stdMap).then((r) => setFailed(r === "error")), 700);
    return () => clearTimeout(t);
    // the key covers analysis, role, titles and scope
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needKey]);

  return (
    <div className="space-y-3.5">
      <Link href={backHref} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-brand hover:underline">
        <ArrowLeft className="h-3.5 w-3.5" /> {tr("Benchmarks")}
      </Link>
      {info && (
        <RoleFamily
          role={roleName}
          family={family}
          loading={!familyReady}
          canManage={canManage}
          onSave={(list) => {
            setFamily({ id: familyId(roleName), kind: "family", role: roleName, titles: [...list].sort((a, b) => a.localeCompare(b, "it")), source: "manuale", updatedAt: new Date().toISOString(), updatedBy: email });
            setFailed(false);
          }}
        />
      )}
      {info && (
        <div className="card px-4 py-3">
          <div className="mb-2 flex flex-wrap items-center gap-3">
            <p className="text-[12.5px] font-semibold">{tr("Perimetro del confronto")}</p>
            <CompareMode
              mode={mode}
              onChange={(m) => {
                setMode(m);
                setFailed(false);
              }}
            />
            {mode === "livello" && lv && !lv.doc && (
              <Link href={gradingHref} className="text-[12px] font-semibold text-amber-800 hover:underline">
                {tr("Livello stimato: confermalo nel Job grading")}
              </Link>
            )}
            {mode === "livello" && lv?.doc && !lv.doc.confirmed && (
              <Link href={gradingHref} className="text-[12px] font-semibold text-brand hover:underline">
                {tr("Livello proposto: confermalo nel Job grading")}
              </Link>
            )}
          </div>
          <BenchmarkScopeControls
            scope={scope}
            disabled={!canManage}
            companySector={org.sector || (doc ? sectorOf(doc.id) : undefined)}
            onChange={(next) => {
              setOwn(next);
              setFailed(false);
            }}
          />
        </div>
      )}
      {info && cached?.stats ? (
        <>
          <BenchmarkDetail
            role={info.role}
            level={info.level}
            people={info.people}
            stats={cached.stats}
            ccnl={info.ccnl ?? undefined}
            qualification={info.qualification || cached.inpsQualifica}
            isco={cached.isco}
            section={cached.section}
            scope={scope}
            spark={market}
            perimeter={<ComparePerimeter role={info.role} std={std} scope={scope} sector={sector} />}
            dataName={doc!.name}
            ads={jobAds.included}
            adsReady={jobAds.result !== undefined && !jobAds.searching}
            allAds={jobAds.result?.ads}
            aside={<JobAds data={jobAds} marketMedian={cached.stats.median} />}
          />
        </>
      ) : info && !none && (loading || need || !familyReady) ? (
        <div className="card h-56 animate-pulse" aria-label={tr("Caricamento…")} />
      ) : (
        <div className="card px-5 py-10 text-center text-[12.5px] text-muted">
          {failed ? tr("Dati di mercato non disponibili al momento.") : none || cached ? tr("Dati insufficienti per questo ruolo") : tr("Benchmark non disponibile per questo ruolo.")}
        </div>
      )}
    </div>
  );
}

/** "Ruoli inclusi nel confronto": the role plus its market synonyms, editable and saved. */
function RoleFamily({
  role,
  family,
  loading,
  canManage,
  onSave,
}: {
  role: string;
  family?: RoleFamilyDoc;
  loading: boolean;
  canManage: boolean;
  onSave: (titles: string[]) => void;
}) {
  const saved = family?.titles ?? [];
  const [draft, setDraft] = useState<string[] | null>(null);
  const [typed, setTyped] = useState("");
  const list = draft ?? saved;
  const changed = draft != null && [...draft].sort().join("|") !== [...saved].sort().join("|");
  const addTyped = () => {
    const t = typed.trim().slice(0, 120);
    if (t && t.toLowerCase() !== role.toLowerCase() && !list.some((x) => x.toLowerCase() === t.toLowerCase())) setDraft([...list, t]);
    setTyped("");
  };
  const chip = "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px]";
  return (
    <div className="card px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[12.5px] font-semibold">{tr("Ruoli inclusi nel confronto")}</p>
        {family && <Badge tone={family.source === "manuale" ? "navy" : "grey"}>{family.source === "manuale" ? tr("Configurazione salvata") : tr("Proposta automatica")}</Badge>}
        {canManage && changed && (
          <div className="ml-auto flex gap-2">
            <GhostButton onClick={() => setDraft(null)}>{tr("Annulla")}</GhostButton>
            <PrimaryButton
              onClick={() => {
                onSave(list);
                setDraft(null);
              }}
            >
              {tr("Salva configurazione")}
            </PrimaryButton>
          </div>
        )}
      </div>
      {loading ? (
        <div className="mt-2 flex gap-2">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-7 w-32 animate-pulse rounded-full bg-canvas" />
          ))}
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className={`${chip} border-brand bg-brand-soft font-semibold text-brand`}>
            {role}
          </span>
          {list.map((t) => (
            <span key={t} className={`${chip} border-[#dfe3ea] bg-white`}>
              {t}
              {canManage && (
                <Tooltip label={tr("Togli dal confronto")}>
                  <button
                    type="button"
                    aria-label={tr("Togli {0} dal confronto", [t])}
                    onClick={() => setDraft(list.filter((x) => x !== t))}
                    className="grid h-4 w-4 place-items-center rounded-full text-muted hover:bg-canvas hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Tooltip>
              )}
            </span>
          ))}
          {!list.length && <span className="text-[12px] text-muted">{tr("Nessun titolo equivalente")}</span>}
          {canManage && (
            <input
              aria-label={tr("Aggiungi un titolo equivalente")}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addTyped();
                }
              }}
              onBlur={addTyped}
              placeholder={tr("+ Aggiungi titolo")}
              className="w-44 rounded-full border border-dashed border-[#c6ccd6] bg-white px-2.5 py-1 text-[12px] outline-none placeholder:text-muted focus:border-brand"
            />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One role against its market benchmark: where each person's full-time base pay sits in the market
 * range (strip chart over the Q1–Q3 band), the counts per band and a table.
 */
export function BenchmarkDetail({
  role,
  level,
  ccnl,
  qualification,
  isco,
  section,
  scope,
  spark,
  people,
  stats,
  perimeter,
  dataName,
  ads = [],
  adsReady = true,
  allAds,
  aside,
}: {
  role: string;
  level?: string;
  ccnl?: string;
  qualification?: string;
  isco?: string;
  section?: string;
  scope: BenchmarkScope;
  /** Dati Spark of the comparison (undefined while loading). */
  spark: MarketResult | null | undefined;
  people: Employee[];
  stats: BenchmarkStats;
  /** "Confronto: Engineering P3 · …". */
  perimeter: React.ReactNode;
  /** Name of the uploaded data. */
  dataName: string;
  /** Job ads included in the analysis: drawn on their own row. */
  ads?: JobAd[];
  /** The job ads search has answered (the Dati Spark estimate waits for it). */
  adsReady?: boolean;
  /** Every ad found, the excluded ones too: the Dati Spark estimate doesn't move when an ad is left out. */
  allAds?: JobAd[];
  /** Shown below the chart (the job ads panel). */
  aside?: React.ReactNode;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [adHover, setAdHover] = useState<number | null>(null);
  const rows = useMemo(
    () =>
      people
        .map((p) => ({ p, pay: personPay(p, SALARY_METRICS.base) }))
        .filter((x): x is { p: Employee; pay: number } => x.pay != null && x.pay > 0)
        .map((x) => ({ ...x, ratio: x.pay / stats.median, band: marketBand(x.pay, stats) }))
        .sort((a, b) => b.pay - a.pay),
    [people, stats],
  );
  const avg = () => (rows.length ? SalaryMath.mean(rows.map((r) => r.pay)) : null);
  const all = avg();
  const counts = (["sotto", "q1", "q3", "sopra"] as MarketBand[]).map((b) => ({ band: b, n: rows.filter((r) => r.band === b).length }));

  // x scale over market range and people
  const values = [stats.min, stats.max, ...rows.map((r) => r.pay), ...ads.flatMap((a) => [a.min, a.max])];
  const step = niceStep(Math.max(...values) - Math.min(...values));
  const lo = Math.floor(Math.min(...values) / step) * step;
  const hi = Math.ceil(Math.max(...values) / step) * step;
  const x = (v: number) => PAD_L + ((v - lo) / (hi - lo || 1)) * (W - PAD_L - PAD_R);
  const ticks: number[] = [];
  for (let t = lo; t <= hi + 1e-6; t += step) ticks.push(t);
  const H = 28 + ROW * (ads.length ? 2 : 1) + 26;
  const rowY = (i: number) => 28 + i * ROW + ROW / 2;
  const hovered = hover == null ? null : rows[hover];
  const hoveredAd = adHover == null ? null : ads[adHover];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[14px] font-semibold">{role}</h1>
        <p className="mt-0.5 text-[12.5px] text-muted">
          {tr("{0} persone", [rows.length])}
          {level && ` · ${level}`} · {dataName}
        </p>
      </div>
      <div className="card space-y-4 p-4">
        {perimeter}
        <BenchmarkSource role={role} ccnl={ccnl} level={level} qualification={qualification} isco={isco} section={section} scope={scope} spark={{ result: spark }} ads={ads} estimate={{ median: stats.median, ads: allAds, ready: adsReady }} />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: "Mediana di mercato", value: eur(stats.median) },
            { label: "RAL media azienda", value: eur(all), sub: all ? gap(((all - stats.median) / stats.median) * 100) : undefined },
            { label: "Compa-ratio medio", value: all ? num(all / stats.median, 2) : "–", sub: tr("RAL / mediana") },
            { label: "Sotto il Q1", value: String(counts[0]!.n), sub: tr("su {0} persone", [rows.length]) },
          ].map((k) => (
            <div key={k.label} className="rounded-xl border border-line px-3 py-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(k.label)}</p>
              <p className="mt-0.5 text-[16px] font-bold tabular-nums">{k.value}</p>
              {k.sub && <p className="text-[11.5px] text-muted tabular-nums">{k.sub}</p>}
            </div>
          ))}
        </div>

        <div className="relative">
          <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: DOT }} />
              {tr("Dipendenti")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-5 rounded-sm bg-[#e3ecfb]" />
              {tr("Mercato Q1–Q3")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-0.5 bg-ink" />
              {tr("Mediana")}
            </span>
            {ads.length > 0 && <AdLegend />}
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={tr("Retribuzioni delle persone rispetto al range di mercato")}>
            {/* grid + axis */}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={20} y2={H - 22} stroke="#eef0f4" />
                <text x={x(t)} y={H - 6} textAnchor="middle" fontSize="10.5" fill="#8a93a3">
                  {kEur(t)}
                </text>
              </g>
            ))}
            {/* market: min–max whisker, Q1–Q3 band, median */}
            <line x1={x(stats.min)} x2={x(stats.max)} y1={14} y2={14} stroke="#9aa2b1" strokeWidth={2} strokeLinecap="round" />
            <rect x={x(stats.q1)} y={20} width={Math.max(2, x(stats.q3) - x(stats.q1))} height={H - 42} rx={4} fill="#e3ecfb" />
            <line x1={x(stats.median)} x2={x(stats.median)} y1={8} y2={H - 22} stroke="#191919" strokeWidth={2} />
            <text x={x(stats.median)} y={7} textAnchor="middle" fontSize="10.5" fontWeight={700} fill="#191919">
              {tr("mediana {0}", [kEur(stats.median)])}
            </text>
            {/* people */}
            <text x={PAD_L - 10} y={rowY(0) + 4} textAnchor="end" fontSize="11.5" fill="#666666">
              {tr("Dipendenti")}
            </text>
            {rows.map((r, i) => (
              <circle
                key={i}
                cx={x(r.pay)}
                cy={rowY(0) + ((i % 5) - 2) * 4}
                r={hover === i ? 6 : 4.5}
                fill={DOT}
                stroke="#ffffff"
                strokeWidth={2}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                className="cursor-default"
              />
            ))}
            {ads.length > 0 && (
              <>
                <text x={PAD_L - 10} y={rowY(1) + 4} textAnchor="end" fontSize="11.5" fill="#666666">
                  {tr("Annunci")}
                </text>
                <AdMarks ads={ads} x={x} y={rowY(1)} hover={adHover} onHover={setAdHover} />
              </>
            )}
          </svg>
          {hoveredAd && <AdTooltip ad={hoveredAd} left={(x((hoveredAd.min + hoveredAd.max) / 2) / W) * 100} top={(rowY(1) / H) * 100} />}
          {hovered && (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg bg-ink px-2.5 py-1.5 text-[11.5px] text-white shadow-lg"
              style={{ left: `${(x(hovered.pay) / W) * 100}%`, top: 18 }}
            >
              <p className="font-semibold">{hovered.p.name || hovered.p.employeeId || tr("Dipendente")}</p>
              <p className="tabular-nums">
                {eur(hovered.pay)} · {tr("compa-ratio {0}", [num(hovered.ratio, 2)])}
              </p>
              <p className="text-white/70">{tr(BAND_LABEL[hovered.band])}</p>
            </div>
          )}
        </div>

        <div className="grid gap-2 sm:grid-cols-4">
          {counts.map((c) => (
            <div key={c.band} className="rounded-lg bg-canvas px-3 py-1.5 text-[12px]">
              <span className="text-muted">{tr(BAND_LABEL[c.band])}</span>
              <span className="float-right font-semibold tabular-nums">{c.n}</span>
            </div>
          ))}
        </div>
        {aside && <div className="border-t border-line pt-4">{aside}</div>}

      </div>
        <div className="card overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
                <th className="px-3 py-2">{tr("Persona")}</th>
                <th className="px-3 py-2 text-right">{tr("RAL a tempo pieno")}</th>
                <th className="px-3 py-2 text-right">{tr("Compa-ratio")}</th>
                <th className="px-3 py-2">{tr("Posizione")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-b border-line last:border-0" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                  <td className="px-3 py-1.5 font-semibold">{r.p.name || r.p.employeeId || "—"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{eur(r.pay)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{num(r.ratio, 2)}</td>
                  <td className="px-3 py-1.5 text-muted">{tr(BAND_LABEL[r.band])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
    </div>
  );
}
