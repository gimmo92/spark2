"use client";

import { useOrg } from "../shell/SparkProvider";
import Link from "next/link";
import { useAccess } from "../access/useAccess";
import { useCore } from "../shell/SparkProvider";
import { DashboardTabs } from "../shell/PageTabs";
import { localeTag, tr } from "../i18n/i18n";
import { ExportButton } from "../export/ExportButton";
import type { ExcelSheet } from "../export/excel";

export function Dashboard() {
  const { teamNames: TEAMS } = useOrg();
  const { users } = useCore();
  const { levels } = useAccess();
  const active = users.filter((u) => u.status === "attivo");
  const byTeam = TEAMS.map((t) => ({ t, n: active.filter((u) => u.team === t).length })).sort((a, b) => b.n - a.n);
  const max = Math.max(...byTeam.map((x) => x.n), 1);
  const recent = [...active].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6);

  const stats = [
    { label: "Utenti attivi", value: active.length },
    { label: "Disattivati", value: users.length - active.length },
    { label: "Manager", value: active.filter((u) => u.level === "MANAGER").length },
    { label: "Team", value: TEAMS.length },
  ];

  /** Excel: the figures and every breakdown shown. */
  const exportSheets = (): ExcelSheet[] => [
    { name: tr("Riepilogo"), columns: [{ header: tr("Indicatore"), width: 28 }, { header: tr("Valore"), kind: "number" }], rows: stats.map((s) => [tr(s.label), s.value]) },
    { name: tr("Utenti attivi per team"), columns: [{ header: tr("Team"), width: 28 }, { header: tr("Utenti attivi"), kind: "number" }], rows: byTeam.map(({ t, n }) => [t, n]) },
    { name: tr("Utenti attivi per livello"), columns: [{ header: tr("Livello"), width: 24 }, { header: tr("Utenti attivi"), kind: "number" }], rows: levels.map((l) => [l.name, active.filter((u) => u.level === l.id).length]) },
    { name: tr("Ultimi registrati"), columns: [{ header: tr("Nome"), width: 30 }, { header: tr("Registrato il"), kind: "date" }], rows: recent.map((u) => [`${u.firstName} ${u.lastName}`, u.createdAt]) },
  ];

  return (
    <div className="space-y-4">
      <DashboardTabs actions={<ExportButton name={tr("Dashboard")} sheets={exportSheets} />} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="card p-5">
            <p className="text-[12px] font-bold uppercase tracking-wide text-muted">{tr(s.label)}</p>
            <p className="mt-2 text-[24px] font-extrabold leading-none tabular-nums">{s.value}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h2 className="mb-5 text-[12px] font-bold uppercase tracking-wide text-muted">{tr("Utenti attivi per team")}</h2>
          <ul className="space-y-3.5">
            {byTeam.map(({ t, n }) => (
              <li key={t} className="grid grid-cols-[minmax(0,200px)_1fr_40px] items-center gap-4">
                <span className="truncate text-[12.5px] font-semibold">{t}</span>
                <div className="h-2.5 overflow-hidden rounded-full bg-[#eef1f5]">
                  <div className="h-full rounded-full bg-gradient-to-r from-[#22c3f5] to-[#2a7ef5]" style={{ width: `${(n / max) * 100}%` }} />
                </div>
                <span className="text-right text-[12.5px] font-semibold tabular-nums">{n}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex gap-5 border-t border-line pt-4 text-[12px] text-muted">
            {levels.map((l) => (
              <span key={l.id}>
                {l.name}:{" "}
                <span className="font-bold text-ink">{active.filter((u) => u.level === l.id).length}</span>
              </span>
            ))}
          </div>
        </div>
        <div className="card p-5">
          <h2 className="mb-4 text-[12px] font-bold uppercase tracking-wide text-muted">{tr("Ultimi registrati")}</h2>
          <ul className="space-y-1">
            {recent.map((u) => (
              <li key={u.id}>
                <Link href={`/azienda/utenti/${u.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-canvas">
                  <span className="truncate text-[12.5px] font-semibold text-brand">
                    {u.firstName} {u.lastName}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted">
                    {new Date(u.createdAt).toLocaleDateString(localeTag(), { day: "2-digit", month: "short" })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
