"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Flag, Search, Trash2, UserPlus, Users } from "lucide-react";
import { FilterMenu, Switch, Tooltip, fullName, inputCls, tr, useAccess, useCollection, useSparkConfig, type User } from "@spark/core";
import { today } from "../lib/skills";
import {
  READINESS,
  appraisalLevels,
  appraisalSummary,
  coverage,
  matchCandidate,
  observedLevels,
  planId,
  readinessLabel,
  roleProfile,
  type Coverage,
  type MatchResult,
  type Readiness,
  type ReportLite,
  type SkillAssessment,
  type SuccessionPlan,
} from "../lib/succession";
import { useSkills } from "../store";

const READY_STYLE: Record<Readiness, string> = {
  ora: "bg-emerald-50 text-emerald-700",
  "1-2": "bg-amber-50 text-amber-700",
  "3+": "bg-[#eef1f5] text-[#5b6476]",
};
const COVERAGE: Record<Coverage, { label: string; cls: string }> = {
  coperto: { label: "Coperto", cls: "bg-emerald-50 text-emerald-700" },
  parziale: { label: "Parziale", cls: "bg-amber-50 text-amber-700" },
  scoperto: { label: "Scoperto", cls: "bg-red-50 text-red-700" },
};
const PAGE = 20;

/** Results of the appraisals (Valutazioni module on), read from /api/appraisal/report; [] when off or not allowed. */
function useAppraisalReports(on: boolean) {
  const [reports, setReports] = useState<ReportLite[] | null>(on ? null : []);
  useEffect(() => {
    if (!on) return;
    let live = true;
    (async () => {
      const list = (await fetch("/api/appraisal/report", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)) as { appraisals: { id: string }[] } | null;
      const out: ReportLite[] = [];
      for (const a of list?.appraisals ?? []) {
        const r = await fetch(`/api/appraisal/report?id=${encodeURIComponent(a.id)}`, { cache: "no-store" }).catch(() => null);
        if (r?.ok) out.push((await r.json()) as ReportLite);
      }
      if (live) setReports(out);
    })();
    return () => {
      live = false;
    };
  }, [on]);
  return reports;
}

/**
 * Competenze → Piani di successione: pick a role, see its skill profile, the people who match it best
 * (levels from HR's assessment or the appraisals), designate successors with their readiness; the tab
 * "Copertura ruoli" lists every role with its successors and coverage.
 */
