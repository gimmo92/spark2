"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Coins, Eye, Gift, Loader2, Search, Upload } from "lucide-react";
import { Badge, ExportButton, SECTORS, Tooltip, localeTag, tr, useAccess, useOrg, type ExcelSheet } from "@spark/core";
import { CompensationAnalysis } from "../lib/analysis/CompensationAnalysis";
import { LevelTaxonomy } from "../lib/analysis/LevelTaxonomy";
import { personPay } from "../lib/analysis/RgaComponents";
import { SalaryMath } from "../lib/analysis/SalaryMath";
import { benchmarkKey, effectiveSector, geoLabel, marketBand, uncovered, type BenchmarkDoc, type BenchmarkSearch, type MarketBand } from "../lib/benchmark";
import type { Employee } from "../lib/models/Employee";
import { SALARY_METRICS } from "../lib/models/constants";
import { rolesOf } from "../lib/roleWeights";
import { useBenchmarks, usePayAnalyses } from "../store";
import { CompetitorAds } from "./CompetitorAds";
import { useBenchmarkRunner } from "./benchmarkRunner";
import { useLeveling } from "./levelRunner";
import { STD_LEVELS } from "../lib/leveling";
import { BenchmarkCategories, categoryRows } from "./BenchmarkCategories";
import { BenchmarkSearchList, BenchmarkSearchModal, useBenchmarkSearches } from "./BenchmarkSearch";
import { RoleCatalog } from "./RoleCatalog";
import { examplesComing, retryExamples, useExamplesStatus } from "./ExampleBenchmarks";
import { eur, gap, num, pct } from "./format";

const selectCls = "rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-brand";

const mean = (values: (number | null)[]) => {
  const v = values.filter((x): x is number => x != null && x > 0);
  return v.length ? SalaryMath.mean(v) : null;
};
const base = (e: Employee) => {
  const v = personPay(e, SALARY_METRICS.base);
  return v != null && v > 0 ? v : null;
};
const toneOf = (d: number | null) => (d == null ? "text-muted" : d < -0.1 ? "text-red-600" : d > 0.1 ? "text-emerald-700" : "");

type Tab = "dashboard" | "ruoli" | "categorie" | "cercati" | "catalogo" | "concorrenti";
const TABS: { id: Tab; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "ruoli", label: "Ruoli" },
  { id: "categorie", label: "Categorie" },
  { id: "cercati", label: "Ruoli cercati" },
  { id: "catalogo", label: "Catalogo ruoli" },
  { id: "concorrenti", label: "Concorrenti" },
];
type BenchOf = (r: { role: string; level?: string; ccnl?: string }) => BenchmarkDoc | undefined;
/** Standard level of a role (saved, else estimated). */
type StdOf = (r: { role: string; level?: string; qualification?: string }) => string;
const BAND_LABEL: Record<MarketBand, string> = { sotto: "Sotto il Q1", q1: "Tra Q1 e mediana", q3: "Tra mediana e Q3", sopra: "Sopra il Q3" };

/** Filters of the Ruoli tab. */
interface RoleFilters {
  level: string;
  qualification: string;
  cdr: string;
  company: string;
  q: string;
}
const NO_FILTERS: RoleFilters = { level: "", qualification: "", cdr: "", company: "", q: "" };

