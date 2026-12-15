"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarRange, Clock, Layers, Plus, Search, Users } from "lucide-react";
import { ExportButton, FilterMenu, PrimaryButton, Switch, Tooltip, inputCls, tr, type ExcelSheet } from "@spark/core";
import { HEALTH_LABEL, KR_LABEL, LEVELS, LEVEL_LABEL, currentCycle, expectedProgress, healthOf, isStale, krProgress, newOkr, okrProgress, okrStats, type Okr } from "../lib/okr";
import { sampleOkrs } from "../lib/sample";
import { useOkrs } from "../store";
import { OkrEditor } from "./OkrEditor";
import { OkrTreeView } from "./OkrTreeView";
import { HealthPill, Progress, Tabs, Tile, cycleLabel, pct, td, th } from "./parts";

type View = "elenco" | "albero" | "andamento";
const href = (id: string) => `/okr/dettaglio?id=${encodeURIComponent(id)}`;

/** OKR: the list of objectives, their alignment as a tree, how they are going. */
export function OkrPage() {
  const t = useOkrs();
  const router = useRouter();
  // the tree first (owner 2026-12-15)
  const [view, setView] = useState<View>("albero");
  const [cycle, setCycle] = useState(currentCycle());
  const [level, setLevel] = useState("");
  const [team, setTeam] = useState("");
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Okr | null>(null);
  if (!t.hydrated) return <div className="card h-40 animate-pulse" />;

  const cycles = [...new Set([currentCycle(), ...t.okrs.map((o) => o.cycle)])].sort().reverse();
  const teams = [...new Set(t.okrs.map((o) => o.team).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "it"));
  const list = t.okrs
    .filter((o) => (!cycle || o.cycle === cycle) && (!level || o.level === level) && (!team || o.team === team) && (!mine || o.ownerId === t.me?.id))
    .filter((o) => !q || `${o.title} ${t.ownerName(o)}`.toLowerCase().includes(q.toLowerCase()));
  const stats = okrStats(list);
  const filter = "h-3.5 w-3.5 text-[#7d8698]";

  /** Excel: the filtered objectives with their key results, the tiles and the Andamento breakdowns. */
  const exportSheets = (): ExcelSheet[] => {
    const rows = sortList(list);
    const titleOf = new Map(t.okrs.map((o) => [o.id, o.title]));
    const levelOf = (o: Okr) => tr(LEVEL_LABEL[o.level]);
    const status = (o: Okr) => (o.closed ? tr("Chiuso") : tr(HEALTH_LABEL[healthOf(o)]));
    const value = (k: Okr["keyResults"][number], v: number) => (k.kind === "si_no" ? (v ? tr("Sì") : tr("No")) : v);
    const trend = trendData(list);
    const groups = (name: string, first: string, gs: { name: string; items: Okr[] }[]): ExcelSheet => ({
      name: tr(name),
      columns: [{ header: tr(first), width: 24 }, { header: tr("Obiettivi"), kind: "number" }, { header: tr("Progresso medio"), kind: "percent" }],
      rows: gs.map((g) => [g.name, g.items.length, okrStats(g.items).progress]),
    });
    return [
      {
        name: tr("Riepilogo"),
        columns: [{ header: tr("Indicatore"), width: 28 }, { header: tr("Valore"), width: 24 }],
        rows: [
          [tr("Ciclo"), cycle ? cycleLabel(cycle) : tr("Tutti")],
          [tr("Livello"), level ? tr(LEVEL_LABEL[level as Okr["level"]]) : tr("Tutti")],
          [tr("Team"), team || tr("Tutti")],
          [tr("Obiettivi"), stats.n],
          [tr("Progresso medio (%)"), Math.round(stats.progress)],
          [tr("In linea"), stats.in_linea + stats.completato],
          [tr("A rischio"), stats.a_rischio],
          [tr("In ritardo"), stats.in_ritardo],
          [tr("Da aggiornare"), stats.stale],
        ],
      },
      {
        name: tr("Obiettivi"),
        columns: [
          { header: tr("Obiettivo"), width: 40 },
          { header: tr("Livello") },
          { header: tr("Team"), width: 18 },
          { header: tr("Owner"), width: 22 },
          { header: tr("Ciclo"), width: 18 },
          { header: tr("Contribuisce a"), width: 32 },
          { header: tr("Progresso"), kind: "percent" },
          { header: tr("Atteso"), kind: "percent" },
          { header: tr("Stato") },
          { header: tr("Da aggiornare") },
          { header: tr("Key result"), kind: "number" },
        ],
        rows: rows.map((o) => [
          o.title,
          levelOf(o),
          o.team ?? "",
          t.ownerName(o),
          cycleLabel(o.cycle),
          o.parentId ? titleOf.get(o.parentId) ?? "" : "",
          okrProgress(o),
          o.closed ? null : expectedProgress(o.cycle),
          status(o),
          isStale(o) ? tr("Sì") : tr("No"),
          o.keyResults.length,
        ]),
      },
      {
        name: tr("Key result"),
        columns: [
          { header: tr("Obiettivo"), width: 36 },
          { header: tr("Livello") },
          { header: tr("Team"), width: 18 },
          { header: tr("Owner"), width: 22 },
          { header: tr("Ciclo"), width: 18 },
          { header: tr("Key result"), width: 36 },
          { header: tr("Tipo"), width: 14 },
          { header: tr("Peso"), kind: "decimal" },
          { header: tr("Partenza"), kind: "decimal" },
          { header: tr("Target"), kind: "decimal" },
          { header: tr("Attuale"), kind: "decimal" },
          { header: tr("Progresso"), kind: "percent" },
        ],
        rows: rows.flatMap((o) =>
          o.keyResults.map((k) => [o.title, levelOf(o), o.team ?? "", t.ownerName(o), cycleLabel(o.cycle), k.title, tr(KR_LABEL[k.kind]), k.weight, value(k, k.start), value(k, k.target), value(k, k.current), krProgress(k)]),
        ),
      },
      groups("Progresso per livello", "Livello", trend.byLevel),
      groups("Progresso per team", "Team", trend.byTeam),
      {
        name: tr("Da seguire"),
        columns: [{ header: tr("Obiettivo"), width: 40 }, { header: tr("Owner"), width: 22 }, { header: tr("Progresso"), kind: "percent" }, { header: tr("Atteso"), kind: "percent" }, { header: tr("Stato") }, { header: tr("Da aggiornare") }],
        rows: trend.worry.map((o) => [o.title, t.ownerName(o), okrProgress(o), expectedProgress(o.cycle), status(o), isStale(o) ? tr("Sì") : tr("No")]),
      },
    ];
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{tr("OKR")}</h1>
        <Tabs
          value={view}
          onChange={setView}
          options={[
            { value: "albero", label: "Albero" },
            { value: "elenco", label: "Elenco" },
            { value: "andamento", label: "Andamento" },
          ]}
        />
        {t.owners.length > 0 && (
          <PrimaryButton onClick={() => setEditing(newOkr({ level: t.canManage ? "azienda" : "persona", ownerId: t.me?.id ?? "" }))} className="ml-auto flex items-center gap-1.5">
            <Plus className="h-3.5 w-3.5" strokeWidth={3} /> {tr("Nuovo OKR")}
          </PrimaryButton>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-6">
        <Tile label="Obiettivi" value={stats.n} />
        <Tile label="Progresso medio" value={pct(stats.progress)} />
        <Tile label="In linea" value={stats.in_linea + stats.completato} tone="green" />
        <Tile label="A rischio" value={stats.a_rischio} tone={stats.a_rischio ? "amber" : undefined} />
        <Tile label="In ritardo" value={stats.in_ritardo} tone={stats.in_ritardo ? "red" : undefined} />
        <Tile label="Da aggiornare" value={stats.stale} tone={stats.stale ? "amber" : undefined} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input className={`${inputCls} !w-[220px] pl-8`} placeholder={tr("Cerca OKR…")} value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
        <FilterMenu icon={<CalendarRange className={filter} />} label={tr("Ciclo")} activeLabel={tr("Ciclo")} value={cycle} onChange={setCycle} options={cycles.map((c) => ({ value: c, label: cycleLabel(c) }))} />
        <FilterMenu icon={<Layers className={filter} />} label={tr("Livello")} activeLabel={tr("Livello")} value={level} onChange={setLevel} options={LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l] }))} />
        <FilterMenu icon={<Users className={filter} />} label={tr("Team")} activeLabel={tr("Team")} value={team} onChange={setTeam} options={teams.map((x) => ({ value: x, label: x }))} />
        {t.me && (
          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            <Switch checked={mine} onChange={setMine} label="Solo i miei" /> {tr("Solo i miei")}
          </label>
        )}
        {list.length > 0 && <ExportButton name={tr("OKR")} sheets={exportSheets} className="ml-auto" />}
      </div>

      {!list.length ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">
          {t.okrs.length ? tr("Nessun OKR con questi filtri") : tr("Nessun OKR")}
          {!t.okrs.length && t.canManage && (
            <button
              type="button"
              onClick={() => {
                t.save(sampleOkrs(t.users));
                t.notify(tr("Dati di esempio caricati"));
              }}
              className="mx-auto mt-3 block text-[12.5px] font-semibold text-brand hover:underline"
            >
              {tr("Carica dati di esempio")}
            </button>
          )}
        </div>
      ) : view === "elenco" ? (
        <List list={list} />
      ) : view === "albero" ? (
        <OkrTreeView list={list} />
      ) : (
        <Trend list={list} />
      )}

      {editing && <OkrEditor okr={editing} onClose={() => setEditing(null)} onSaved={(o) => router.push(href(o.id))} />}
    </div>
  );
}