export function SuccessionPlans() {
  const { skills, settings, users, hydrated, notify } = useSkills();
  const { modules } = useSparkConfig();
  const { allowed, isAdmin } = useAccess();
  const canEdit = isAdmin || allowed("skills.succession");
  const [plans, setPlans] = useCollection<SuccessionPlan>("successionPlans");
  const [assessments, setAssessments] = useCollection<SkillAssessment>("skillAssessments");
  const reports = useAppraisalReports(modules.some((m) => m.id === "appraisal"));

  const [tab, setTab] = useState<"ruolo" | "copertura">("ruolo");
  const [role, setRole] = useState("");
  const [withHolders, setWithHolders] = useState(false);
  const [team, setTeam] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);

  const active = useMemo(() => users.filter((u) => u.status === "attivo"), [users]);
  const roles = useMemo(() => {
    const set = new Set<string>(active.map((u) => u.role).filter(Boolean));
    for (const s of skills) for (const a of s.assignments) if (a.kind === "ruolo") set.add(a.target);
    for (const p of plans) set.add(p.role);
    return [...set].sort((a, b) => a.localeCompare(b, "it"));
  }, [active, skills, plans]);
  const teams = useMemo(() => [...new Set(active.map((u) => u.team).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it")), [active]);

  const fromAppraisals = useMemo(() => appraisalLevels(reports ?? [], skills, settings.levels.length), [reports, skills, settings.levels.length]);
  const summary = useMemo(() => appraisalSummary(reports ?? []), [reports]);
  const levelsOf = (id: string) => observedLevels(assessments.find((a) => a.id === id), fromAppraisals.get(id));

  const current = role || roles[0] || "";
  const profile = useMemo(() => roleProfile(skills, current), [skills, current]);
  const plan = plans.find((p) => p.id === planId(current));
  const holders = active.filter((u) => u.role === current);

  const candidates = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return active
      .filter((u) => (withHolders || u.role !== current) && (!team || u.team === team) && (!needle || `${fullName(u)} ${u.role}`.toLowerCase().includes(needle)))
      .map((u) => ({ u, m: matchCandidate(profile, observedLevels(assessments.find((a) => a.id === u.id), fromAppraisals.get(u.id))) }))
      .sort((a, b) => b.m.match - a.m.match || b.m.measured - a.m.measured || fullName(a.u).localeCompare(fullName(b.u), "it"));
  }, [active, withHolders, current, team, q, profile, assessments, fromAppraisals]);

  if (!hydrated) return <div className="card h-40 animate-pulse" />;

  const savePlan = (patch: Partial<SuccessionPlan>) => {
    const base: SuccessionPlan = plan ?? { id: planId(current), role: current, successors: [], updatedAt: today() };
    const next = { ...base, ...patch, updatedAt: today() };
    setPlans((prev) => (prev.some((p) => p.id === next.id) ? prev.map((p) => (p.id === next.id ? next : p)) : [next, ...prev]));
  };
  const addSuccessor = (u: User, m: MatchResult) => {
    savePlan({ successors: [...(plan?.successors ?? []), { userId: u.id, readiness: m.readiness ?? "3+" }] });
    notify(tr("{0} aggiunto ai successori", [fullName(u)]));
  };
  const setLevel = (userId: string, skillId: string, level: number) =>
    setAssessments((prev) => {
      const cur = prev.find((a) => a.id === userId) ?? { id: userId, levels: {}, updatedAt: today() };
      const levels = { ...cur.levels };
      if (level) levels[skillId] = level;
      else delete levels[skillId];
      const next = { ...cur, levels, updatedAt: today() };
      return prev.some((a) => a.id === userId) ? prev.map((a) => (a.id === userId ? next : a)) : [next, ...prev];
    });

  const byId = new Map(users.map((u) => [u.id, u]));
  const ready = { ora: 0, "1-2": 0, "3+": 0 } as Record<Readiness, number>;
  for (const c of candidates) if (c.m.readiness) ready[c.m.readiness]++;
  const levelName = (n: number) => settings.levels[Math.round(n) - 1] ?? String(n);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{tr("Piani di successione")}</h1>
        <div className="inline-flex rounded-lg bg-white p-1 shadow-[0_1px_2px_rgb(16_24_40/0.06)]" role="tablist">
          {(["ruolo", "copertura"] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)} className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold ${tab === v ? "bg-brand text-white" : "text-muted hover:text-ink"}`}>
              {v === "ruolo" ? tr("Per ruolo") : tr("Copertura ruoli")}
            </button>
          ))}
        </div>
      </div>

      {!roles.length ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessun ruolo: assegna un ruolo agli utenti o le competenze ai ruoli.")}</div>
      ) : tab === "copertura" ? (
        <CoverageTable
          roles={roles}
          plans={plans}
          active={active}
          bestOf={(r) => {
            const prof = roleProfile(skills, r);
            if (!prof.length) return undefined;
            let best: { u: User; match: number } | undefined;
            for (const u of active) {
              if (u.role === r) continue;
              const m = matchCandidate(prof, levelsOf(u.id));
              if (m.measured && (!best || m.match > best.match)) best = { u, match: m.match };
            }
            return best;
          }}
          profileSize={(r) => roleProfile(skills, r).length}
          onOpen={(r) => {
            setRole(r);
            setTab("ruolo");
            setOpen(null);
            setShown(PAGE);
          }}
        />
      ) : (
        <>
          <div className="card space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <select aria-label={tr("Ruolo")} value={current} onChange={(e) => (setRole(e.target.value), setOpen(null), setShown(PAGE))} className={`${inputCls} !w-auto min-w-[240px] font-semibold`}>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-[12.5px] text-muted">
                <Switch checked={!!plan?.critical} disabled={!canEdit} onChange={(v) => savePlan({ critical: v })} label="Ruolo critico" />
                <Flag className={`h-3.5 w-3.5 ${plan?.critical ? "text-red-600" : ""}`} /> {tr("Ruolo critico")}
              </label>
              <span className="ml-auto text-[12px] text-muted">
                {tr("Titolari")}: <span className="font-semibold text-ink">{holders.length ? holders.map(fullName).join(", ") : tr("nessuno")}</span>
              </span>
            </div>
            {profile.length ? (
              <div className="flex flex-wrap gap-1.5">
                {profile.map((p) => (
                  <span key={p.skill.id} className="inline-flex items-center gap-1.5 rounded-full bg-canvas px-2.5 py-1 text-[11.5px]">
                    {p.skill.name}
                    <span className="font-semibold text-brand">{tr(levelName(p.expected))}</span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[12.5px] text-muted">
                {tr("Nessuna competenza richiesta per questo ruolo.")}{" "}
                <Link href="/competenze" className="font-semibold text-brand hover:underline">
                  {tr("Libreria competenze")}
                </Link>
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Tile label="Pronti ora" value={ready.ora} />
            <Tile label="Pronti in 1-2 anni" value={ready["1-2"]} />
            <Tile label="Successori designati" value={plan?.successors.length ?? 0} />
            <Tile label="Copertura" text={tr(COVERAGE[coverage(plan)].label)} cls={COVERAGE[coverage(plan)].cls} />
          </div>

          <div className="card p-4">
            <p className="mb-2 text-[13px] font-semibold text-brand">{tr("Successori designati")}</p>
            {!plan?.successors.length ? (
              <p className="py-2 text-[12.5px] text-muted">{tr("Nessun successore: aggiungili dagli utenti compatibili.")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {plan.successors.map((s, i) => {
                  const u = byId.get(s.userId);
                  const m = matchCandidate(profile, levelsOf(s.userId));
                  return (
                    <li key={s.userId} className="flex flex-wrap items-center gap-3 py-2">
                      <span className="w-5 text-[12px] font-semibold tabular-nums text-muted">{i + 1}</span>
                      <Initials u={u} />
                      <span className="min-w-[160px]">
                        <span className="block text-[13px] font-semibold">{u ? fullName(u) : s.userId}</span>
                        <span className="block text-[11.5px] text-muted">{u?.role}</span>
                      </span>
                      <span className="text-[12px] font-semibold tabular-nums text-brand">{tr("Match {0}%", [m.match])}</span>
                      <select aria-label={tr("Prontezza")} disabled={!canEdit} value={s.readiness} onChange={(e) => savePlan({ successors: plan.successors.map((x) => (x.userId === s.userId ? { ...x, readiness: e.target.value as Readiness } : x)) })} className={`${inputCls} !w-auto !py-1`}>
                        {READINESS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {tr(r.label)}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label={tr("Nota")}
                        disabled={!canEdit}
                        placeholder={tr("Nota (es. piano di sviluppo)")}
                        defaultValue={s.note ?? ""}
                        onBlur={(e) => e.target.value !== (s.note ?? "") && savePlan({ successors: plan.successors.map((x) => (x.userId === s.userId ? { ...x, note: e.target.value.trim() || undefined } : x)) })}
                        className={`${inputCls} !py-1 min-w-[200px] flex-1`}
                      />
                      {canEdit && (
                        <span className="flex items-center">
                          <IconBtn label="Sposta su" disabled={i === 0} onClick={() => savePlan({ successors: move(plan.successors, i, -1) })}>
                            <ChevronUp className="h-4 w-4" />
                          </IconBtn>
                          <IconBtn label="Sposta giù" disabled={i === plan.successors.length - 1} onClick={() => savePlan({ successors: move(plan.successors, i, 1) })}>
                            <ChevronDown className="h-4 w-4" />
                          </IconBtn>
                          <IconBtn label="Rimuovi" danger onClick={() => savePlan({ successors: plan.successors.filter((x) => x.userId !== s.userId) })}>
                            <Trash2 className="h-4 w-4" />
                          </IconBtn>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="card p-4">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <p className="mr-auto text-[13px] font-semibold text-brand">{tr("Utenti compatibili")}</p>
              {reports === null && <span className="text-[11.5px] text-muted">{tr("Carico le valutazioni…")}</span>}
              <span className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                <input className={`${inputCls} !py-1.5 w-[200px] pl-8`} placeholder={tr("Cerca persona…")} value={q} onChange={(e) => (setQ(e.target.value), setShown(PAGE))} />
              </span>
              <FilterMenu icon={<Users className="h-3.5 w-3.5 text-[#7d8698]" />} label={tr("Team")} activeLabel={tr("Team")} value={team} onChange={(v) => (setTeam(v), setShown(PAGE))} options={teams.map((t) => ({ value: t, label: t }))} />
              <label className="flex items-center gap-2 text-[12px] text-muted">
                <Switch checked={withHolders} onChange={setWithHolders} label="Includi i titolari" />
                {tr("Includi i titolari")}
              </label>
            </div>
            {!profile.length ? null : !candidates.length ? (
              <p className="py-6 text-center text-[12.5px] text-muted">{tr("Nessun utente con questi filtri.")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {candidates.slice(0, shown).map(({ u, m }) => {
                  const isSuccessor = !!plan?.successors.some((s) => s.userId === u.id);
                  const sum = summary.get(u.id);
                  const expanded = open === u.id;
                  return (
                    <li key={u.id}>
                      <div className="flex flex-wrap items-center gap-3 py-2">
                        <Initials u={u} />
                        <span className="min-w-[180px] flex-1">
                          <span className="block text-[13px] font-semibold">{fullName(u)}</span>
                          <span className="block text-[11.5px] text-muted">{[u.role, u.team].filter(Boolean).join(" · ")}</span>
                        </span>
                        {sum?.potential && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">{tr("Potenziale {0}", [tr(sum.potential).toLowerCase()])}</span>}
                        {sum?.performance != null && <span className="text-[11.5px] tabular-nums text-muted">{tr("Performance {0}", [Math.round(sum.performance)])}</span>}
                        {m.readiness ? (
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${READY_STYLE[m.readiness]}`}>{tr(readinessLabel(m.readiness))}</span>
                        ) : (
                          <span className="text-[11px] text-faint">{tr("Senza dati")}</span>
                        )}
                        <span className="flex w-[130px] items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#eef1f5]">
                            <span className={`block h-full rounded-full ${m.match >= 85 ? "bg-emerald-500" : m.match >= 65 ? "bg-brand" : "bg-amber-500"}`} style={{ width: `${m.match}%` }} />
                          </span>
                          <span className="w-[62px] text-right text-[12px] font-semibold tabular-nums text-brand">{tr("Match {0}%", [m.match])}</span>
                        </span>
                        <button type="button" onClick={() => setOpen(expanded ? null : u.id)} className="text-[12px] font-bold uppercase text-brand hover:underline">
                          {expanded ? tr("Chiudi") : tr("Visualizza")}
                        </button>
                      </div>
                      {expanded && (
                        <div className="mb-3 rounded-xl border border-line p-3">
                          <table className="w-full border-collapse text-left text-[12.5px]">
                            <thead>
                              <tr className="text-[11px] font-bold uppercase text-[#9aa2b1]">
                                <th className="py-1.5">{tr("Competenza")}</th>
                                <th className="py-1.5">{tr("Richiesto")}</th>
                                <th className="py-1.5">{tr("Attuale")}</th>
                                <th className="py-1.5">{tr("Fonte")}</th>
                                <th className="py-1.5 text-right">{tr("Gap")}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {m.rows.map((r) => (
                                <tr key={r.skill.id} className="border-t border-line">
                                  <td className="py-1.5 font-medium">{r.skill.name}</td>
                                  <td className="py-1.5 tabular-nums">
                                    {r.expected} · {tr(levelName(r.expected))}
                                  </td>
                                  <td className="py-1.5">
                                    {canEdit ? (
                                      <select aria-label={tr("Livello di {0}", [r.skill.name])} value={assessments.find((a) => a.id === u.id)?.levels[r.skill.id] ?? 0} onChange={(e) => setLevel(u.id, r.skill.id, Number(e.target.value))} className={`${inputCls} !w-auto !py-0.5`}>
                                        <option value={0}>{r.actual?.source === "valutazione" ? tr("{0} (valutazione)", [r.actual.level]) : "—"}</option>
                                        {settings.levels.map((l, i) => (
                                          <option key={l} value={i + 1}>
                                            {i + 1} · {tr(l)}
                                          </option>
                                        ))}
                                      </select>
                                    ) : r.actual ? (
                                      <span className="tabular-nums">{r.actual.level}</span>
                                    ) : (
                                      "—"
                                    )}
                                  </td>
                                  <td className="py-1.5 text-muted">{r.actual ? (r.actual.source === "hr" ? tr("Valutazione HR") : r.actual.from) : "—"}</td>
                                  <td className={`py-1.5 text-right font-semibold tabular-nums ${r.gap > 0 ? "text-amber-700" : "text-emerald-700"}`}>{r.gap > 0 ? `−${r.gap}` : "✓"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {m.rows.some((r) => r.gap > 0) && (
                            <p className="mt-2 text-[12px] text-muted">
                              <span className="font-semibold text-ink">{tr("Aree di sviluppo")}:</span>{" "}
                              {m.rows
                                .filter((r) => r.gap > 0)
                                .sort((a, b) => b.gap - a.gap)
                                .map((r) => r.skill.name)
                                .join(", ")}
                            </p>
                          )}
                          {canEdit && (
                            <div className="mt-2 flex justify-end">
                              <button
                                type="button"
                                disabled={isSuccessor}
                                onClick={() => addSuccessor(u, m)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-brand/90 disabled:opacity-50"
                              >
                                <UserPlus className="h-3.5 w-3.5" /> {isSuccessor ? tr("Già tra i successori") : tr("Aggiungi ai successori")}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {candidates.length > shown && (
              <button type="button" onClick={() => setShown(shown + PAGE)} className="mt-2 w-full text-center text-[12px] font-semibold text-brand hover:underline">
                {tr("Mostra altri ({0})", [candidates.length - shown])}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function CoverageTable({
  roles,
  plans,
  active,
  bestOf,
  profileSize,
  onOpen,
}: {
  roles: string[];
  plans: SuccessionPlan[];
  active: User[];
  bestOf: (role: string) => { u: User; match: number } | undefined;
  profileSize: (role: string) => number;
  onOpen: (role: string) => void;
}) {
  const [onlyCritical, setOnlyCritical] = useState(false);
  const rows = roles
    .map((r) => {
      const plan = plans.find((p) => p.id === planId(r));
      return { r, plan, cov: coverage(plan), holders: active.filter((u) => u.role === r).length, skills: profileSize(r), best: bestOf(r) };
    })
    .filter((x) => !onlyCritical || x.plan?.critical)
    .sort((a, b) => Number(!!b.plan?.critical) - Number(!!a.plan?.critical) || ["scoperto", "parziale", "coperto"].indexOf(a.cov) - ["scoperto", "parziale", "coperto"].indexOf(b.cov) || a.r.localeCompare(b.r, "it"));
  const count = (c: Coverage) => rows.filter((x) => x.cov === c).length;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="Ruoli" value={rows.length} />
        <Tile label="Coperti" value={count("coperto")} />
        <Tile label="Parziali" value={count("parziale")} />
        <Tile label="Scoperti" value={count("scoperto")} />
      </div>
      <div className="flex justify-end">
        <label className="flex items-center gap-2 text-[12px] text-muted">
          <Switch checked={onlyCritical} onChange={setOnlyCritical} label="Solo ruoli critici" />
          {tr("Solo ruoli critici")}
        </label>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
              <th className="px-3 py-2.5">{tr("Ruolo")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Titolari")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Competenze")}</th>
              <th className="px-3 py-2.5">{tr("Successori")}</th>
              <th className="px-3 py-2.5">{tr("Miglior candidato")}</th>
              <th className="px-3 py-2.5">{tr("Copertura")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ r, plan, cov, holders, skills, best }) => (
              <tr key={r} onClick={() => onOpen(r)} className="cursor-pointer border-b border-line last:border-0 hover:bg-[#f8fafd]">
                <td className="px-3 py-2 font-semibold">
                  {plan?.critical && <Flag className="mr-1.5 inline h-3.5 w-3.5 text-red-600" />}
                  {r}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{holders}</td>
                <td className="px-3 py-2 text-right tabular-nums">{skills}</td>
                <td className="px-3 py-2 text-muted">
                  {plan?.successors.length
                    ? READINESS.map((x) => [x, plan.successors.filter((s) => s.readiness === x.value).length] as const)
                        .filter(([, n]) => n)
                        .map(([x, n]) => `${n} ${tr(x.label).toLowerCase()}`)
                        .join(", ")
                    : "–"}
                </td>
                <td className="px-3 py-2 text-muted">{best ? `${fullName(best.u)} (${best.match}%)` : "–"}</td>
                <td className="px-3 py-2">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${COVERAGE[cov].cls}`}>{tr(COVERAGE[cov].label)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const move = <T,>(list: T[], i: number, d: number) => {
  const next = [...list];
  [next[i], next[i + d]] = [next[i + d], next[i]];
  return next;
};

function Initials({ u }: { u?: User }) {
  return (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#22c3f5] to-[#2a7ef5] text-[11px] font-extrabold text-white">
      {u ? (u.firstName[0] + (u.lastName[0] ?? "")).toUpperCase() : "?"}
    </span>
  );
}

function Tile({ label, value, text, cls }: { label: string; value?: number; text?: string; cls?: string }) {
  return (
    <div className="card px-3 py-2">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(label)}</p>
      {text ? <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[12px] font-bold ${cls}`}>{text}</span> : <p className="text-[18px] font-semibold tabular-nums">{value}</p>}
    </div>
  );
}

function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip label={tr(label)}>
      <button type="button" aria-label={tr(label)} onClick={onClick} disabled={disabled} className={`rounded-lg p-1.5 text-muted disabled:opacity-30 ${danger ? "hover:bg-red-50 hover:text-red-600" : "hover:bg-canvas hover:text-ink"}`}>
        {children}
      </button>
    </Tooltip>
  );
}