/** Figures of the Dashboard tab: roles with their market range, people compared, KPIs, by CCNL level. */
function marketFigures(people: Employee[], benchOf: BenchOf, stdOf: StdOf) {
  const roles = rolesOf(people).map((r) => {
    const stats = benchOf(r)?.stats ?? null;
    const avg = mean(r.people.map(base));
    return { ...r, stats, avg, diff: stats && avg ? (avg - stats.median) / stats.median : null };
  });
  const rows = roles.flatMap((r) =>
    r.stats
      ? r.people
          .map((e) => ({ e, pay: base(e) }))
          .filter((x): x is { e: Employee; pay: number } => x.pay != null)
          .map(({ e, pay }) => ({ e, std: stdOf(r), ratio: pay / r.stats!.median, band: marketBand(pay, r.stats!) }))
      : [],
  );
  const covered = roles.filter((r) => r.stats);
  const ratio = (list: typeof rows) => (list.length ? SalaryMath.mean(list.map((x) => x.ratio)) : null);
  const share = (b: string) => (rows.length ? (rows.filter((x) => x.band === b).length / rows.length) * 100 : null);
  const ranked = covered.filter((r) => r.diff != null).sort((a, b) => a.diff! - b.diff!);
  const byLevel = new Map<string, typeof rows>();
  for (const x of rows) {
    const k = LevelTaxonomy.displayLabel(x.e.level);
    byLevel.set(k, [...(byLevel.get(k) ?? []), x]);
  }
  const levels = [...byLevel.entries()]
    .map(([label, list]) => ({ label, n: list.length, cr: ratio(list), below: (list.filter((x) => x.band === "sotto").length / list.length) * 100 }))
    .sort((a, b) => (a.cr ?? 0) - (b.cr ?? 0));
  const byStd = new Map<string, typeof rows>();
  for (const x of rows) byStd.set(x.std, [...(byStd.get(x.std) ?? []), x]);
  const stdLevels = [...byStd.entries()]
    .map(([label, list]) => ({ label, n: list.length, cr: ratio(list), below: (list.filter((x) => x.band === "sotto").length / list.length) * 100 }))
    .sort((a, b) => STD_LEVELS.indexOf(a.label) - STD_LEVELS.indexOf(b.label));
  return { roles, rows, covered, cr: ratio(rows), below: share("sotto"), above: share("sopra"), lowest: ranked.slice(0, 5), highest: ranked.slice(-5).reverse(), levels, stdLevels };
}

/** Roles of the Ruoli tab with the filters applied, and the company's mean FTE base pay. */
function filteredRoles(people: Employee[], f: RoleFilters) {
  const filtered = people.filter(
    (e) =>
      (!f.level || (e.level != null && LevelTaxonomy.displayLabel(e.level) === f.level)) &&
      (!f.qualification || String(e.qualification ?? "").trim() === f.qualification) &&
      (!f.cdr || String(e.category ?? "").trim() === f.cdr) &&
      (!f.company || String(e.company ?? "").trim() === f.company),
  );
  const needle = f.q.trim().toLowerCase();
  return rolesOf(filtered)
    .filter((r) => !needle || r.role.toLowerCase().includes(needle))
    .map((r) => ({ ...r, avg: mean(r.people.map(base)) }));
}

const round2 = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);

