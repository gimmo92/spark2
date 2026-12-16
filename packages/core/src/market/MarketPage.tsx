"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Loader2, Plus, Search } from "lucide-react";
import Link from "next/link";
import { Badge, PrimaryButton, Tooltip, inputCls } from "../ui/ui";
import { tr } from "../i18n/i18n";
import { useData } from "../data/DataProvider";
import { useCore } from "../shell/SparkProvider";
import { RoleDetail } from "./RoleDetail";
import { RoleEditor } from "./RoleEditor";
import { QualityTab } from "./QualityTab";
import { RunsTab } from "./RunsTab";
import { ReportTab } from "./ReportTab";
import { CONFIDENCE_LABELS, PRIORITY_LABELS, STATUS_LABELS, callMarket, fmtDate, fmtEur, fmtInt, marketError, num, type SearchRoleRow } from "./api";

const TABS = [
  ["ruoli", "Ruoli"],
  ["qualita", "Qualità"],
  ["esecuzioni", "Esecuzioni"],
  ["report", "Report"],
] as const;

/**
 * "Ruoli di mercato" (Pannello Spark → /spark/mercato, Spark staff only): the roles the market engine
 * searches, their counters and benchmarks, ads to review, runs, budget and the milestone report.
 * The server route checks staff on every call; this page only hides itself.
 */
export function MarketPage() {
  const { viewer } = useData();
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get("tab") ?? "ruoli";
  const role = params.get("ruolo");
  const go = (q: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(q)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.push(`?${next.toString()}`);
  };

  if (viewer && !viewer.staff) return <p className="card mx-auto mt-6 max-w-md p-8 text-center text-[14px] font-semibold">{tr("Riservato allo staff Spark.")}</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Tooltip label="Pannello Spark">
          <Link href="/spark" aria-label={tr("Pannello Spark")} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Tooltip>
        <h1 className="text-[14px] font-semibold">{tr("Ruoli di mercato")}</h1>
        <nav className="ml-4 flex gap-1">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => go({ tab: id === "ruoli" ? null : id, ruolo: null })}
              className={`rounded-lg px-3 py-1.5 text-[12.5px] font-semibold ${tab === id ? "bg-brand/10 text-brand" : "text-muted hover:bg-canvas hover:text-ink"}`}
            >
              {tr(label)}
            </button>
          ))}
        </nav>
      </div>
      {tab === "ruoli" && <RolesTab role={role} open={(id) => go({ ruolo: id })} />}
      {tab === "qualita" && <QualityTab open={(id) => go({ tab: null, ruolo: id })} />}
      {tab === "esecuzioni" && <RunsTab />}
      {tab === "report" && <ReportTab />}
    </div>
  );
}

interface RolesData {
  roles: SearchRoleRow[];
  families: string[];
  minObservations: number;
}