function Stale({ okr }: { okr: Okr }) {
  if (!isStale(okr)) return null;
  return (
    <Tooltip label={tr("Nessun aggiornamento da più di 2 settimane")}>
      <Clock className="h-3.5 w-3.5 text-amber-600" aria-label={tr("Da aggiornare")} />
    </Tooltip>
  );
}

/** Open first, then by level and title (the order of the Elenco table). */
const sortList = (list: Okr[]) => [...list].sort((a, b) => Number(!!a.closed) - Number(!!b.closed) || LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.title.localeCompare(b.title, "it"));

/** Andamento: progress per level and team, and the open objectives late, at risk or not updated (most behind first). */
function trendData(list: Okr[]) {
  const teams = [...new Set(list.map((o) => o.team).filter((x): x is string => !!x))];
  const byTeam = teams.map((name) => ({ name, items: list.filter((o) => o.team === name) })).sort((a, b) => okrStats(b.items).progress - okrStats(a.items).progress);
  const byLevel = LEVELS.map((l) => ({ name: tr(LEVEL_LABEL[l]), items: list.filter((o) => o.level === l) })).filter((g) => g.items.length);
  const lag = (o: Okr) => okrProgress(o) - expectedProgress(o.cycle);
  const worry = list.filter((o) => !o.closed && (["in_ritardo", "a_rischio"].includes(healthOf(o)) || isStale(o))).sort((a, b) => lag(a) - lag(b));
  return { byTeam, byLevel, worry };
}

