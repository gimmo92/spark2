"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import { Check, Download, Pencil, RotateCcw, X } from "lucide-react";
import { Badge, GhostButton, PrimaryButton, Tooltip, localeTag, tr, useAccess, useCore, useOrg, useSettings } from "@spark/core";
import { CompensationAnalysis } from "../lib/analysis/CompensationAnalysis";
import { LevelTaxonomy } from "../lib/analysis/LevelTaxonomy";
import { personPay } from "../lib/analysis/RgaComponents";
import { SalaryMath } from "../lib/analysis/SalaryMath";
import { benchmarkKey, effectiveSector, uncovered } from "../lib/benchmark";
import type { Employee } from "../lib/models/Employee";
import { PAY_LETTER_MIN_PER_GENDER, SALARY_METRICS } from "../lib/models/constants";
import { DEFAULT_BANDS, bandName, roleTitle, rolesOf } from "../lib/roleWeights";
import { aroundMid, costToMinimum, distribution, genderGap, midpointProgression, structureStats, type BandRange } from "../lib/salaryBands";
import { useBenchmarks, usePayAnalyses } from "../store";
import { useBenchmarkRunner } from "./benchmarkRunner";
import { eur, gap, gapTone, num } from "./format";
import { ExpandToggle, GroupPeople, PersonName, type PersonOpener } from "./GroupPeople";
import { PayStripChart } from "./PayStripChart";
import { useEqualValueBands } from "./RoleWeights";
import { downloadBandsExcel } from "./salaryBandsExcel";

type Approach = "ccnl" | "jobgrading" | "mercato";

const APPROACHES: { id: Approach; label: string }[] = [
  { id: "ccnl", label: "Per livello CCNL" },
  { id: "jobgrading", label: "Per fascia di job grading" },
  { id: "mercato", label: "Dal mercato (benchmark per ruolo)" },
];
const ROUNDING = [0, 100, 500, 1000];

/** Company choices for the salary bands (settings doc "salaryBands"). */
interface BandSettings {
  approach: Approach;
  /** Half-width of internal bands around the midpoint, % (min = mid − spread, max = mid + spread). */
  spread: number;
  /** Bands rounded to this many euro (0 = none). */
  round?: number;
  /** Bands edited by hand, by band key (kept over the computed proposal). */
  overrides?: Record<string, BandRange>;
  /** The structure was adopted as the company's official one on this date (yyyy-mm-dd). */
  adoptedAt?: string;
}
const DEFAULTS: BandSettings = { approach: "ccnl", spread: 15, round: 0 };

interface Band extends BandRange {
  key: string;
  label: string;
  sub?: string;
  people: Employee[];
  manual: boolean;
}

const base = (e: Employee) => {
  const v = personPay(e, SALARY_METRICS.base);
  return v != null && v > 0 ? v : null;
};
const median = (people: Employee[]) => {
  const v = people.map(base).filter((x): x is number => x != null);
  return v.length ? SalaryMath.median(v) : null;
};
const nameOf = (e: Employee) => e.name || [e.firstName, e.lastName].filter(Boolean).join(" ") || e.employeeId || tr("Dipendente");

/**
 * Compensation → Salary bands: the company's pay structure. Bands (min · midpoint · max of full-time
 * base pay) are proposed with the approach the company picks (CCNL level or job-grading band: midpoint
 * = the group's median ± a spread, rounded; market: Q1 · median · Q3 of each role's benchmark), can be
 * edited one by one and adopted as the official structure. The page reads the structure (ladder chart,
 * midpoint progression, overlap, position of people in the range, compa-ratio, gender gap, midpoint vs
 * market) and lists who is out of band with the cost of bringing them to the minimum; Excel export.
 */