function RolesTab({ role, open }: { role: string | null; open: (id: string | null) => void }) {
  const { notify } = useCore();
  const [data, setData] = useState<RolesData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("attivi");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await callMarket<RolesData>("roles.list"));
      setError(null);
    } catch (e) {
      setError(marketError(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load from the server
    if (!role) void load();
  }, [load, role]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.roles ?? []).filter(
      (r) =>
        (status === "tutti" || (status === "attivi" ? r.status !== "archiviato" : r.status === status)) &&
        (!needle || r.name.toLowerCase().includes(needle) || r.family.toLowerCase().includes(needle)),
    );
  }, [data, q, status]);

  const decide = async (id: string, next: string) => {
    try {
      await callMarket("roles.status", { id, status: next });
      await load();
    } catch (e) {
      notify(marketError(e));
    }
  };

  if (role) return <RoleDetail id={role} families={data?.families ?? []} onBack={() => open(null)} />;
  if (error) return <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">{error}</div>;
  if (!data)
    return (
      <div className="grid h-40 place-items-center text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );

  const active = data.roles.filter((r) => r.status === "attivo");
  const above = active.filter((r) => r.above_threshold).length;
  const proposed = data.roles.filter((r) => r.status === "proposto").length;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-2">
        {[
          ["Ruoli attivi", fmtInt(active.length)],
          ["Sopra soglia", `${above} / ${active.length}`],
          ["Proposti", fmtInt(proposed)],
          ["Costo 30 giorni", fmtEur(data.roles.reduce((s, r) => s + num(r.cost_30d), 0), 2)],
        ].map(([l, v]) => (
          <div key={l} className="card px-3 py-2">
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-muted">{tr(l)}</p>
            <p className="mt-0.5 text-[16px] font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
          <input className={`${inputCls} pl-8`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Cerca un ruolo")} />
        </div>
        <select className={`${inputCls} w-40`} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="attivi">{tr("Non archiviati")}</option>
          {Object.entries(STATUS_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {tr(l)}
            </option>
          ))}
          <option value="tutti">{tr("Tutti")}</option>
        </select>
        <span className="flex-1" />
        <PrimaryButton onClick={() => setCreating(true)} className="inline-flex items-center gap-1.5">
          <Plus className="h-3.5 w-3.5" /> {tr("Nuovo ruolo")}
        </PrimaryButton>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[10.5px] font-bold uppercase tracking-wide text-muted">
              <th className="px-3 py-2">{tr("Ruolo")}</th>
              <th className="px-2 py-2">{tr("Stato")}</th>
              <th className="px-2 py-2">{tr("Priorità")}</th>
              <th className="px-2 py-2 text-right">{tr("Raccolti")}</th>
              <th className="px-2 py-2 text-right">{tr("Con RAL")}</th>
              <th className="px-2 py-2 text-right">{tr("Validi")}</th>
              <th className="px-2 py-2 text-right">{tr("Clienti")}</th>
              <th className="px-2 py-2 text-right">{tr("Aziende")}</th>
              <th className="px-2 py-2">{tr("Ultimo annuncio")}</th>
              <th className="px-2 py-2 text-right">{tr("Costo 30 gg")}</th>
              <th className="px-2 py-2">{tr("Benchmark")}</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} onClick={() => open(r.id)} className="cursor-pointer border-b border-line last:border-0 hover:bg-canvas/60">
                <td className="px-3 py-1.5">
                  <span className="font-medium">{r.name}</span> <span className="text-[11px] text-faint">{r.family}</span>
                  {r.status === "proposto" && r.proposed_reason && <span className="block text-[11px] text-muted">{r.proposed_reason}</span>}
                </td>
                <td className="px-2 py-1.5">
                  <Badge tone={r.status === "attivo" ? "green" : r.status === "proposto" ? "blue" : "grey"}>{tr(STATUS_LABELS[r.status] ?? r.status)}</Badge>
                </td>
                <td className="px-2 py-1.5">
                  {tr(PRIORITY_LABELS[r.priority] ?? r.priority)}
                  {r.priority_suggested && r.priority_suggested !== r.priority && (
                    <Tooltip label={tr("Priorità suggerita: {0}", [tr(PRIORITY_LABELS[r.priority_suggested] ?? r.priority_suggested)])}>
                      <span className="ml-1 text-[11px] font-semibold text-brand">→ {tr(PRIORITY_LABELS[r.priority_suggested] ?? r.priority_suggested)}</span>
                    </Tooltip>
                  )}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(r.collected)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(r.with_pay)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(r.valid)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(r.internal)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(r.companies)}</td>
                <td className="px-2 py-1.5">{fmtDate(r.last_posting)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{fmtEur(r.cost_30d, 2)}</td>
                <td className="whitespace-nowrap px-2 py-1.5">
                  {r.above_threshold ? <Badge tone="green">{tr("Sopra soglia")}</Badge> : <Badge tone="grey">{tr("Sotto soglia")}</Badge>}
                  <span className="ml-1.5 text-[11px] text-muted tabular-nums">
                    {num(r.observations)}/{r.target_obs}
                    {r.confidence && ` · ${tr(CONFIDENCE_LABELS[r.confidence] ?? r.confidence)}`}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
                  {r.status === "proposto" ? (
                    <span className="inline-flex gap-1">
                      <button type="button" onClick={() => void decide(r.id, "archiviato")} className="rounded-md px-2 py-1 text-[11.5px] font-semibold text-muted hover:bg-canvas">
                        {tr("Rifiuta")}
                      </button>
                      <button type="button" onClick={() => void decide(r.id, "attivo")} className="rounded-md bg-brand/10 px-2 py-1 text-[11.5px] font-semibold text-brand hover:bg-brand/15">
                        {tr("Approva")}
                      </button>
                    </span>
                  ) : (
                    !!r.alerts && (
                      <Tooltip label={tr("{0} alert di qualità", [r.alerts])}>
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      </Tooltip>
                    )
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={12} className="px-3 py-6 text-center text-muted">
                  {tr("Nessun ruolo.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {creating && (
        <RoleEditor
          families={data.families}
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            open(String(id));
          }}
        />
      )}
    </div>
  );
}