/** Excel of the Benchmarks tabs: dashboard (KPIs, roles furthest from the market, by level), roles, categories. */
function benchmarkSheets(people: Employee[], benchOf: BenchOf, stdOf: StdOf, filters: RoleFilters, scope: Parameters<typeof categoryRows>[1], searched: BenchmarkSearch[] = []): ExcelSheet[] {
  const m = marketFigures(people, benchOf, stdOf);
  const rankColumns = [
    { header: tr("Ruolo"), width: 36 },
    { header: tr("Livello"), width: 14 },
    { header: tr("Persone"), kind: "number" as const },
    { header: tr("RAL media azienda"), kind: "money" as const },
    { header: tr("Mediana di mercato"), kind: "money" as const },
    { header: tr("Rispetto alla mediana"), kind: "percent" as const },
  ];
  const rank = (list: typeof m.lowest) => list.map((r) => [r.role, r.level ?? "", r.n, r.avg, r.stats?.median, r.diff == null ? null : r.diff * 100]);
  const roles = filteredRoles(people, filters).map((r) => {
    const b = benchOf(r);
    const s = uncovered(r.role) ? null : (b?.stats ?? null);
    const diff = s && r.avg ? (r.avg - s.median) / s.median : null;
    const note = uncovered(r.role) || (b && !s) ? tr("Dati insufficienti per questo ruolo") : "";
    return [r.role, r.level ?? "", r.n, r.avg, s?.min, s?.q1, s?.median, s?.q3, s?.max, s && r.avg ? round2(r.avg / s.median) : null, diff == null ? null : diff * 100, s && r.avg ? tr(BAND_LABEL[marketBand(r.avg, s)]) : "", note];
  });
  const q = filters.q.trim().toLowerCase();
  if (!filters.level && !filters.qualification && !filters.cdr && !filters.company)
    for (const x of searched.filter((x) => !q || x.role.toLowerCase().includes(q))) {
      const s = x.stats;
      const own = x.own?.pay ?? null;
      roles.push([x.role, x.level ?? "", null, own, s.min, s.q1, s.median, s.q3, s.max, own ? round2(own / s.median) : null, own ? ((own - s.median) / s.median) * 100 : null, own ? tr(BAND_LABEL[marketBand(own, s)]) : "", tr("Cercato")]);
    }
  const categories = categoryRows(people, scope);
  return [
    {
      name: tr("Dashboard"),
      columns: [{ header: tr("Indicatore"), width: 32 }, { header: tr("Valore") }, { header: tr("Percentuale"), kind: "percent" }],
      rows: [
        [tr("Compa-ratio medio"), round2(m.cr)],
        [tr("Rispetto alla mediana"), null, m.cr == null ? null : (m.cr - 1) * 100],
        [tr("Sotto il Q1 di mercato"), null, m.below],
        [tr("Sopra il Q3 di mercato"), null, m.above],
        [tr("Ruoli con dati di mercato"), m.covered.length],
        [tr("Ruoli"), m.roles.length],
        [tr("Persone confrontate"), m.rows.length],
      ],
    },
    { name: tr("Ruoli più sotto il mercato"), columns: rankColumns, rows: rank(m.lowest) },
    { name: tr("Ruoli più sopra il mercato"), columns: rankColumns, rows: rank(m.highest) },
    {
      name: tr("Per livello CCNL"),
      columns: [{ header: tr("Livello"), width: 16 }, { header: tr("Persone"), kind: "number" }, { header: tr("Compa-ratio medio") }, { header: tr("Sotto il Q1"), kind: "percent" }],
      rows: m.levels.map((l) => [l.label, l.n, round2(l.cr), l.below]),
    },
    {
      name: tr("Per livello standard"),
      columns: [{ header: tr("Livello standard"), width: 16 }, { header: tr("Persone"), kind: "number" }, { header: tr("Compa-ratio medio") }, { header: tr("Sotto il Q1"), kind: "percent" }],
      rows: m.stdLevels.map((l) => [l.label, l.n, round2(l.cr), l.below]),
    },
    {
      name: tr("Ruoli"),
      columns: [
        { header: tr("Ruolo"), width: 36 },
        { header: tr("Livello"), width: 14 },
        { header: tr("Persone"), kind: "number" },
        { header: tr("RAL media azienda"), kind: "money" },
        { header: tr("Minimo"), kind: "money" },
        { header: tr("Q1"), kind: "money" },
        { header: tr("Mediana"), kind: "money" },
        { header: tr("Q3"), kind: "money" },
        { header: tr("Massimo"), kind: "money" },
        { header: tr("Compa-ratio") },
        { header: tr("Rispetto alla mediana"), kind: "percent" },
        { header: tr("Posizione"), width: 20 },
        { header: tr("Note"), width: 34 },
      ],
      rows: roles,
    },
    {
      name: tr("Categorie"),
      columns: [{ header: tr("Qualifica"), width: 20 }, { header: tr("Persone"), kind: "number" }, { header: tr("Media azienda"), kind: "money" }, { header: tr("Media INPS"), kind: "money" }, { header: tr("Scostamento"), kind: "percent" }],
      rows: categories.shown.map((r) => [tr(r.q), r.n, r.avg, r.ref?.value, r.diff]),
    },
  ];
}

/**
 * Compensation → Benchmarks (company default scope): a dashboard of the company's pay against the
 * market and the list of roles with filters; each role opens its page (own scope, full comparison).
 * Figures are prepared in the background when data is uploaded; missing ones are filled on open.
 * The route needs <Suspense> (tab and data in the URL).
 */