export function SalaryBandsPage({ uploadHref = "/caricamento-dati", employeeHref = "/trasparenza/dipendente" }: { uploadHref?: string; employeeHref?: string }) {
  const { analyses } = usePayAnalyses();
  const { allowed } = useAccess();
  const canManage = allowed("transparency.manage");
  const [stored, patch] = useSettings<BandSettings>("salaryBands", DEFAULTS);
  const { notify } = useCore();
  const saved: BandSettings = {
    approach: APPROACHES.some((a) => a.id === stored.approach) ? stored.approach : DEFAULTS.approach,
    spread: Math.min(50, Math.max(1, Number(stored.spread) || DEFAULTS.spread)),
    round: ROUNDING.includes(Number(stored.round)) ? Number(stored.round) : 0,
  };
  const overrides = stored.overrides ?? {};
  // approach, spread and rounding are a preview until "Salva approccio"
  const [draft, setDraft] = useState<BandSettings | null>(null);
  const settings = draft ?? saved;
  const dirty = !!draft && (draft.approach !== saved.approach || draft.spread !== saved.spread || draft.round !== saved.round);
  const edit = (p: Partial<BandSettings>) => setDraft({ ...settings, ...p });
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const doc = analyses.find((a) => a.id === params.get("analisi")) ?? analyses[0];
  const people = useMemo(() => (doc ? (CompensationAnalysis.fromSnapshot(doc.snapshot)?.employees ?? []) : []), [doc]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [tab, setTab] = useState<"struttura" | "fuori">("struttura");
  const [outFilter, setOutFilter] = useState<"" | "below" | "above">("");
  const [editing, setEditing] = useState<{ key: string; min: string; mid: string; max: string } | null>(null);

  // job-grading bands and market benchmarks (same figures as their own pages)
  const { bands: gradeBands, bandCount } = useEqualValueBands(people, base);
  const { get, sectorOf, familyOf } = useBenchmarks();
  const { scope } = useBenchmarkRunner();
  const org = useOrg();
  const sector = effectiveSector(scope, org.sector, doc ? sectorOf(doc.id) : undefined);
  const marketOf = useMemo(() => {
    const m = new Map<string, { q1: number; median: number; q3: number }>();
    if (!sector) return m;
    for (const r of rolesOf(people)) {
      const stats = uncovered(r.role) ? undefined : get(benchmarkKey({ ...r, aliases: familyOf(r.role)?.titles }, scope, sector))?.stats;
      if (stats) m.set(r.role, stats);
    }
    return m;
  }, [people, sector, get, familyOf, scope]);

  const step = settings.round ?? 0;
  const around = (mid: number) => aroundMid(mid, settings.spread, step);
  let proposed: (Omit<Band, "manual"> & { proposal: BandRange })[] = [];
  if (settings.approach === "ccnl") {
    const groups = new Map<string, Employee[]>();
    for (const e of people) {
      const k = `${String(e.ccnl ?? "").trim()}|${LevelTaxonomy.normalize(e.level) ?? ""}`;
      groups.set(k, [...(groups.get(k) ?? []), e]);
    }
    proposed = [...groups.entries()].flatMap(([key, list]) => {
      const mid = median(list);
      const first = list[0]!;
      if (mid == null) return [];
      const r = around(mid);
      return [{ key: `ccnl:${key}`, label: LevelTaxonomy.displayLabel(first.level), sub: String(first.ccnl ?? "").trim() || undefined, people: list, ...r, proposal: r }];
    });
  } else if (settings.approach === "jobgrading") {
    proposed = gradeBands.flatMap(({ band, row }) => {
      const mid = median(row.people);
      if (mid == null) return [];
      const r = around(mid);
      return [{ key: bandCount === DEFAULT_BANDS ? `jg:${band}` : `jg${bandCount}:${band}`, label: bandName(band), sub: tr("{0} punti", [row.groupLabel]), people: row.people, ...r, proposal: r }];
    });
  } else {
    proposed = rolesOf(people).flatMap((r) => {
      const s = marketOf.get(r.role);
      if (!s) return [];
      const range = { min: s.q1, mid: s.median, max: s.q3 };
      return [{ key: `mk:${r.role}`, label: r.role, sub: r.level, people: r.people, ...range, proposal: range }];
    });
  }
  const bands: Band[] = proposed
    .map(({ proposal, ...b }) => {
      const o = overrides[b.key];
      void proposal;
      return o ? { ...b, ...o, manual: true } : { ...b, manual: false };
    })
    .sort((a, b) => b.mid - a.mid);

  const opener: PersonOpener = { href: (e) => `${employeeHref}?analisi=${encodeURIComponent(doc?.id ?? "")}&dip=${e.index}` };
  const stats = (b: Band, i: number) => {
    const rows = b.people.map((e) => ({ e, pay: base(e) })).filter((x): x is { e: Employee; pay: number } => x.pay != null);
    const pays = rows.map((r) => r.pay);
    const lower = bands[i + 1];
    // market median of the band's people (internal approaches): mean of their roles' market medians
    const mk = rows.map((r) => marketOf.get(roleTitle(r.e))?.median).filter((x): x is number => x != null);
    const market = settings.approach !== "mercato" && mk.length ? SalaryMath.mean(mk) : null;
    return {
      n: pays.length,
      dist: distribution(pays, b),
      cr: pays.length ? SalaryMath.mean(pays.map((p) => p / b.mid)) : null,
      cost: costToMinimum(rows.map((r) => ({ pay: r.pay, partTimePct: r.e.partTimePct })), b.min),
      gap: genderGap(rows.map((r) => ({ pay: r.pay, gender: String(r.e.gender) })), PAY_LETTER_MIN_PER_GENDER),
      progression: lower ? midpointProgression(lower, b) : null,
      market,
      vsMarket: market ? (b.mid / market - 1) * 100 : null,
    };
  };
  const all = bands.map((b, i) => ({ b, s: stats(b, i) }));
  const totals = all.reduce(
    (t, { s }) => ({ n: t.n + s.n, below: t.below + s.dist.below, above: t.above + s.dist.above, cost: t.cost + s.cost }),
    { n: 0, below: 0, above: 0, cost: 0 },
  );
  const structure = structureStats(bands);
  const crAll = (() => {
    const xs = bands.flatMap((b) => b.people.map(base).filter((x): x is number => x != null).map((p) => p / b.mid));
    return xs.length ? SalaryMath.mean(xs) : null;
  })();

  const outRows = all
    .flatMap(({ b }) =>
      b.people.flatMap((e) => {
        const pay = base(e);
        if (pay == null || (pay >= b.min && pay <= b.max)) return [];
        const side = pay < b.min ? ("below" as const) : ("above" as const);
        const limit = side === "below" ? b.min : b.max;
        const diff = side === "below" ? b.min - pay : pay - b.max;
        return [{ e, b, pay, side, limit, diff, pct: (diff / limit) * 100, cost: side === "below" ? costToMinimum([{ pay, partTimePct: e.partTimePct }], b.min) : 0 }];
      }),
    )
    .sort((a, b) => b.pct - a.pct);
  const outShown = outRows.filter((r) => !outFilter || r.side === outFilter);

  const saveOverride = (key: string, value: BandRange | null) => {
    const next = { ...overrides };
    if (value) next[key] = value;
    else delete next[key];
    patch({ ...stored, overrides: next });
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 flex-1 text-[14px] font-semibold">{tr("Salary bands")}</h1>
        {analyses.length > 1 && doc && (
          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            {tr("Dati")}
            <select
              value={doc.id}
              onChange={(e) => router.replace(`${pathname}?analisi=${encodeURIComponent(e.target.value)}`, { scroll: false })}
              className="rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-[12.5px] font-semibold text-ink outline-none focus:border-brand"
            >
              {analyses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {new Date(a.createdAt).toLocaleDateString(localeTag())}
                </option>
              ))}
            </select>
          </label>
        )}
        {doc && bands.length > 0 && (
          <button
            type="button"
            onClick={() =>
              void downloadBandsExcel(
                `${tr("Salary bands")} - ${doc.name}`,
                all.map(({ b, s }) => ({ label: b.label, sub: b.sub, people: s.n, min: b.min, mid: b.mid, max: b.max, manual: b.manual, progression: s.progression, compa: s.cr, below: s.dist.below, above: s.dist.above, cost: s.cost, gap: s.gap, market: s.vsMarket })),
                outRows.map((r) => ({ name: nameOf(r.e), band: r.b.label, pay: r.pay, limit: r.limit, diff: r.diff, pct: r.pct, cost: r.cost, side: r.side })),
              ).catch(() => notify(tr("Esportazione non riuscita")))
            }
            className="flex items-center gap-1.5 rounded-lg border border-[#dfe3ea] bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:bg-canvas"
          >
            <Download className="h-3.5 w-3.5" /> {tr("Esporta Excel")}
          </button>
        )}
      </div>

      {!doc ? (
        <div className="card px-5 py-10 text-center text-[12.5px] text-muted">
          {tr("Nessun dato caricato.")}{" "}
          {canManage && (
            <Link href={uploadHref} className="font-semibold text-brand hover:underline">
              {tr("Carica il tracciato retributivo")}
            </Link>
          )}
        </div>
      ) : (
        <>
          <div className="card flex flex-wrap items-end gap-3 px-4 py-3">
            <label>
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Approccio")}</span>
              <select disabled={!canManage} value={settings.approach} onChange={(e) => edit({ approach: e.target.value as Approach })} className={selectCls}>
                {APPROACHES.map((a) => (
                  <option key={a.id} value={a.id}>
                    {tr(a.label)}
                  </option>
                ))}
              </select>
            </label>
            {settings.approach !== "mercato" && (
              <>
                <label className="w-[110px]">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Ampiezza ±")}</span>
                  <span className="relative block">
                    <input
                      type="number"
                      min={1}
                      max={50}
                      disabled={!canManage}
                      value={settings.spread}
                      onChange={(e) => edit({ spread: Math.min(50, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
                      className="w-full rounded-lg border border-[#dfe3ea] bg-white py-1.5 pl-2 pr-6 text-[12.5px] tabular-nums outline-none focus:border-brand disabled:bg-canvas"
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11.5px] text-muted">%</span>
                  </span>
                </label>
                <label>
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Arrotonda a")}</span>
                  <select disabled={!canManage} value={step} onChange={(e) => edit({ round: Number(e.target.value) })} className={selectCls}>
                    {ROUNDING.map((r) => (
                      <option key={r} value={r}>
                        {r ? eur(r) : tr("Nessun arrotondamento")}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {canManage && dirty ? (
              <div className="flex items-center gap-2">
                <GhostButton onClick={() => setDraft(null)}>{tr("Annulla")}</GhostButton>
                <PrimaryButton
                  onClick={() => {
                    patch({ ...stored, ...settings, adoptedAt: "" });
                    setDraft(null);
                    notify(tr("Approccio salvato"));
                  }}
                >
                  {tr("Salva approccio")}
                </PrimaryButton>
              </div>
            ) : stored.adoptedAt ? (
              <Badge tone="green">{tr("Struttura adottata il {0}", [new Date(stored.adoptedAt).toLocaleDateString(localeTag())])}</Badge>
            ) : (
              <Badge tone="navy">{tr("Approccio salvato")}</Badge>
            )}
            {canManage && !dirty && bands.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  patch({ ...stored, adoptedAt: new Date().toISOString().slice(0, 10) });
                  notify(tr("Struttura adottata"));
                }}
                className="ml-auto rounded-lg border border-brand/40 px-3 py-1.5 text-[12.5px] font-semibold text-brand hover:bg-brand-soft"
              >
                {stored.adoptedAt ? tr("Aggiorna data di adozione") : tr("Adotta come struttura ufficiale")}
              </button>
            )}
          </div>

          {!bands.length ? (
            <div className="card px-5 py-10 text-center text-[12.5px] text-muted">
              {settings.approach === "mercato" ? tr("Nessun benchmark di mercato ancora disponibile per questi dati: apri Benchmarks per prepararli.") : tr("Nessuna fascia: mancano i dati necessari.")}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
                <Tile label="Fasce" value={String(bands.length)} hint={structure.progression != null ? tr("Progressione media {0}%", [num(structure.progression)]) : undefined} />
                <Tile label="Nelle fasce" value={totals.n ? `${num(((totals.n - totals.below - totals.above) / totals.n) * 100, 0)}%` : "–"} hint={tr("{0} persone", [totals.n - totals.below - totals.above])} />
                <Tile label="Sotto il minimo" value={String(totals.below)} hint={totals.cost ? tr("Adeguamento {0}/anno", [eur(totals.cost)]) : undefined} tone={totals.below ? "text-red-600" : undefined} />
                <Tile label="Sopra il massimo" value={String(totals.above)} tone={totals.above ? "text-amber-700" : undefined} />
                <Tile label="Compa-ratio medio" value={crAll == null ? "–" : num(crAll, 2)} hint={structure.overlap != null ? tr("Sovrapposizione media {0}%", [num(structure.overlap, 0)]) : undefined} />
              </div>

              <div className="inline-flex rounded-lg bg-white p-1 shadow-[0_1px_2px_rgb(16_24_40/0.06)]" role="tablist">
                {(
                  [
                    ["struttura", tr("Struttura")],
                    ["fuori", tr("Fuori fascia ({0})", [outRows.length])],
                  ] as const
                ).map(([v, label]) => (
                  <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)} className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold ${tab === v ? "bg-brand text-white" : "text-muted hover:text-ink"}`}>
                    {label}
                  </button>
                ))}
              </div>

              {tab === "struttura" ? (
                <>
                  <BandLadder bands={all.map(({ b, s }) => ({ b, market: s.market }))} />
                  <div className="card overflow-x-auto">
                    <table className="w-full min-w-[1060px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
                          <th className="px-3 py-2.5 pl-4">{tr("Fascia")}</th>
                          <th className="px-3 py-2.5 text-right">{tr("Persone")}</th>
                          <th className="px-3 py-2.5 text-right">{tr("Minimo")}</th>
                          <th className="px-3 py-2.5 text-right">{tr("Punto medio")}</th>
                          <th className="px-3 py-2.5 text-right">{tr("Massimo")}</th>
                          <th className="px-3 py-2.5">{tr("Posizione nella fascia")}</th>
                          <th className="px-3 py-2.5 text-right">{tr("Compa-ratio")}</th>
                          <th className="px-3 py-2.5 text-right">{tr("Gap M/F")}</th>
                          {settings.approach !== "mercato" && <th className="px-3 py-2.5 text-right">{tr("Vs mercato")}</th>}
                          <th className="w-[76px] px-3 py-2.5 pr-4" />
                        </tr>
                      </thead>
                      <tbody>
                        {all.map(({ b, s }) => {
                          const ed = editing?.key === b.key ? editing : null;
                          const cols = settings.approach !== "mercato" ? 10 : 9;
                          return (
                            <Fragment key={b.key}>
                              <tr className="border-b border-line text-[12.5px] last:border-0 hover:bg-[#f8fafd]">
                                <td className="px-3 py-2 pl-3">
                                  <ExpandToggle open={!!open[b.key]} label={b.label} onClick={() => setOpen((o) => ({ ...o, [b.key]: !o[b.key] }))} />
                                  <span className="font-semibold">{b.label}</span>
                                  {b.manual && <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700">{tr("Manuale")}</span>}
                                  {b.sub && <span className="block pl-6 text-[11.5px] text-muted">{b.sub}</span>}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">{s.n}</td>
                                {ed ? (
                                  (["min", "mid", "max"] as const).map((k) => (
                                    <td key={k} className="px-1.5 py-1 text-right">
                                      <input
                                        type="number"
                                        aria-label={tr(k === "min" ? "Minimo" : k === "mid" ? "Punto medio" : "Massimo")}
                                        value={ed[k]}
                                        onChange={(e) => setEditing({ ...ed, [k]: e.target.value })}
                                        className="w-[96px] rounded-md border border-[#dfe3ea] px-1.5 py-1 text-right text-[12.5px] tabular-nums outline-none focus:border-brand"
                                      />
                                    </td>
                                  ))
                                ) : (
                                  <>
                                    <td className="px-3 py-2 text-right tabular-nums">{eur(b.min)}</td>
                                    <td className="px-3 py-2 text-right tabular-nums">
                                      <span className="font-semibold">{eur(b.mid)}</span>
                                      {s.progression != null && <span className="block text-[11px] text-muted">{tr("+{0}% sulla fascia sotto", [num(s.progression)])}</span>}
                                    </td>
                                    <td className="px-3 py-2 text-right tabular-nums">{eur(b.max)}</td>
                                  </>
                                )}
                                <td className="px-3 py-2">
                                  <DistributionBar dist={s.dist} />
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">{s.cr == null ? "–" : num(s.cr, 2)}</td>
                                <td className={`px-3 py-2 text-right tabular-nums ${s.gap == null ? "text-muted" : gapTone(s.gap)}`}>{s.gap == null ? "n/d" : gap(s.gap)}</td>
                                {settings.approach !== "mercato" && (
                                  <td className={`px-3 py-2 text-right tabular-nums ${s.vsMarket == null ? "text-muted" : s.vsMarket < -5 ? "text-red-600" : s.vsMarket > 5 ? "text-amber-700" : ""}`}>
                                    {s.vsMarket == null ? "–" : gap(s.vsMarket)}
                                  </td>
                                )}
                                <td className="px-3 py-1 pr-4 text-right">
                                  {canManage &&
                                    (ed ? (
                                      <span className="inline-flex">
                                        <IconBtn
                                          label="Salva"
                                          onClick={() => {
                                            const v = { min: Number(ed.min), mid: Number(ed.mid), max: Number(ed.max) };
                                            if (!(v.min > 0 && v.min <= v.mid && v.mid <= v.max)) return notify(tr("Controlla i valori: minimo ≤ punto medio ≤ massimo"));
                                            saveOverride(b.key, v);
                                            setEditing(null);
                                          }}
                                        >
                                          <Check className="h-4 w-4" />
                                        </IconBtn>
                                        <IconBtn label="Annulla" onClick={() => setEditing(null)}>
                                          <X className="h-4 w-4" />
                                        </IconBtn>
                                      </span>
                                    ) : (
                                      <span className="inline-flex">
                                        <IconBtn label="Modifica fascia" onClick={() => setEditing({ key: b.key, min: String(Math.round(b.min)), mid: String(Math.round(b.mid)), max: String(Math.round(b.max)) })}>
                                          <Pencil className="h-4 w-4" />
                                        </IconBtn>
                                        {b.manual && (
                                          <IconBtn label="Ripristina la proposta" onClick={() => saveOverride(b.key, null)}>
                                            <RotateCcw className="h-4 w-4" />
                                          </IconBtn>
                                        )}
                                      </span>
                                    ))}
                                </td>
                              </tr>
                              {open[b.key] && (
                                <tr className="border-b border-line">
                                  <td colSpan={cols} className="p-0">
                                    <div className="bg-[#fafbfd] px-4 pt-3">
                                      <PayStripChart
                                        ariaLabel={tr("Retribuzioni rispetto alla fascia")}
                                        points={b.people
                                          .map((e) => ({ e, v: base(e) }))
                                          .filter((x): x is { e: Employee; v: number } => x.v != null && (x.e.gender === "M" || x.e.gender === "F"))
                                          .map(({ e, v }) => ({ key: e.index, value: v, gender: e.gender as "M" | "F", label: nameOf(e) }))}
                                        band={{ from: b.min, to: b.max, label: tr("Fascia retributiva") }}
                                        lines={[{ value: b.mid, label: tr("Punto medio") }, ...(s.market ? [{ value: s.market, label: tr("Mediana di mercato") }] : [])]}
                                      />
                                      {s.cost > 0 && <p className="pb-2 text-[12px] text-muted">{tr("Adeguare al minimo chi è sotto costa {0} l'anno.", [eur(s.cost)])}</p>}
                                    </div>
                                    <GroupPeople people={b.people} opener={opener} />
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="card overflow-x-auto">
                  <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
                    {(
                      [
                        ["", tr("Tutti")],
                        ["below", tr("Sotto il minimo")],
                        ["above", tr("Sopra il massimo")],
                      ] as const
                    ).map(([v, l]) => (
                      <button key={v} type="button" onClick={() => setOutFilter(v)} className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${outFilter === v ? "bg-brand-soft text-brand" : "text-muted hover:text-ink"}`}>
                        {l}
                      </button>
                    ))}
                    {outFilter !== "above" && totals.cost > 0 && (
                      <span className="ml-auto text-[12.5px] text-muted">
                        {tr("Costo annuo di adeguamento al minimo")}: <span className="font-semibold text-ink">{eur(totals.cost)}</span>
                      </span>
                    )}
                  </div>
                  {!outShown.length ? (
                    <p className="px-4 py-10 text-center text-[12.5px] text-muted">{tr("Nessuna persona fuori fascia.")}</p>
                  ) : (
                    <table className="w-full min-w-[820px] border-collapse text-left text-[12.5px]">
                      <thead>
                        <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
                          <th className="px-3 py-2.5 pl-4">{tr("Dipendente")}</th>
                          <th className="px-3 py-2.5">{tr("Fascia")}</th>
                          <th className="px-3 py-2.5 text-right">{tr("Retribuzione base FTE")}</th>
                          <th className="px-3 py-2.5 text-right">{tr("Limite della fascia")}</th>
                          <th className="px-3 py-2.5 text-right">{tr("Differenza")}</th>
                          <th className="px-3 py-2.5 pr-4 text-right">{tr("Costo annuo")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {outShown.map((r) => (
                          <tr key={`${r.b.key}:${r.e.index}`} className="border-b border-line last:border-0 hover:bg-[#f8fafd]">
                            <td className="px-3 py-2 pl-4">
                              <PersonName person={r.e} opener={opener} />
                              <span className="block text-[11.5px] text-muted">{roleTitle(r.e)}</span>
                            </td>
                            <td className="px-3 py-2">{r.b.label}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{eur(r.pay)}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-muted">
                              {eur(r.limit)} <span className="text-[11px]">{r.side === "below" ? tr("min") : tr("max")}</span>
                            </td>
                            <td className={`px-3 py-2 text-right font-semibold tabular-nums ${r.side === "below" ? "text-red-600" : "text-amber-700"}`}>
                              {r.side === "below" ? "−" : "+"}
                              {eur(r.diff)} <span className="text-[11px] font-normal">({num(r.pct)}%)</span>
                            </td>
                            <td className="px-3 py-2 pr-4 text-right tabular-nums">{r.side === "below" ? eur(r.cost) : "–"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

const selectCls = "rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-[12.5px] font-semibold outline-none focus:border-brand disabled:bg-canvas";

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="card px-3.5 py-2.5">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(label)}</p>
      <p className={`text-[18px] font-semibold tabular-nums ${tone ?? ""}`}>{value}</p>
      {hint && <p className="text-[11.5px] text-muted">{hint}</p>}
    </div>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip label={tr(label)}>
      <button type="button" aria-label={tr(label)} onClick={onClick} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink">
        {children}
      </button>
    </Tooltip>
  );
}

const QUARTERS: { k: "below" | 0 | 1 | 2 | 3 | "above"; label: string; cls: string }[] = [
  { k: "below", label: "Sotto il minimo", cls: "bg-red-500" },
  { k: 0, label: "1° quartile", cls: "bg-[#bcd6f7]" },
  { k: 1, label: "2° quartile", cls: "bg-[#7fb0ee]" },
  { k: 2, label: "3° quartile", cls: "bg-[#3f87e4]" },
  { k: 3, label: "4° quartile", cls: "bg-[#1a5fc0]" },
  { k: "above", label: "Sopra il massimo", cls: "bg-amber-500" },
];

/** People per position in the band: below, the four quarters of the range, above. */
function DistributionBar({ dist }: { dist: Record<"below" | 0 | 1 | 2 | 3 | "above", number> }) {
  const total = QUARTERS.reduce((s, q) => s + dist[q.k], 0);
  if (!total) return <span className="text-muted">–</span>;
  return (
    <Tooltip label={QUARTERS.filter((q) => dist[q.k]).map((q) => `${tr(q.label)}: ${dist[q.k]}`).join(" · ")}>
      <span className="flex h-2.5 w-[150px] gap-[2px] overflow-hidden rounded-full">
        {QUARTERS.filter((q) => dist[q.k]).map((q) => (
          <span key={String(q.k)} className={q.cls} style={{ width: `${(dist[q.k] / total) * 100}%` }} />
        ))}
      </span>
    </Tooltip>
  );
}

/** The structure at a glance: one row per band (range, midpoint, market median), people as dots. */
function BandLadder({ bands }: { bands: { b: Band; market: number | null }[] }) {
  const values = bands.flatMap(({ b, market }) => [b.min, b.max, ...(market ? [market] : []), ...b.people.map(base).filter((x): x is number => x != null)]);
  const lo = Math.min(...values) * 0.97;
  const hi = Math.max(...values) * 1.03;
  const x = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const hasMarket = bands.some((b) => b.market);
  return (
    <div className="card px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-5 rounded-sm bg-brand/20" /> {tr("Fascia")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-[2px] bg-brand" /> {tr("Punto medio")}
        </span>
        {hasMarket && (
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rotate-45 bg-ink" /> {tr("Mediana di mercato")}
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#5b6476]" /> {tr("Persona")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-red-500" /> {tr("Sotto il minimo")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-500" /> {tr("Sopra il massimo")}
        </span>
      </div>
      <div className="max-h-[420px] overflow-y-auto">
        {bands.map(({ b, market }) => (
          <div key={b.key} className="flex items-center gap-3 py-[3px]">
            <span className="w-[180px] shrink-0 truncate text-right text-[12px] font-semibold" title={b.sub ? `${b.label} · ${b.sub}` : b.label}>
              {b.label}
            </span>
            <div className="relative h-[18px] flex-1">
              <span className="absolute inset-y-[3px] rounded-[4px] bg-brand/15" style={{ left: `${x(b.min)}%`, width: `${x(b.max) - x(b.min)}%` }} />
              <span className="absolute inset-y-0 w-[2px] bg-brand" style={{ left: `${x(b.mid)}%` }} />
              {market && <span className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-ink" style={{ left: `${x(market)}%` }} title={`${tr("Mediana di mercato")}: ${eur(market)}`} />}
              {b.people.map((e) => {
                const v = base(e);
                if (v == null) return null;
                const cls = v < b.min ? "bg-red-500" : v > b.max ? "bg-amber-500" : "bg-[#5b6476]/70";
                return <span key={e.index} className={`absolute top-1/2 h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-white ${cls}`} style={{ left: `${x(v)}%` }} title={`${nameOf(e)}: ${eur(v)}`} />;
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-3">
        <span className="w-[180px] shrink-0" />
        <div className="relative h-4 flex-1 border-t border-line">
          {ticks.map((t, i) => (
            <span key={i} className="absolute top-0.5 -translate-x-1/2 text-[10.5px] tabular-nums text-muted" style={{ left: `${x(t)}%` }}>
              {num(t / 1000, 0)}k
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