function List({ list }: { list: Okr[] }) {
  const t = useOkrs();
  const rows = sortList(list);
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[860px] text-[13px]">
        <thead>
          <tr className="border-b border-line">
            <th className={`${th} pl-4`}>{tr("Obiettivo")}</th>
            <th className={th}>{tr("Livello")}</th>
            <th className={th}>{tr("Owner")}</th>
            <th className={th}>{tr("Ciclo")}</th>
            <th className={`${th} w-[190px]`}>{tr("Progresso")}</th>
            <th className={th}>{tr("Stato")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id} className={`border-b border-line last:border-0 ${o.closed ? "opacity-60" : ""}`}>
              <td className={`${td} pl-4`}>
                <span className="flex items-center gap-1.5">
                  <Link href={href(o.id)} className="font-semibold hover:text-brand">
                    {o.title}
                  </Link>
                  <Stale okr={o} />
                </span>
                <span className="text-[12px] text-muted">{tr("{0} key result", [o.keyResults.length])}</span>
              </td>
              <td className={`${td} text-muted`}>{o.level === "team" ? o.team : tr(LEVEL_LABEL[o.level])}</td>
              <td className={td}>{t.ownerName(o)}</td>
              <td className={`${td} whitespace-nowrap text-muted`}>{cycleLabel(o.cycle)}</td>
              <td className={td}>
                <Progress value={okrProgress(o)} health={healthOf(o)} expected={o.closed ? undefined : expectedProgress(o.cycle)} />
              </td>
              <td className={td}>{o.closed ? <span className="text-[12px] text-muted">{tr("Chiuso")}</span> : <HealthPill health={healthOf(o)} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({ title, rows }: { title: string; rows: { name: string; items: Okr[] }[] }) {
  return (
    <section className="card px-4 py-3">
      <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">{tr(title)}</h2>
      <div className="space-y-2">
        {rows.map((g) => (
          <div key={g.name} className="flex items-center gap-3 text-[13px]">
            <span className="w-36 shrink-0 truncate">{g.name}</span>
            <span className="w-8 shrink-0 text-right tabular-nums text-muted">{g.items.length}</span>
            <Progress value={okrStats(g.items).progress} className="min-w-0 flex-1" />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Progress per level and team, and the objectives that need attention. */
function Trend({ list }: { list: Okr[] }) {
  const t = useOkrs();
  const { byTeam, byLevel, worry } = trendData(list);
  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      <div className="space-y-3">
        <Bars title="Progresso per livello" rows={byLevel} />
        {byTeam.length > 0 && <Bars title="Progresso per team" rows={byTeam} />}
      </div>
      <section className="card px-4 py-3">
        <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Da seguire")}</h2>
        {!worry.length ? (
          <p className="text-[13px] text-muted">{tr("Tutto in linea")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {worry.slice(0, 12).map((o) => (
              <li key={o.id} className="flex items-center gap-2 py-1.5">
                <span className="min-w-0 flex-1">
                  <Link href={href(o.id)} className="block truncate text-[13px] font-semibold hover:text-brand">
                    {o.title}
                  </Link>
                  <span className="text-[11.5px] text-muted">{t.ownerName(o)}</span>
                </span>
                <Stale okr={o} />
                <span className="text-[12.5px] tabular-nums">{pct(okrProgress(o))}</span>
                <HealthPill health={healthOf(o)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