export function BenchmarkPage({
  uploadHref = "/caricamento-dati",
  detailHref = "/benchmarks/dettaglio",
  searchHref = "/benchmarks/ricerca",
  roleSearch = false,
  competitors = false,
}: {
  /** Tab "Concorrenti": job ads of the companies of a sector (route /api/transparency/competitors). */
  competitors?: boolean;
  uploadHref?: string;
  detailHref?: string;
  /** Page of a searched role. */
  searchHref?: string;
  /** Role search with credits (free plan: route /api/transparency/benchmark-search). */
  roleSearch?: boolean;
}) {
  const { analyses } = usePayAnalyses();
  const { get, sectorOf, familyOf } = useBenchmarks();
  const { run, scope, isRunning } = useBenchmarkRunner();
  const { allowed } = useAccess();
  const canManage = allowed("transparency.manage");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab: Tab = TABS.find((t) => t.id === params.get("tab"))?.id ?? "dashboard";
  const doc = analyses.find((a) => a.id === params.get("analisi")) ?? analyses[0];
  const go = (patch: { tab?: Tab; analisi?: string }) => {
    const q = new URLSearchParams(params.toString());
    if (patch.tab) q.set("tab", patch.tab);
    if (patch.analisi) q.set("analisi", patch.analisi);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };
  const [failed, setFailed] = useState(false);
  const [roleFilters, setRoleFilters] = useState<RoleFilters>(NO_FILTERS);
  // roles searched by hand (free plan: credits)
  const searches = useBenchmarkSearches(roleSearch);
  const [searching, setSearching] = useState<"search" | "contribute" | null>(null);
  // role title filled in when a catalog role is unlocked
  const [initialRole, setInitialRole] = useState<string>();
  const [added, setAdded] = useState<string>();
  const searched = searches.searches ?? [];
  const examples = searched.filter((s) => s.example);
  const examplesStatus = useExamplesStatus();
  const tabs = TABS.filter((t) => (t.id !== "cercati" || searched.length) && (t.id !== "catalogo" || (roleSearch && canManage)) && (t.id !== "concorrenti" || competitors));

  const people = useMemo(() => (doc ? (CompensationAnalysis.fromSnapshot(doc.snapshot)?.employees ?? []) : []), [doc]);
  const org = useOrg();
  const sector = effectiveSector(scope, org.sector, doc ? sectorOf(doc.id) : undefined);
  // a role uses the equivalent titles stored for it (same figures as on its page)
  const benchOf: BenchOf = (r) => (sector && !uncovered(r.role) ? get(benchmarkKey({ ...r, aliases: familyOf(r.role)?.titles }, scope, sector)) : undefined);
  const allRoles = useMemo(() => rolesOf(people), [people]);
  const { levelOf } = useLeveling();
  const stdOf: StdOf = (r) => levelOf(r).level;
  const aliases = Object.fromEntries(allRoles.map((r) => [r.role, familyOf(r.role)?.titles ?? []]));
  const loading = !!doc && isRunning(doc.id, undefined, aliases);
  const missing = allRoles.filter((r) => !uncovered(r.role) && !benchOf(r));

  // roles without figures for the default scope are filled automatically
  const missingKey = doc && canManage && !loading && !failed && missing.length ? `${doc.id}|${missing.length}|${JSON.stringify(scope)}` : "";
  useEffect(() => {
    if (!missingKey || !doc) return;
    const t = setTimeout(() => void run(doc.id, people, undefined, aliases).then((res) => setFailed(res === "error")), 600);
    return () => clearTimeout(t);
    // the key covers analysis, missing roles and scope
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey]);

  const roleHref = (role: string) => (doc ? `${detailHref}?analysis=${encodeURIComponent(doc.id)}&role=${encodeURIComponent(role)}` : "#");
  const pending = loading || (!!missing.length && canManage && !failed);
  // the company's credits (free plan), shown to staff too (their searches don't spend them)
  // while the credits load the bar is already shown (role search runs with credits), the count waits
  const creditsShown = !!searches.credits || searches.creditsLoading;
  const ghostCls = "flex items-center gap-1.5 rounded-lg border border-[#dfe3ea] bg-white px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-brand hover:bg-brand-soft";
  // top right: credits left, earn credits, use credits (free plan); a plain search elsewhere
  const searchButtons = roleSearch && canManage && (
    <div className="flex flex-wrap items-center gap-2">
      {searches.creditsLoading && <span className="h-[30px] w-[92px] animate-pulse rounded-full bg-amber-50" />}
      {searches.credits && (
        <Tooltip
          label={
            searches.credits.unlimited
              ? tr("Crediti dell'azienda. Come staff Spark le tue ricerche non li consumano.")
              : tr("1 credito = 1 benchmark. Guadagni 1 credito per ogni ruolo di cui inserisci i dati.")
          }
        >
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold tabular-nums ${searches.out ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
            <Coins className="h-3.5 w-3.5" />
            {tr("{0} crediti", [searches.credits.left])}
          </span>
        </Tooltip>
      )}
      {creditsShown && (
        <button type="button" onClick={() => setSearching("contribute")} className={ghostCls}>
          <Gift className="h-3.5 w-3.5" /> {tr("Guadagna crediti")}
        </button>
      )}
      <button
        type="button"
        onClick={() => setSearching("search")}
        className={creditsShown ? "btn-gradient flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-white" : ghostCls}
      >
        <Search className="h-3.5 w-3.5" />
        {creditsShown ? tr("Usa crediti gratis") : tr("Cerca un ruolo")}
      </button>
    </div>
  );

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[14px] font-semibold">{tr("Benchmarks")}</h1>
        {analyses.length > 1 && doc && (
          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            {tr("Dati")}
            <select
              value={doc.id}
              onChange={(e) => {
                go({ analisi: e.target.value });
                setFailed(false);
              }}
              className={`${selectCls} font-semibold text-ink`}
            >
              {analyses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {new Date(a.createdAt).toLocaleDateString(localeTag())}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {doc && (tab === "dashboard" || tab === "ruoli" || tab === "categorie") && (
            <ExportButton name={`${tr("Benchmarks")} ${doc.name}`} sheets={() => benchmarkSheets(people, benchOf, stdOf, tab === "ruoli" ? roleFilters : NO_FILTERS, scope, searched)} />
          )}
          {searchButtons}
        </div>
      </div>

      {(doc || searched.length > 0 || competitors || (roleSearch && canManage)) && (
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg bg-canvas p-0.5 text-[12.5px] font-semibold">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => go({ tab: t.id })}
              className={`rounded-md px-3 py-1.5 transition-colors ${tab === t.id ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`}
            >
              {tr(t.label)}
            </button>
          ))}
        </div>
      </div>
      )}

      {searching && (
        <BenchmarkSearchModal
          initialRole={searching === "search" ? initialRole : undefined}
          contribute={searching === "contribute"}
          credits={searches.credits}
          limited={searches.limited}
          onSearch={searches.search}
          onClose={() => {
            setSearching(null);
            setInitialRole(undefined);
          }}
          onDone={(s) => {
            setAdded(s.id);
            setInitialRole(undefined);
            router.push(`${searchHref}?id=${encodeURIComponent(s.id)}`);
          }}
        />
      )}

      {tab === "concorrenti" && competitors ? (
        <CompetitorAds />
      ) : tab === "catalogo" && roleSearch && canManage ? (
        <RoleCatalog
          searched={searched}
          href={(s) => `${searchHref}?id=${encodeURIComponent(s.id)}`}
          creditsLeft={searches.credits && !searches.credits.unlimited ? searches.credits.left : undefined}
          onUnlock={(role) => {
            setInitialRole(role);
            setSearching("search");
          }}
        />
      ) : tab === "cercati" && searched.length > 0 ? (
        <BenchmarkSearchList
          filterable
          searches={searched}
          highlight={added}
          href={(s) => `${searchHref}?id=${encodeURIComponent(s.id)}`}
          onRemove={canManage ? (s) => void searches.setSaved(s.id, false) : undefined}
        />
      ) : !doc ? (
        <>
        <div className="card flex flex-col items-center gap-3 px-5 py-12 text-center">
          <div className="text-[13.5px] font-semibold">{tr("Carica i dati per vedere i benchmark delle tue posizioni")}</div>
          {canManage && (
            <Link
              href={uploadHref}
              className="btn-gradient flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-white"
            >
              <Upload className="h-3.5 w-3.5" /> {tr("Carica dati")}
            </Link>
          )}
          {roleSearch && canManage && searches.credits && (
            <button type="button" onClick={() => setSearching("search")} className="text-[12.5px] font-semibold text-brand hover:underline">
              {tr("Oppure cerca subito un ruolo con i crediti gratuiti ({0})", [searches.credits.left])}
            </button>
          )}
        </div>
        {roleSearch && canManage && !examples.length && searches.searches && examplesStatus !== "idle" && (
          <div className="card flex flex-wrap items-center gap-3 px-4 py-3 text-[12.5px] font-semibold">
            {examplesStatus === "preparing" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-brand" /> {tr("Stiamo preparando 5 benchmark per il tuo settore…")}
              </>
            ) : examplesStatus === "nosector" ? (
              allowed("companies.manage") && (
                <label className="flex flex-wrap items-center gap-3">
                  {tr("Scegli il settore per vedere 5 benchmark")}
                  <select
                    value=""
                    onChange={(e) => {
                      examplesComing();
                      org.setSector(e.target.value);
                    }}
                    className={selectCls}
                  >
                    <option value="">{tr("Scegli il settore")}</option>
                    {SECTORS.map((s) => (
                      <option key={s} value={s}>
                        {tr(s)}
                      </option>
                    ))}
                  </select>
                </label>
              )
            ) : (
              <>
                {tr("I benchmark del tuo settore non sono disponibili al momento.")}
                <button type="button" onClick={retryExamples} className="text-brand hover:underline">
                  {tr("Riprova")}
                </button>
              </>
            )}
          </div>
        )}
        {examples.length > 0 && (
          <BenchmarkSearchList searches={examples} href={(s) => `${searchHref}?id=${encodeURIComponent(s.id)}`} onRemove={canManage ? (s) => void searches.setSaved(s.id, false) : undefined} />
        )}
        </>
      ) : (
        <>
          {failed && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">
              <span className="flex-1">{tr("Dati di mercato non disponibili al momento.")}</span>
              <button type="button" onClick={() => setFailed(false)} className="rounded-lg px-2 py-1 underline hover:bg-amber-100">
                {tr("Riprova")}
              </button>
            </div>
          )}
          {tab === "dashboard" ? (
            <Dashboard people={people} benchOf={benchOf} stdOf={stdOf} pending={pending} roleHref={roleHref} />
          ) : tab === "categorie" ? (
            <BenchmarkCategories people={people} scope={scope} />
          ) : (
            <RoleList people={people} benchOf={benchOf} pending={pending} roleHref={roleHref} f={roleFilters} setF={setRoleFilters} searched={searched} searchHref={(s) => `${searchHref}?id=${encodeURIComponent(s.id)}`} />
          )}
        </>
      )}
    </div>
  );
}

