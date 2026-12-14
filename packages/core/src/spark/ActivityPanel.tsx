"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Loader2, RefreshCw } from "lucide-react";
import { Switch, Tooltip, inputCls } from "../ui/ui";
import { localeTag, tr } from "../i18n/i18n";
import { ACTION_LABELS, COLLECTION_LABELS, type ActivityDTO } from "./activity";
import { ExportButton } from "../export/ExportButton";
import type { ExcelSheet } from "../export/excel";

type Event = ActivityDTO["events"][number];

const PERIODS = [7, 30, 90];
const ACCESS = new Set(["login", "visit"]);
/** Accessi = days on which a person opened the app or logged in (a login and a visit of the same day count once). */
const accesses = (list: Event[]) => new Set(list.filter((e) => ACCESS.has(e.action)).map((e) => `${e.email.toLowerCase()}|${e.at.slice(0, 10)}`)).size;
const actionsOf = (list: Event[]) => list.filter((e) => !ACCESS.has(e.action));
const PAGE = 100;

const when = (iso: string) => new Date(iso).toLocaleString(localeTag(), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/** What an event says, in words: "Dati retributivi: 1 nuovo (Paghe 2025)", "Ricerca benchmark · Project Manager". */
function what(e: Event) {
  if (e.action === "data") {
    const parts = [
      e.created ? tr("{0} nuovi", [e.created]) : "",
      e.updated ? tr("{0} modificati", [e.updated]) : "",
      e.deleted ? tr("{0} eliminati", [e.deleted]) : "",
    ].filter(Boolean);
    const c = e.collection ?? "";
    return { label: tr(COLLECTION_LABELS[c] ?? c), detail: [parts.join(", "), e.names?.join(", ")].filter(Boolean).join(" · ") };
  }
  return { label: tr(ACTION_LABELS[e.action] ?? e.action), detail: e.detail ?? "" };
}

/** Name of what was used, for the counts: the action, or the collection for data saves. */
const featureOf = (e: Event) => (e.action === "data" ? tr(COLLECTION_LABELS[e.collection ?? ""] ?? e.collection ?? "") : tr(ACTION_LABELS[e.action] ?? e.action));

/**
 * Product analytics of the Spark panel: who did what and when, per company (multi-tenant apps) or for
 * the installation. Events logged on the server (`_activity`): logins, registrations, invites, data
 * saved per collection, AI features. Staff and test companies are left out unless asked.
 */
export function ActivityPanel({ multiTenant }: { multiTenant: boolean }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<ActivityDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tenant, setTenant] = useState("");
  const [withStaff, setWithStaff] = useState(false);
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(async (d: number) => {
    setLoading(true);
    const r = await fetch(`/api/spark?activity=${d}`, { cache: "no-store" }).catch(() => null);
    const body = (await r?.json().catch(() => null)) as ActivityDTO | null;
    setLoading(false);
    setFailed(!r?.ok || !body?.events);
    if (r?.ok && body?.events) setData(body);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load from the server when the period changes
    void load(days);
  }, [load, days]);

  const tests = useMemo(() => new Set(data?.tests ?? []), [data]);
  /** Events counted: staff and test companies only when asked. */
  const all = useMemo(() => (data?.events ?? []).filter((e) => withStaff || (!e.staff && !tests.has(e.tenant ?? ""))), [data, withStaff, tests]);
  const events = useMemo(() => (tenant ? all.filter((e) => (e.tenant ?? "") === tenant) : all), [all, tenant]);

  const kpi = useMemo(() => {
    const people = new Set(events.map((e) => e.email.toLowerCase()));
    const companies = new Set(events.map((e) => e.tenant ?? "").filter(Boolean));
    return { people: people.size, companies: companies.size, logins: accesses(events), actions: actionsOf(events).length };
  }, [events]);

  /** Per company: active people, logins, actions, last activity, most used feature. */
  const companies = useMemo(() => {
    if (!multiTenant || tenant) return [];
    const map = new Map<string, Event[]>();
    for (const e of all) map.set(e.tenant ?? "", [...(map.get(e.tenant ?? "") ?? []), e]);
    return [...map]
      .map(([id, list]) => {
        return {
          id,
          name: id ? (data?.tenants[id] ?? id) : tr("Senza azienda"),
          people: new Set(list.map((e) => e.email.toLowerCase())).size,
          logins: accesses(list),
          actions: actionsOf(list).length,
          last: list.reduce((m, e) => ((e.last ?? e.at) > m ? (e.last ?? e.at) : m), ""),
          top: topFeatures(actionsOf(list), 2),
        };
      })
      .sort((a, b) => b.last.localeCompare(a.last));
  }, [all, multiTenant, tenant, data]);

  const features = useMemo(() => topFeatures(actionsOf(events), 12), [events]);
  const timeline = useMemo(() => [...events].sort((a, b) => (b.last ?? b.at).localeCompare(a.last ?? a.at)), [events]);

  /** Excel: the figures, the companies, the most used features and every event of the period with the filters chosen. */
  const exportSheets = (): ExcelSheet[] => {
    const companyName = (id?: string) => (id ? (data?.tenants[id] ?? id) : "");
    const at = (iso: string) => new Date(iso).toLocaleString(localeTag(), { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    const n = { kind: "number" as const };
    const sheets: ExcelSheet[] = [
      {
        name: tr("Riepilogo"),
        columns: [{ header: tr("Indicatore"), width: 30 }, { header: tr("Valore"), width: 30 }],
        rows: [
          [tr("Periodo"), tr("Ultimi {0} giorni", [days])],
          ...(multiTenant ? [[tr("Azienda"), tenant ? companyName(tenant) : tr("Tutte le aziende")]] : []),
          [tr(multiTenant ? "Includi staff e aziende di test" : "Includi staff"), withStaff ? tr("Sì") : tr("No")],
          ...(multiTenant && !tenant ? [[tr("Aziende attive"), kpi.companies]] : []),
          [tr("Utenti attivi"), kpi.people],
          [tr("Accessi"), kpi.logins],
          [tr("Azioni"), kpi.actions],
        ],
      },
    ];
    if (companies.length)
      sheets.push({
        name: tr("Aziende"),
        columns: [{ header: tr("Azienda"), width: 30 }, { header: tr("Test") }, { header: tr("Utenti attivi"), ...n }, { header: tr("Accessi"), ...n }, { header: tr("Azioni"), ...n }, { header: tr("Più usato"), width: 40 }, { header: tr("Ultima attività"), width: 18 }],
        rows: companies.map((c) => [c.name, tests.has(c.id) ? tr("Sì") : "", c.people, c.logins, c.actions, c.top.map((f) => `${f.name} (${f.n})`).join(", "), c.last ? at(c.last) : ""]),
      });
    sheets.push(
      { name: tr("Funzioni più usate"), columns: [{ header: tr("Funzione"), width: 34 }, { header: tr("Azioni"), ...n }], rows: features.map((f) => [f.name, f.n]) },
      {
        name: tr("Eventi"),
        columns: [
          { header: tr("Data"), width: 18 },
          { header: tr("Nome"), width: 24 },
          { header: tr("Email"), width: 30 },
          ...(multiTenant ? [{ header: tr("Azienda"), width: 26 }] : []),
          { header: tr("Staff") },
          { header: tr("Attività"), width: 28 },
          { header: tr("Dettaglio"), width: 50 },
        ],
        rows: timeline.map((e) => {
          const w = what(e);
          return [at(e.last ?? e.at), e.name ?? "", e.email, ...(multiTenant ? [companyName(e.tenant)] : []), e.staff ? tr("Sì") : "", w.label, w.detail];
        }),
      },
    );
    return sheets;
  };

  return (
    <section className="card space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto flex items-center gap-2 text-[13px] font-semibold">
          <Activity className="h-4 w-4 text-brand" /> {tr("Attività")}
        </p>
        {multiTenant && (
          <select aria-label={tr("Azienda")} value={tenant} onChange={(e) => (setTenant(e.target.value), setShown(PAGE))} className={`${inputCls} !w-auto !py-1.5`}>
            <option value="">{tr("Tutte le aziende")}</option>
            {Object.entries(data?.tenants ?? {})
              .sort((a, b) => a[1].localeCompare(b[1]))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        )}
        <select aria-label={tr("Periodo")} value={days} onChange={(e) => (setDays(Number(e.target.value)), setShown(PAGE))} className={`${inputCls} !w-auto !py-1.5`}>
          {PERIODS.map((d) => (
            <option key={d} value={d}>
              {tr("Ultimi {0} giorni", [d])}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-[12px] text-muted">
          <Switch checked={withStaff} onChange={setWithStaff} label={multiTenant ? "Includi staff e aziende di test" : "Includi staff"} />
          {tr(multiTenant ? "Includi staff e aziende di test" : "Includi staff")}
        </label>
        <Tooltip label={tr("Aggiorna")}>
          <button type="button" aria-label={tr("Aggiorna")} onClick={() => void load(days)} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
        </Tooltip>
        <ExportButton name={tr("Attività Spark")} sheets={exportSheets} disabled={!data} />
      </div>

      {failed && <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">{tr("Attività non disponibili, riprova.")}</div>}
      {data?.truncated && <p className="text-[11.5px] text-muted">{tr("Mostrati gli ultimi {0} eventi del periodo.", [data.events.length])}</p>}

      {data && (
        <div className={`grid gap-2 ${multiTenant && !tenant ? "grid-cols-4" : "grid-cols-3"}`}>
          {multiTenant && !tenant && <Tile label="Aziende attive" value={kpi.companies} />}
          <Tile label="Utenti attivi" value={kpi.people} />
          <Tile label="Accessi" value={kpi.logins} />
          <Tile label="Azioni" value={kpi.actions} />
        </div>
      )}

      {companies.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[640px] border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
                <th className="px-3 py-2">{tr("Azienda")}</th>
                <th className="px-3 py-2 text-right">{tr("Utenti attivi")}</th>
                <th className="px-3 py-2 text-right">{tr("Accessi")}</th>
                <th className="px-3 py-2 text-right">{tr("Azioni")}</th>
                <th className="px-3 py-2">{tr("Più usato")}</th>
                <th className="px-3 py-2">{tr("Ultima attività")}</th>
              </tr>
            </thead>
            <tbody>
              {companies.map((c) => (
                <tr key={c.id} onClick={() => c.id && (setTenant(c.id), setShown(PAGE))} className={`border-b border-line last:border-0 ${c.id ? "cursor-pointer hover:bg-[#f8fafd]" : ""}`}>
                  <td className="px-3 py-2 font-semibold">
                    {c.name}
                    {tests.has(c.id) && <span className="ml-2 text-[11px] font-normal text-amber-700">{tr("Test")}</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.people}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.logins}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.actions}</td>
                  <td className="px-3 py-2 text-muted">{c.top.map((f) => `${f.name} (${f.n})`).join(", ") || "–"}</td>
                  <td className="px-3 py-2 tabular-nums text-muted">{c.last ? when(c.last) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {features.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {features.map((f) => (
            <span key={f.name} className="inline-flex items-center gap-1.5 rounded-full bg-canvas px-2.5 py-1 text-[11.5px]">
              {f.name} <span className="font-semibold tabular-nums">{f.n}</span>
            </span>
          ))}
        </div>
      )}

      {data && !timeline.length && <p className="py-4 text-center text-[12.5px] text-muted">{tr("Nessuna attività nel periodo.")}</p>}
      {timeline.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {timeline.slice(0, shown).map((e, i) => {
            const w = what(e);
            return (
              <li key={`${e.at}:${e.email}:${e.action}:${e.collection ?? ""}:${i}`} className="flex items-start gap-3 px-3 py-2 text-[12.5px]">
                <span className="w-[104px] shrink-0 tabular-nums text-muted">{when(e.last ?? e.at)}</span>
                <span className="w-[200px] min-w-0 shrink-0">
                  <span className="block truncate font-semibold">{e.name || e.email}</span>
                  <span className="block truncate text-[11px] text-muted">
                    {[e.name ? e.email : "", multiTenant && !tenant && e.tenant ? (data?.tenants[e.tenant] ?? e.tenant) : ""].filter(Boolean).join(" · ")}
                    {e.staff && <span className="ml-1 text-amber-700">{tr("staff")}</span>}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{w.label}</span>
                  {w.detail && <span className="text-muted"> · {w.detail}</span>}
                </span>
              </li>
            );
          })}
          {timeline.length > shown && (
            <li className="px-3 py-2 text-center">
              <button type="button" onClick={() => setShown(shown + PAGE)} className="text-[12px] font-semibold text-brand hover:underline">
                {tr("Mostra altri ({0})", [timeline.length - shown])}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

function topFeatures(list: Event[], n: number) {
  const count = new Map<string, number>();
  for (const e of list) count.set(featureOf(e), (count.get(featureOf(e)) ?? 0) + 1);
  return [...count]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([name, k]) => ({ name, n: k }));
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-line px-3 py-2">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(label)}</p>
      <p className="text-[18px] font-semibold tabular-nums">{value}</p>
    </div>
  );
}
