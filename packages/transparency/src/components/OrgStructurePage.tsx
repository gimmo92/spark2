"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AskBoard, DashboardTabs, ExportButton, fullName, inputCls, localeTag, tr, useCore, useOrg, type ExcelSheet } from "@spark/core";
import { useCriteriaWeights, useRoleProfiles, useRoleWeights } from "../store";
import { bandName, bandOf, estimateScores, roleScore } from "../lib/roleWeights";
import { WIDE_SPAN, orgStructure, type OrgStructure } from "../lib/orgStructure";

const dec = (n: number) => n.toLocaleString(localeTag(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pct = (n: number) => `${Math.round(n)}%`;
const h2 = "text-[13.5px] font-bold";
const th = "px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-muted";
const td = "px-3 py-2";

/** Dashboard → Assetto organizzativo: reporting lines, roles, job grading and job descriptions at a glance. */
export function OrgStructurePage() {
  const { users, hydrated } = useCore();
  const { companies } = useOrg();
  const { weights: saved } = useRoleWeights();
  const { profiles } = useRoleProfiles();
  const { weights, bandCount } = useCriteriaWeights();
  const [company, setCompany] = useState("");
  const people = useMemo(() => users.filter((u) => u.status === "attivo" && (!company || u.company === company)), [users, company]);
  const s = useMemo(
    () =>
      orgStructure(people, {
        weighted: (role) => saved.has(role),
        described: (role) => !!profiles.get(role)?.description.trim(),
        // saved weighting, else the keyword estimate (as in Job grading)
        bandOf: (role) => bandOf(roleScore(saved.get(role)?.scores ?? estimateScores(role, []), weights), bandCount),
        bandCount,
      }),
    [people, saved, profiles, weights, bandCount],
  );
  const usedCompanies = companies.filter((c) => users.some((u) => u.company === c));

  const actions = (
    <div className="flex items-center gap-2">
      {usedCompanies.length > 1 && (
        <select className={`${inputCls} !w-auto`} aria-label={tr("Società")} value={company} onChange={(e) => setCompany(e.target.value)}>
          <option value="">{tr("Tutte le società")}</option>
          {usedCompanies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      )}
      <ExportButton name={tr("Assetto organizzativo")} sheets={() => sheets(s)} disabled={!people.length} />
    </div>
  );

  return (
    <div className="space-y-4">
      <DashboardTabs actions={actions} />
      {!hydrated ? (
        <div className="card h-40 animate-pulse" />
      ) : !people.length ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessun dipendente")}</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Dipendenti" value={String(s.employees)} />
            <Kpi label="Ruoli unici" value={String(s.roles)} sub={tr("da {0} job title", [s.titles])} />
            <Kpi label="Livelli gerarchici" value={String(s.levels)} />
            <Kpi label="Span of control medio" value={dec(s.span)} sub={tr("{0} manager", [s.managers])} />
            <Kpi label="Ruoli pesati" value={pct(share(s.weighted, s.titles))} bar={share(s.weighted, s.titles)} />
            <Kpi label="Copertura job description" value={pct(s.jdCoverage)} bar={s.jdCoverage} />
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <OrgCard s={s} />
            <ToFix s={s} />
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <Bands s={s} />
            <Functions s={s} />
          </div>

          <AskBoard board="assetto" />
        </>
      )}
    </div>
  );
}

const share = (n: number, of: number) => (of ? (n / of) * 100 : 0);

function Kpi({ label, value, sub, bar }: { label: string; value: string; sub?: string; bar?: number }) {
  return (
    <div className="card px-3.5 py-3">
      <p className="text-[11.5px] text-muted">{tr(label)}</p>
      <p className="mt-0.5 text-[22px] font-bold leading-tight tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-[11.5px] text-muted">{sub}</p>}
      {bar != null && (
        <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-[#e8ecf2]">
          <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, bar)}%` }} />
        </span>
      )}
    </div>
  );
}

function OrgCard({ s }: { s: OrgStructure }) {
  return (
    <section className="card min-w-0 p-4">
      <div className="mb-3 flex items-center gap-2">
        <h2 className={`${h2} flex-1`}>{tr("Organigramma · primo e secondo livello")}</h2>
        <Link href="/azienda/organigramma" className="text-[12px] font-semibold text-brand hover:underline">
          {tr("Apri organigramma completo")} →
        </Link>
      </div>
      {!s.top ? (
        <p className="text-[13px] text-muted">{tr("Nessuna linea di riporto")}</p>
      ) : (
        <div className="flex flex-col items-center">
          <div className="rounded-lg border-2 border-brand/40 bg-brand-soft px-4 py-2 text-center">
            <p className="text-[13px] font-bold">{s.top.role || fullName(s.top)}</p>
            <p className="text-[11.5px] text-muted">
              {fullName(s.top)} · {tr("{0} riporti diretti", [s.functions.length])}
            </p>
          </div>
          {s.functions.length > 0 && (
            <>
              <span className="h-4 w-px bg-line" />
              <div className="flex w-full gap-2 overflow-x-auto border-t border-line pb-1 pt-3">
                {s.functions.map((f) => (
                  <div key={f.head.id} className="w-[150px] shrink-0 rounded-lg border border-line px-3 py-2">
                    <p className="truncate text-[12.5px] font-bold">{f.name}</p>
                    <p className="truncate text-[11.5px] text-brand">{fullName(f.head)}</p>
                    <p className="mt-1 text-[11.5px] text-muted">
                      <b className="text-ink">{f.people}</b> {tr("persone")}
                      {f.span != null && <> · {tr("span {0}", [dec(f.span)])}</>}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function ToFix({ s }: { s: OrgStructure }) {
  const [open, setOpen] = useState<string | null>(null);
  const items = [
    {
      id: "jd",
      n: s.rolesWithoutJd.length,
      label: tr("Ruoli senza job description"),
      detail: s.rolesWithoutJd,
      href: "/job-grading",
      action: tr("Scrivi le job description"),
    },
    {
      id: "dup",
      n: s.duplicates.length,
      label: tr("Job title diversi per lo stesso ruolo"),
      example: s.duplicates[0]?.titles.join(" / "),
      detail: s.duplicates.map((d) => d.titles.join(" / ")),
    },
    {
      id: "wide",
      n: s.wide.length,
      label: tr("Manager con più di {0} riporti", [WIDE_SPAN]),
      detail: s.wide.map((w) => tr("{0} · {1} riporti", [fullName(w.user), w.reports])),
    },
    {
      id: "weight",
      n: s.rolesNotWeighted.length,
      label: tr("Ruoli ancora da pesare"),
      detail: s.rolesNotWeighted,
      href: "/job-grading",
      action: tr("Vai alla pesatura"),
    },
  ].filter((i) => i.n > 0);
  return (
    <section className="card min-w-0 p-4">
      <h2 className={`${h2} mb-3`}>{tr("Da sistemare")}</h2>
      {!items.length ? (
        <p className="text-[13px] text-muted">{tr("Niente da sistemare")}</p>
      ) : (
        <div className="space-y-2">
          {items.map((i) => (
            <div key={i.id} className="flex gap-3 rounded-lg border border-line px-3 py-2.5">
              <span className="w-7 shrink-0 text-[18px] font-bold leading-tight tabular-nums text-amber-700">{i.n}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-semibold">{i.label}</p>
                {i.example && <p className="truncate text-[11.5px] text-muted">{tr("es. {0}", [i.example])}</p>}
                <div className="mt-0.5 flex flex-wrap gap-x-3">
                  <button type="button" onClick={() => setOpen(open === i.id ? null : i.id)} className="text-[12px] font-semibold text-brand hover:underline">
                    {open === i.id ? tr("Nascondi") : tr("Vedi quali")}
                  </button>
                  {i.href && (
                    <Link href={i.href} className="text-[12px] font-semibold text-brand hover:underline">
                      {i.action} →
                    </Link>
                  )}
                </div>
                {open === i.id && (
                  <ul className="mt-1.5 max-h-40 space-y-0.5 overflow-y-auto text-[12px] text-muted">
                    {i.detail.map((d) => (
                      <li key={d} className="truncate">
                        {d}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Bands({ s }: { s: OrgStructure }) {
  const max = Math.max(1, ...s.bands);
  return (
    <section className="card min-w-0 p-4">
      <h2 className={h2}>{tr("Distribuzione per fascia")}</h2>
      <p className="mb-3 text-[11.5px] text-muted">{tr("Fasce di job grading · persone per fascia")}</p>
      <div className="space-y-1.5">
        {s.bands.map((n, b) => (
          <div key={b} className="flex items-center gap-3 text-[12.5px]">
            <span className="w-16 shrink-0 text-muted">{tr(bandName(b))}</span>
            <span className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#e8ecf2]">
              <span className="block h-full rounded-full bg-brand" style={{ width: `${(n / max) * 100}%` }} />
            </span>
            <span className="w-8 shrink-0 text-right font-semibold tabular-nums">{n}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Functions({ s }: { s: OrgStructure }) {
  return (
    <section className="card min-w-0 overflow-hidden">
      <h2 className={`${h2} px-4 pt-4`}>{tr("Funzioni a confronto")}</h2>
      {!s.functions.length ? (
        <p className="px-4 py-4 text-[13px] text-muted">{tr("Nessuna linea di riporto")}</p>
      ) : (
        <div className="overflow-x-auto p-2">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead>
              <tr className="border-b border-line">
                <th className={th}>{tr("Funzione")}</th>
                <th className={th}>{tr("Responsabile")}</th>
                <th className={`${th} text-right`}>{tr("Persone")}</th>
                <th className={`${th} text-right`}>{tr("Ruoli")}</th>
                <th className={`${th} text-right`}>{tr("Span medio")}</th>
                <th className={`${th} text-right`}>{tr("Copertura JD")}</th>
              </tr>
            </thead>
            <tbody>
              {s.functions.map((f) => (
                <tr key={f.head.id} className="border-b border-line last:border-0">
                  <td className={`${td} font-semibold`}>{f.name}</td>
                  <td className={td}>{fullName(f.head)}</td>
                  <td className={`${td} text-right tabular-nums`}>{f.people}</td>
                  <td className={`${td} text-right tabular-nums`}>{f.roles}</td>
                  <td className={`${td} text-right tabular-nums`}>{f.span == null ? "—" : dec(f.span)}</td>
                  <td className={`${td} text-right tabular-nums`}>{pct(f.jdCoverage)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function sheets(s: OrgStructure): ExcelSheet[] {
  return [
    {
      name: tr("Riepilogo"),
      columns: [{ header: tr("Indicatore"), width: 32 }, { header: tr("Valore"), kind: "decimal" }],
      rows: [
        [tr("Dipendenti"), s.employees],
        [tr("Ruoli unici"), s.roles],
        [tr("Job title"), s.titles],
        [tr("Livelli gerarchici"), s.levels],
        [tr("Span of control medio"), Math.round(s.span * 10) / 10],
        [tr("Ruoli pesati (%)"), Math.round(share(s.weighted, s.titles))],
        [tr("Copertura job description (%)"), Math.round(s.jdCoverage)],
      ],
    },
    {
      name: tr("Funzioni"),
      columns: [
        { header: tr("Funzione"), width: 26 },
        { header: tr("Responsabile"), width: 24 },
        { header: tr("Persone"), kind: "number" },
        { header: tr("Ruoli"), kind: "number" },
        { header: tr("Span medio"), kind: "decimal" },
        { header: tr("Copertura JD"), kind: "percent" },
      ],
      rows: s.functions.map((f) => [f.name, fullName(f.head), f.people, f.roles, f.span, f.jdCoverage]),
    },
    {
      name: tr("Fasce"),
      columns: [{ header: tr("Fascia"), width: 14 }, { header: tr("Persone"), kind: "number" }],
      rows: s.bands.map((n, b) => [tr(bandName(b)), n]),
    },
    {
      name: tr("Da sistemare"),
      columns: [{ header: tr("Tema"), width: 36 }, { header: tr("Dettaglio"), width: 60 }],
      rows: [
        ...s.rolesWithoutJd.map((r) => [tr("Ruoli senza job description"), r]),
        ...s.duplicates.map((d) => [tr("Job title diversi per lo stesso ruolo"), d.titles.join(" / ")]),
        ...s.wide.map((w) => [tr("Manager con più di {0} riporti", [WIDE_SPAN]), `${fullName(w.user)} (${w.reports})`]),
        ...s.rolesNotWeighted.map((r) => [tr("Ruoli ancora da pesare"), r]),
      ],
    },
  ];
}