/** Company pay against the market: compa-ratio, position in the market range, by CCNL level. */
function Dashboard({ people, benchOf, stdOf, pending, roleHref }: { people: Employee[]; benchOf: BenchOf; stdOf: StdOf; pending: boolean; roleHref: (role: string) => string }) {
  const { roles, rows, covered, cr, below, above, lowest, highest, levels, stdLevels } = marketFigures(people, benchOf, stdOf);

  if (!covered.length && pending) return <div className="card h-56 animate-pulse" aria-label={tr("Caricamento…")} />;

  const kpis = [
    { label: "Compa-ratio medio", value: cr == null ? "–" : num(cr, 2), sub: cr == null ? undefined : tr("{0} rispetto alla mediana", [gap((cr - 1) * 100)]), tone: toneOf(cr == null ? null : cr - 1) },
    { label: "Sotto il Q1 di mercato", value: pct(below, 0), sub: tr("delle persone confrontate") },
    { label: "Sopra il Q3 di mercato", value: pct(above, 0), sub: tr("delle persone confrontate") },
    { label: "Copertura", value: `${covered.length}/${roles.length}`, sub: tr("ruoli · {0} persone", [rows.length]) },
  ];

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="card px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(k.label)}</p>
            <p className={`mt-1 text-[20px] font-extrabold tabular-nums ${k.tone ?? ""}`}>{k.value}</p>
            {k.sub && <p className="text-[12px] text-muted">{k.sub}</p>}
          </div>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {[
          { title: "Ruoli più sotto il mercato", list: lowest },
          { title: "Ruoli più sopra il mercato", list: highest },
        ].map((block) => (
          <div key={block.title} className="card px-4 py-3">
            <p className="text-[13px] font-semibold">{tr(block.title)}</p>
            <ul className="mt-2 space-y-1 text-[12.5px]">
              {block.list.map((r) => (
                <li key={r.role} className="flex items-baseline justify-between gap-3">
                  <Link href={roleHref(r.role)} className="truncate font-semibold text-brand hover:underline">
                    {r.role}
                  </Link>
                  <span className={`shrink-0 font-semibold tabular-nums ${toneOf(r.diff)}`}>{gap(r.diff! * 100)}</span>
                </li>
              ))}
              {!block.list.length && <li className="text-muted">–</li>}
            </ul>
          </div>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {[
          { title: "Per livello standard", head: "Livello standard", list: stdLevels },
          { title: "Per livello CCNL", head: "Livello", list: levels },
        ].map((t) => (
          <div key={t.title} className="card overflow-x-auto">
            <p className="border-b border-line px-4 py-2.5 text-[13px] font-semibold">{tr(t.title)}</p>
            <table className="w-full min-w-[420px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
                  <th className="px-3 py-2.5 pl-4">{tr(t.head)}</th>
                  <th className="px-3 py-2.5 text-right">{tr("Persone")}</th>
                  <th className="px-3 py-2.5 text-right">{tr("Compa-ratio medio")}</th>
                  <th className="px-3 py-2.5 pr-4 text-right">{tr("Sotto il Q1")}</th>
                </tr>
              </thead>
              <tbody>
                {t.list.map((l) => (
                  <tr key={l.label} className="border-b border-line text-[12.5px] last:border-0">
                    <td className="px-3 py-2 pl-4 font-semibold">{l.label}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{l.n}</td>
                    <td className={`px-3 py-2 text-right font-semibold tabular-nums ${toneOf(l.cr == null ? null : l.cr - 1)}`}>{l.cr == null ? "–" : num(l.cr, 2)}</td>
                    <td className="px-3 py-2 pr-4 text-right tabular-nums">{pct(l.below, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Roles against the market, filtered by level, qualification, cost centre, company and text. */
function RoleList({
  people,
  benchOf,
  pending,
  roleHref,
  f,
  setF,
  searched = [],
  searchHref,
}: {
  people: Employee[];
  benchOf: BenchOf;
  pending: boolean;
  roleHref: (role: string) => string;
  f: RoleFilters;
  setF: (f: RoleFilters) => void;
  /** Roles searched by hand (Ruoli cercati): listed after the company's roles, marked "Cercato" (owner 2026-12-16). */
  searched?: BenchmarkSearch[];
  searchHref?: (s: BenchmarkSearch) => string;
}) {
  const options = useMemo(() => {
    const uniq = (get: (e: Employee) => string | null | undefined) =>
      [...new Set(people.map((e) => String(get(e) ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it", { numeric: true }));
    return {
      level: uniq((e) => (e.level == null ? null : LevelTaxonomy.displayLabel(e.level))),
      qualification: uniq((e) => e.qualification),
      cdr: uniq((e) => e.category),
      company: uniq((e) => e.company),
    };
  }, [people]);
  const roles = filteredRoles(people, f);
  // searched roles have no level, qualification, cost centre or company: only the text search applies to them
  const q = f.q.trim().toLowerCase();
  const extra = searchHref && !f.level && !f.qualification && !f.cdr && !f.company ? searched.filter((s) => !q || s.role.toLowerCase().includes(q)) : [];

  const filters: { key: "level" | "qualification" | "cdr" | "company"; label: string; all: string }[] = [
    { key: "level", label: "Livello", all: "Tutti i livelli" },
    { key: "qualification", label: "Qualifica", all: "Tutte le qualifiche" },
    { key: "cdr", label: "Centro di costo", all: "Tutti i centri di costo" },
    { key: "company", label: "Società", all: "Tutte le società" },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            value={f.q}
            onChange={(e) => setF({ ...f, q: e.target.value })}
            placeholder={tr("Cerca ruolo")}
            aria-label={tr("Cerca ruolo")}
            className="w-52 rounded-lg border border-[#dfe3ea] bg-white py-1.5 pl-8 pr-2 text-[12.5px] outline-none focus:border-brand"
          />
        </label>
        {filters
          .filter((x) => options[x.key].length > 1)
          .map((x) => (
            <select key={x.key} aria-label={tr(x.label)} value={f[x.key]} onChange={(e) => setF({ ...f, [x.key]: e.target.value })} className={selectCls}>
              <option value="">{tr(x.all)}</option>
              {options[x.key].map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ))}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
              <th className="px-3 py-2.5 pl-4">{tr("Ruolo")}</th>
              <th className="px-3 py-2.5 text-right">{tr("RAL media azienda")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Mercato (Q1 · mediana · Q3)")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Rispetto alla mediana")}</th>
              <th className="w-[56px] px-3 py-2.5 pr-4" />
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => {
              const none = uncovered(r.role);
              const b = benchOf(r);
              const s = b?.stats ?? null;
              const diff = s && r.avg ? (r.avg - s.median) / s.median : null;
              return (
                <tr key={r.role} className="border-b border-line align-top text-[12.5px] last:border-0 hover:bg-[#f8fafd]">
                  <td className="max-w-[320px] px-3 py-2 pl-4">
                    <Link href={roleHref(r.role)} className="font-semibold hover:text-brand">
                      {r.role}
                    </Link>
                    <p className="text-[11.5px] text-muted">
                      {tr("{0} persone", [r.n])}
                      {r.level && ` · ${r.level}`}
                    </p>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <p className="font-semibold">{eur(r.avg)}</p>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {s ? (
                      <Tooltip label={tr("Minimo {0} · massimo {1}", [eur(s.min), eur(s.max)])}>
                        <span>
                          {eur(s.q1)} · <span className="font-semibold">{eur(s.median)}</span> · {eur(s.q3)}
                        </span>
                      </Tooltip>
                    ) : !none && !b && pending ? (
                      <span className="ml-auto block h-3.5 w-48 animate-pulse rounded bg-canvas" aria-label={tr("Caricamento…")} />
                    ) : none || b ? (
                      <span className="text-[12px] text-muted">{tr("Dati insufficienti per questo ruolo")}</span>
                    ) : (
                      <span className="text-muted">–</span>
                    )}
                  </td>
                  <td className={`px-3 py-2 text-right font-semibold tabular-nums ${toneOf(diff)}`}>{diff == null ? "–" : gap(diff * 100)}</td>
                  <td className="px-3 py-1.5 pr-4 text-right">
                    {!none && (
                      <Tooltip label={tr("Visualizza")}>
                        <Link
                          href={roleHref(r.role)}
                          aria-label={tr("Visualizza {0}", [r.role])}
                          className="grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors hover:bg-brand-soft hover:text-brand"
                        >
                          <Eye className="h-4 w-4" />
                        </Link>
                      </Tooltip>
                    )}
                  </td>
                </tr>
              );
            })}
            {extra.map((x) => {
              const s = x.stats;
              const own = x.own?.pay ?? null;
              const diff = own ? (own - s.median) / s.median : null;
              const href = searchHref!(x);
              return (
                <tr key={`s:${x.id}`} className="border-b border-line align-top text-[12.5px] last:border-0 hover:bg-[#f8fafd]">
                  <td className="max-w-[320px] px-3 py-2 pl-4">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Link href={href} className="font-semibold hover:text-brand">
                        {x.role}
                      </Link>
                      <Badge tone="grey">{tr("Cercato")}</Badge>
                    </span>
                    <p className="text-[11.5px] text-muted">{[x.level, x.sectorAsked, tr(geoLabel(x.scope))].filter(Boolean).join(" · ")}</p>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{own ? <p className="font-semibold">{eur(own)}</p> : <span className="text-muted">–</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <Tooltip label={tr("Minimo {0} · massimo {1}", [eur(s.min), eur(s.max)])}>
                      <span>
                        {eur(s.q1)} · <span className="font-semibold">{eur(s.median)}</span> · {eur(s.q3)}
                      </span>
                    </Tooltip>
                  </td>
                  <td className={`px-3 py-2 text-right font-semibold tabular-nums ${toneOf(diff)}`}>{diff == null ? "–" : gap(diff * 100)}</td>
                  <td className="px-3 py-1.5 pr-4 text-right">
                    <Tooltip label={tr("Visualizza")}>
                      <Link
                        href={href}
                        aria-label={tr("Visualizza {0}", [x.role])}
                        className="grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors hover:bg-brand-soft hover:text-brand"
                      >
                        <Eye className="h-4 w-4" />
                      </Link>
                    </Tooltip>
                  </td>
                </tr>
              );
            })}
            {!roles.length && !extra.length && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[12.5px] text-muted">
                  {tr("Nessun ruolo con questi filtri.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
