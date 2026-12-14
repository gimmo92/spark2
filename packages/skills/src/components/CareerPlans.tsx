"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CircleDot, Plus, Search, Sparkles, Trash2, Users } from "lucide-react";
import { Field, FilterMenu, GhostButton, Modal, PrimaryButton, Tooltip, fullName, inputCls, localeTag, tr, useAccess, useCollection, useSparkConfig, type User } from "@spark/core";
import { sampleSkills, today, uid, type Skill } from "../lib/skills";
import { appraisalLevels, matchCandidate, observedLevels, readinessLabel, roleProfile, type MatchResult, type Readiness, type SkillAssessment } from "../lib/succession";
import {
  ACTION_KINDS,
  ACTION_STATUSES,
  PLAN_STATUSES,
  actionKindLabel,
  addMonths,
  nextRoles,
  overdueActions,
  planProgress,
  planStatusLabel,
  samplePaths,
  suggestActions,
  type ActionStatus,
  type CareerAction,
  type CareerPath,
  type CareerPlan,
  type CourseLite,
  type PlanStatus,
} from "../lib/careers";
import { useSkills } from "../store";
import { useAppraisalReports } from "./useAppraisalReports";

const STATUS_STYLE: Record<PlanStatus, string> = {
  bozza: "bg-[#eef1f5] text-[#5b6476]",
  attivo: "bg-brand-soft text-brand",
  completato: "bg-emerald-50 text-emerald-700",
  sospeso: "bg-amber-50 text-amber-700",
};
const READY_STYLE: Record<Readiness, string> = {
  ora: "bg-emerald-50 text-emerald-700",
  "1-2": "bg-amber-50 text-amber-700",
  "3+": "bg-[#eef1f5] text-[#5b6476]",
};
const ACTION_STYLE: Record<ActionStatus, string> = {
  da_fare: "text-muted",
  in_corso: "text-brand",
  fatto: "text-emerald-700",
};

const initials = (u: User) => (u.firstName[0] + (u.lastName[0] ?? "")).toUpperCase();
const date = (d?: string) => (d ? new Date(d).toLocaleDateString(localeTag(), { day: "2-digit", month: "short", year: "numeric" }) : "—");
const barTone = (p: number) => (p >= 85 ? "bg-emerald-500" : p >= 65 ? "bg-brand" : "bg-amber-500");

function Pill({ children, cls }: { children: React.ReactNode; cls: string }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-[3px] text-[11px] font-bold ${cls}`}>{children}</span>;
}

function Bar({ value, tone }: { value: number; tone: string }) {
  return (
    <span className="block h-1.5 w-20 overflow-hidden rounded-full bg-[#eef1f5]">
      <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </span>
  );
}

/** Shared state of the pages: people, plans, paths, levels (HR assessment or appraisals), courses. */
function useCareers() {
  const sk = useSkills();
  const { modules } = useSparkConfig();
  const { allowed, isAdmin } = useAccess();
  const [plans, setPlans] = useCollection<CareerPlan>("careerPlans");
  const [paths, setPaths] = useCollection<CareerPath>("careerPaths");
  const [assessments, setAssessments] = useCollection<SkillAssessment>("skillAssessments");
  const [courses] = useCollection<CourseLite>("trainingCourses");
  const reports = useAppraisalReports(modules.some((m) => m.id === "appraisal"));
  const fromAppraisals = useMemo(() => appraisalLevels(reports ?? [], sk.skills, sk.settings.levels.length), [reports, sk.skills, sk.settings.levels.length]);
  const active = useMemo(() => sk.users.filter((u) => u.status === "attivo"), [sk.users]);
  const byId = useMemo(() => new Map(sk.users.map((u) => [u.id, u])), [sk.users]);
  const roles = useMemo(() => {
    const set = new Set<string>(active.map((u) => u.role).filter(Boolean));
    for (const s of sk.skills) for (const a of s.assignments) if (a.kind === "ruolo") set.add(a.target);
    for (const p of paths) for (const st of p.steps) if (st.role) set.add(st.role);
    return [...set].sort((a, b) => a.localeCompare(b, "it"));
  }, [active, sk.skills, paths]);

  const match = (userId: string, role: string, skills: Skill[] = sk.skills, assessment?: SkillAssessment): MatchResult =>
    matchCandidate(roleProfile(skills, role), observedLevels(assessment ?? assessments.find((a) => a.id === userId), fromAppraisals.get(userId)));
  const canEdit = (u?: User) => isAdmin || (!!u && allowed("skills.careers.edit", u));
  const canCreate = isAdmin || allowed("skills.careers.edit");
  const savePlan = (p: CareerPlan) => {
    const next = { ...p, updatedAt: today() };
    setPlans((prev) => (prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? next : x)) : [next, ...prev]));
  };
  const savePath = (p: CareerPath) => {
    const next = { ...p, updatedAt: today() };
    setPaths((prev) => (prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? next : x)) : [...prev, next]));
  };
  /** A new plan with actions suggested from the gaps, spread up to the target date. */
  const draftPlan = (u: User, targetRole: string, opt: { targetDate?: string; mentorId?: string; pathId?: string; skills?: Skill[]; assessment?: SkillAssessment } = {}): CareerPlan => {
    const targetDate = opt.targetDate || addMonths(today(), 12);
    const actions = suggestActions(match(u.id, targetRole, opt.skills, opt.assessment).rows, courses);
    const span = Math.max(1, Math.round((new Date(targetDate).getTime() - Date.now()) / (30 * 864e5)));
    const withDue = actions.map((a, i) => ({ ...a, due: addMonths(today(), Math.max(1, Math.round(((i + 1) * span) / (actions.length + 1)))) }));
    return { id: uid("cp"), userId: u.id, targetRole, fromRole: u.role, pathId: opt.pathId, status: "attivo", targetDate, mentorId: opt.mentorId, actions: withDue, createdAt: today(), updatedAt: today() };
  };
  return { ...sk, plans, setPlans, paths, setPaths, assessments, setAssessments, isAdmin, allowed, courses, active, byId, roles, match, canEdit, canCreate, savePlan, savePath, draftPlan };
}
type Careers = ReturnType<typeof useCareers>;

/**
 * Competenze → Piani di carriera (`/competenze/piani-carriera`; the route needs <Suspense>):
 * tab Piani (people's plans: target role, skill coverage, actions, status), tab Percorsi (career paths of
 * roles, edited with skills.manage); `?id=` opens a plan: gaps against the target role's skill profile,
 * development actions (courses of the training catalog when it has one for the skill), mentor, notes.
 */
export function CareerPlans() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const c = useCareers();
  const id = params.get("id");
  const tab = params.get("tab") === "percorsi" ? "percorsi" : "piani";
  const go = (q: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v) s.set(k, v);
    router.push(s.size ? `${pathname}?${s}` : pathname);
  };

  if (!c.hydrated) return <div className="card h-40 animate-pulse" />;
  if (id) return <PlanDetail c={c} id={id} onBack={() => go({})} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{tr("Piani di carriera")}</h1>
        <div className="inline-flex rounded-lg bg-white p-1 shadow-[0_1px_2px_rgb(16_24_40/0.06)]" role="tablist">
          {(["piani", "percorsi"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={tab === v}
              onClick={() => go({ tab: v === "percorsi" ? v : undefined })}
              className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold ${tab === v ? "bg-brand text-white" : "text-muted hover:text-ink"}`}
            >
              {v === "piani" ? tr("Piani") : tr("Percorsi")}
            </button>
          ))}
        </div>
      </div>
      {tab === "percorsi" ? <PathsTab c={c} /> : <PlansTab c={c} open={(pid) => go({ id: pid })} />}
    </div>
  );
}

/* ---------------------------------------------------------------- plans list */

function PlansTab({ c, open }: { c: Careers; open: (id: string) => void }) {
  const [status, setStatus] = useState("");
  const [team, setTeam] = useState("");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return c.plans
      .map((p) => ({ p, u: c.byId.get(p.userId) }))
      .filter(({ p, u }) => !!u && (!status ? p.status !== "completato" : p.status === status))
      .filter(({ u }) => (!team || u!.team === team) && (!needle || `${fullName(u!)} ${u!.role}`.toLowerCase().includes(needle)))
      .map(({ p, u }) => ({ p, u: u!, m: c.match(p.userId, p.targetRole), progress: planProgress(p), late: overdueActions(p).length }))
      .sort((a, b) => b.late - a.late || fullName(a.u).localeCompare(fullName(b.u), "it"));
  }, [c, status, team, q]);

  const live = c.plans.filter((p) => p.status === "attivo");
  const ready = live.filter((p) => c.match(p.userId, p.targetRole).readiness === "ora").length;
  const late = live.reduce((n, p) => n + overdueActions(p).length, 0);
  const done = c.plans.filter((p) => p.status === "completato").length;
  const teams = [...new Set(c.active.map((u) => u.team).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));

  const loadSample = () => {
    const paths = c.paths.length ? c.paths : samplePaths(c.active);
    if (!c.paths.length && c.canManage) for (const p of paths) c.savePath(p);
    // an empty library gets the sample one (built on the installation's roles), so plans have gaps
    let skills = c.skills;
    if (!skills.length && c.canManage) {
      skills = sampleSkills(c.settings, c.roles);
      c.addSkills(skills);
    }
    const assess = c.isAdmin || c.allowed("skills.succession");
    const levels: SkillAssessment[] = [];
    const picked: CareerPlan[] = [];
    for (const u of c.active) {
      if (picked.length >= 8) break;
      if (!c.canEdit(u) || c.plans.some((p) => p.userId === u.id)) continue;
      const next = nextRoles(paths, u.role)[0];
      if (!next) continue;
      // HR levels on the target role's skills, a little short of what it asks (deterministic)
      let assessment: SkillAssessment | undefined;
      if (assess && !c.assessments.some((a) => a.id === u.id)) {
        const lv: Record<string, number> = {};
        roleProfile(skills, next.role).forEach((r, i) => (lv[r.skill.id] = Math.max(1, r.expected - ((i + picked.length) % 3))));
        assessment = { id: u.id, levels: lv, updatedAt: today() };
        levels.push(assessment);
      }
      const plan = c.draftPlan(u, next.role, { pathId: next.path.id, mentorId: u.managerId, targetDate: addMonths(today(), picked.length % 2 ? 18 : 12), skills, assessment });
      // some progress already made, one action late
      plan.actions = plan.actions.map((a, i) => (i === 0 ? { ...a, status: "fatto" } : i === 1 ? { ...a, status: "in_corso", due: addMonths(today(), -1) } : a));
      picked.push(plan);
    }
    if (levels.length) c.setAssessments((prev) => [...levels, ...prev]);
    for (const p of picked) c.savePlan(p);
    c.notify(picked.length ? tr("{0} piani di esempio creati", [picked.length]) : tr("Nessuna persona con un ruolo successivo nei percorsi"));
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label={tr("Piani attivi")} value={live.length} />
        <Tile label={tr("Pronti per il ruolo obiettivo")} value={ready} />
        <Tile label={tr("Azioni in ritardo")} value={late} tone={late ? "text-red-600" : undefined} />
        <Tile label={tr("Piani completati")} value={done} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <FilterMenu
          icon={<CircleDot className="h-3.5 w-3.5" />}
          label={tr("Stato")}
          options={[{ value: "", label: tr("In corso") }, ...PLAN_STATUSES.map((s) => ({ value: s.value, label: tr(s.label) }))]}
          value={status}
          onChange={setStatus}
        />
        <FilterMenu icon={<Users className="h-3.5 w-3.5" />} label={tr("Team")} options={[{ value: "", label: tr("Tutti i team") }, ...teams.map((t) => ({ value: t, label: t }))]} value={team} onChange={setTeam} />
        <div className="relative w-full sm:w-[240px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr("Cerca una persona…")}
            className="w-full rounded-lg border border-[#e3e7ee] bg-white py-1.5 pl-9 pr-3 text-[13px] outline-none placeholder:text-faint focus:border-brand focus:ring-3 focus:ring-brand/15"
          />
        </div>
        {c.canCreate && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="btn-gradient ml-auto flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-white"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={3} /> {tr("Nuovo piano")}
          </button>
        )}
      </div>

      {!c.plans.length ? (
        <div className="card px-5 py-12 text-center">
          <p className="text-[14px] font-semibold">{tr("Nessun piano di carriera")}</p>
          {c.canCreate && (
            <button type="button" onClick={loadSample} className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-brand hover:underline">
              <Sparkles className="h-3.5 w-3.5" /> {tr("Carica dati di esempio")}
            </button>
          )}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px] text-left">
            <thead>
              <tr className="whitespace-nowrap border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
                <th className="px-4 py-2.5">{tr("Persona")}</th>
                <th className="px-3 py-2.5">{tr("Ruolo obiettivo")}</th>
                <th className="px-3 py-2.5">{tr("Competenze")}</th>
                <th className="px-3 py-2.5">{tr("Azioni")}</th>
                <th className="px-3 py-2.5">{tr("Pronto entro")}</th>
                <th className="px-3 py-2.5">{tr("Stato")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, u, m, progress, late }) => (
                <tr key={p.id} onClick={() => open(p.id)} className="cursor-pointer border-b border-line last:border-0 hover:bg-[#f8fafd]">
                  <td className="px-4 py-2.5">
                    <span className="flex items-center gap-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-[11px] font-bold text-brand">{initials(u)}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold">{fullName(u)}</span>
                        <span className="block truncate text-[11.5px] text-muted">{u.role || "—"}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-3 text-[12.5px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <ArrowRight className="h-3.5 w-3.5 text-brand" /> {p.targetRole}
                    </span>
                  </td>
                  <td className="px-3">
                    {m.measured ? (
                      <span className="flex items-center gap-2">
                        <Bar value={m.match} tone={barTone(m.match)} />
                        <span className="w-9 text-[12px] font-semibold tabular-nums">{m.match}%</span>
                        {m.readiness && <Pill cls={READY_STYLE[m.readiness]}>{tr(readinessLabel(m.readiness))}</Pill>}
                      </span>
                    ) : (
                      <span className="text-[12px] text-faint">{m.rows.length ? tr("Livelli non valutati") : tr("Nessun profilo")}</span>
                    )}
                  </td>
                  <td className="px-3">
                    {progress != null ? (
                      <span className="flex items-center gap-2">
                        <Bar value={progress} tone="bg-emerald-500" />
                        <span className="text-[12px] tabular-nums text-muted">
                          {p.actions.filter((a) => a.status === "fatto").length}/{p.actions.length}
                        </span>
                        {late > 0 && <Pill cls="bg-red-50 text-red-700">{tr("{0} in ritardo", [late])}</Pill>}
                      </span>
                    ) : (
                      <span className="text-[12px] text-faint">{tr("Nessuna azione")}</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 text-[12px] tabular-nums text-muted">{date(p.targetDate)}</td>
                  <td className="px-3">
                    <Pill cls={STATUS_STYLE[p.status]}>{tr(planStatusLabel(p.status))}</Pill>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[12.5px] text-muted">
                    {tr("Nessun piano trovato")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {creating && (
        <NewPlanModal
          c={c}
          onClose={() => setCreating(false)}
          onCreate={(p) => {
            c.savePlan(p);
            setCreating(false);
            open(p.id);
          }}
        />
      )}
    </>
  );
}

function Tile({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="card px-4 py-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-0.5 text-[20px] font-bold tabular-nums ${tone ?? ""}`}>{value}</p>
    </div>
  );
}

function NewPlanModal({ c, onClose, onCreate }: { c: Careers; onClose: () => void; onCreate: (p: CareerPlan) => void }) {
  const people = c.active.filter((u) => c.canEdit(u)).sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, "it"));
  const [userId, setUserId] = useState(people[0]?.id ?? "");
  const u = c.byId.get(userId);
  const suggested = u ? nextRoles(c.paths, u.role) : [];
  const managerRole = u?.managerId ? c.byId.get(u.managerId)?.role : undefined;
  const [role, setRole] = useState("");
  const [targetDate, setTargetDate] = useState(addMonths(today(), 12));
  const [mentorId, setMentorId] = useState("");
  const target = role || suggested[0]?.role || "";
  const existing = c.plans.find((p) => p.userId === userId && (p.status === "attivo" || p.status === "bozza"));

  return (
    <Modal
      title={tr("Nuovo piano di carriera")}
      onClose={onClose}
      width="max-w-lg"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton
            disabled={!u || !target}
            onClick={() => u && onCreate(c.draftPlan(u, target, { targetDate, mentorId: mentorId || u.managerId, pathId: suggested.find((s) => s.role === target)?.path.id }))}
          >
            {tr("Crea piano")}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={tr("Persona")}>
          <select className={inputCls} value={userId} onChange={(e) => (setUserId(e.target.value), setRole(""))}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {fullName(p)}
                {p.role ? ` · ${p.role}` : ""}
              </option>
            ))}
          </select>
        </Field>
        {existing && <p className="rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-800">{tr("Ha già un piano verso {0}.", [existing.targetRole])}</p>}
        <Field label={tr("Ruolo obiettivo")}>
          <select className={inputCls} value={target} onChange={(e) => setRole(e.target.value)}>
            {!target && <option value="">{tr("Scegli un ruolo")}</option>}
            {suggested.length > 0 && (
              <optgroup label={tr("Dai percorsi di carriera")}>
                {suggested.map((s) => (
                  <option key={s.role} value={s.role}>
                    {s.role}
                  </option>
                ))}
              </optgroup>
            )}
            {managerRole && !suggested.some((s) => s.role === managerRole) && (
              <optgroup label={tr("Ruolo del responsabile")}>
                <option value={managerRole}>{managerRole}</option>
              </optgroup>
            )}
            <optgroup label={tr("Tutti i ruoli")}>
              {c.roles
                .filter((r) => r !== u?.role)
                .map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
            </optgroup>
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tr("Pronto entro")}>
            <input type="date" className={inputCls} value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          </Field>
          <Field label={tr("Mentor")}>
            <select className={inputCls} value={mentorId} onChange={(e) => setMentorId(e.target.value)}>
              <option value="">{u?.managerId ? tr("Il responsabile") : tr("Nessuno")}</option>
              {c.active
                .filter((p) => p.id !== userId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {fullName(p)}
                  </option>
                ))}
            </select>
          </Field>
        </div>
        {u && target && <p className="text-[12px] text-muted">{tr("Le azioni di sviluppo vengono proposte dai gap di competenze verso il ruolo obiettivo.")}</p>}
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- plan detail */

function PlanDetail({ c, id, onBack }: { c: Careers; id: string; onBack: () => void }) {
  const plan = c.plans.find((p) => p.id === id);
  const u = plan ? c.byId.get(plan.userId) : undefined;
  const [deleting, setDeleting] = useState(false);
  if (!plan || !u)
    return (
      <div className="card px-5 py-10 text-center text-[13px] text-muted">
        {tr("Piano non trovato.")}{" "}
        <button type="button" onClick={onBack} className="font-semibold text-brand hover:underline">
          {tr("Torna ai piani")}
        </button>
      </div>
    );

  const editable = c.canEdit(u);
  const m = c.match(u.id, plan.targetRole);
  const progress = planProgress(plan);
  const levelName = (n: number) => c.settings.levels[Math.round(n) - 1] ?? String(n);
  const path = c.paths.find((p) => p.id === plan.pathId) ?? c.paths.find((p) => p.steps.some((s) => s.role === u.role) && p.steps.some((s) => s.role === plan.targetRole));
  const mentor = plan.mentorId ? c.byId.get(plan.mentorId) : undefined;
  const set = (patch: Partial<CareerPlan>) => c.savePlan({ ...plan, ...patch });
  const setAction = (aid: string, patch: Partial<CareerAction>) => set({ actions: plan.actions.map((a) => (a.id === aid ? { ...a, ...patch } : a)) });
  const late = new Set(overdueActions(plan).map((a) => a.id));
  const skillName = (sid?: string) => c.skills.find((s) => s.id === sid)?.name;
  const suggestions = suggestActions(m.rows, c.courses, plan.actions);

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> {tr("Piani di carriera")}
      </button>

      {/* heading */}
      <div className="card p-5">
        <div className="flex flex-wrap items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand-soft text-[15px] font-bold text-brand">{initials(u)}</span>
          <div className="min-w-0 flex-1">
            <Link href={`/azienda/utenti/${u.id}`} className="text-[17px] font-bold leading-tight hover:text-brand hover:underline">
              {fullName(u)}
            </Link>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px]">
              <span className="text-muted">{u.role || "—"}</span>
              <ArrowRight className="h-4 w-4 text-brand" />
              {editable ? (
                <select aria-label={tr("Ruolo obiettivo")} className={`${inputCls} !h-8 !w-auto !py-0 font-semibold`} value={plan.targetRole} onChange={(e) => set({ targetRole: e.target.value })}>
                  {[...new Set([plan.targetRole, ...c.roles])].map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-semibold">{plan.targetRole}</span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {editable ? (
              <select aria-label={tr("Stato")} className={`${inputCls} !h-8 !w-auto !py-0 text-[12.5px] font-semibold`} value={plan.status} onChange={(e) => set({ status: e.target.value as PlanStatus })}>
                {PLAN_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {tr(s.label)}
                  </option>
                ))}
              </select>
            ) : (
              <Pill cls={STATUS_STYLE[plan.status]}>{tr(planStatusLabel(plan.status))}</Pill>
            )}
            {editable && (
              <Tooltip label={tr("Elimina piano")}>
                <button type="button" aria-label={tr("Elimina piano")} onClick={() => setDeleting(true)} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-red-50 hover:text-red-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </Tooltip>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-4">
          <Info label={tr("Copertura competenze")}>
            {m.measured ? (
              <span className="flex items-center gap-2">
                <Bar value={m.match} tone={barTone(m.match)} />
                <span className="font-semibold tabular-nums">{m.match}%</span>
              </span>
            ) : (
              <span className="text-faint">—</span>
            )}
          </Info>
          <Info label={tr("Prontezza")}>{m.readiness ? <Pill cls={READY_STYLE[m.readiness]}>{tr(readinessLabel(m.readiness))}</Pill> : <span className="text-faint">—</span>}</Info>
          <Info label={tr("Pronto entro")}>
            {editable ? (
              <input type="date" className={`${inputCls} !h-8 !py-0`} value={plan.targetDate ?? ""} onChange={(e) => set({ targetDate: e.target.value || undefined })} />
            ) : (
              date(plan.targetDate)
            )}
          </Info>
          <Info label={tr("Mentor")}>
            {editable ? (
              <select className={`${inputCls} !h-8 !py-0`} value={plan.mentorId ?? ""} onChange={(e) => set({ mentorId: e.target.value || undefined })}>
                <option value="">{tr("Nessuno")}</option>
                {c.active
                  .filter((p) => p.id !== u.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {fullName(p)}
                    </option>
                  ))}
              </select>
            ) : mentor ? (
              fullName(mentor)
            ) : (
              "—"
            )}
          </Info>
        </div>

        {path && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-line pt-4">
            <span className="mr-1 text-[11px] font-bold uppercase tracking-wide text-muted">{path.name}</span>
            {path.steps.map((s, i) => (
              <span key={`${s.role}${i}`} className="inline-flex items-center gap-1.5">
                {i > 0 && <ArrowRight className="h-3.5 w-3.5 text-faint" />}
                <span
                  className={`rounded-full px-2.5 py-1 text-[12px] ${
                    s.role === plan.targetRole ? "bg-brand font-semibold text-white" : s.role === u.role ? "bg-[#24324a] font-semibold text-white" : "bg-canvas text-ink/80"
                  }`}
                >
                  {s.role}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {/* gaps */}
        <section className="card p-4">
          <h2 className="mb-3 text-[13px] font-semibold text-brand">{tr("Gap di competenze verso {0}", [plan.targetRole])}</h2>
          {!m.rows.length ? (
            <p className="text-[12.5px] text-muted">
              {tr("Nessuna competenza richiesta per questo ruolo.")}{" "}
              <Link href="/competenze" className="font-semibold text-brand hover:underline">
                {tr("Libreria competenze")}
              </Link>
            </p>
          ) : (
            <table className="w-full text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-line text-[10.5px] font-bold uppercase tracking-wide text-muted">
                  <th className="py-1.5">{tr("Competenza")}</th>
                  <th className="py-1.5">{tr("Richiesto")}</th>
                  <th className="py-1.5">{tr("Attuale")}</th>
                  <th className="py-1.5 text-right">{tr("Gap")}</th>
                </tr>
              </thead>
              <tbody>
                {m.rows.map((r) => (
                  <tr key={r.skill.id} className="border-b border-line last:border-0">
                    <td className="py-2 pr-2 font-semibold">{r.skill.name}</td>
                    <td className="py-2 pr-2">{tr(levelName(r.expected))}</td>
                    <td className="py-2 pr-2">
                      {r.actual ? (
                        <Tooltip label={r.actual.source === "hr" ? tr("Valutato da HR") : tr("Da {0}", [r.actual.from ?? tr("valutazione")])}>
                          <span>{tr(levelName(r.actual.level))}</span>
                        </Tooltip>
                      ) : (
                        <span className="text-faint">{tr("Non valutato")}</span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      {r.gap > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          {Array.from({ length: Math.min(5, Math.ceil(r.gap)) }, (_, i) => (
                            <span key={i} className="h-2 w-2 rounded-full bg-amber-500" />
                          ))}
                        </span>
                      ) : (
                        <span className="text-[11.5px] font-semibold text-emerald-700">{tr("Coperta")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* actions */}
        <section className="card p-4">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 className="text-[13px] font-semibold text-brand">{tr("Azioni di sviluppo")}</h2>
            {progress != null && (
              <span className="flex items-center gap-2 text-[12px] text-muted">
                <Bar value={progress} tone="bg-emerald-500" />
                {progress}%
              </span>
            )}
            {editable && (
              <span className="ml-auto flex items-center gap-1">
                {suggestions.length > 0 && (
                  <GhostButton className="inline-flex items-center gap-1.5" onClick={() => set({ actions: [...plan.actions, ...suggestions] })}>
                    <Sparkles className="h-3.5 w-3.5" /> {tr("Suggerisci ({0})", [suggestions.length])}
                  </GhostButton>
                )}
                <GhostButton
                  className="inline-flex items-center gap-1.5"
                  onClick={() => set({ actions: [...plan.actions, { id: uid("ca"), kind: "progetto", title: "", status: "da_fare", due: plan.targetDate }] })}
                >
                  <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi")}
                </GhostButton>
              </span>
            )}
          </div>
          {!plan.actions.length ? (
            <p className="py-4 text-center text-[12.5px] text-muted">{tr("Nessuna azione di sviluppo.")}</p>
          ) : (
            <div className="space-y-2">
              {plan.actions.map((a) => (
                <div key={a.id} className={`rounded-xl border px-3 py-2 ${late.has(a.id) ? "border-red-200 bg-red-50/40" : "border-line"}`}>
                  {editable ? (
                    <div className="grid gap-2 sm:grid-cols-[136px_minmax(0,1fr)_136px_auto]">
                      <select aria-label={tr("Tipo")} className={`${inputCls} !h-8 !py-0 text-[12px]`} value={a.kind} onChange={(e) => setAction(a.id, { kind: e.target.value as CareerAction["kind"] })}>
                        {ACTION_KINDS.map((k) => (
                          <option key={k.value} value={k.value}>
                            {tr(k.label)}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label={tr("Azione")}
                        className={`${inputCls} !h-8 !py-0 text-[12.5px] font-semibold`}
                        value={a.title}
                        placeholder={tr("es. Guidare il progetto di miglioramento del reparto")}
                        onChange={(e) => setAction(a.id, { title: e.target.value })}
                      />
                      <input aria-label={tr("Scadenza")} type="date" className={`${inputCls} !h-8 !py-0 text-[12px]`} value={a.due ?? ""} onChange={(e) => setAction(a.id, { due: e.target.value || undefined })} />
                      <Tooltip label={tr("Rimuovi")}>
                        <button
                          type="button"
                          aria-label={tr("Rimuovi")}
                          onClick={() => set({ actions: plan.actions.filter((x) => x.id !== a.id) })}
                          className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                    </div>
                  ) : (
                    <p className="text-[12.5px]">
                      <span className="font-semibold">{a.title || "—"}</span>
                      <span className="text-muted">
                        {" "}
                        · {tr(actionKindLabel(a.kind))} · {date(a.due)}
                      </span>
                    </p>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px]">
                    {editable ? (
                      <select aria-label={tr("Competenza")} className="h-6 rounded border border-line bg-white px-1 text-[11.5px] text-muted outline-none focus:border-brand" value={a.skillId ?? ""} onChange={(e) => setAction(a.id, { skillId: e.target.value || undefined })}>
                        <option value="">{tr("Nessuna competenza")}</option>
                        {c.skills.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      skillName(a.skillId) && <span className="rounded-full bg-canvas px-2 py-0.5 text-muted">{skillName(a.skillId)}</span>
                    )}
                    {a.courseId && <span className="rounded-full bg-brand-soft px-2 py-0.5 font-semibold text-brand">{tr("Catalogo formazione")}</span>}
                    {late.has(a.id) && <span className="font-semibold text-red-600">{tr("In ritardo")}</span>}
                    <span className="ml-auto inline-flex rounded-lg bg-canvas p-0.5" role="radiogroup" aria-label={tr("Stato")}>
                      {ACTION_STATUSES.map((s) => (
                        <button
                          key={s.value}
                          type="button"
                          role="radio"
                          aria-checked={a.status === s.value}
                          disabled={!editable}
                          onClick={() => setAction(a.id, { status: s.value })}
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${a.status === s.value ? `bg-white shadow-sm ${ACTION_STYLE[s.value]}` : "text-faint enabled:hover:text-ink"}`}
                        >
                          {tr(s.label)}
                        </button>
                      ))}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="card p-4">
        <h2 className="mb-2 text-[13px] font-semibold text-brand">{tr("Note")}</h2>
        {editable ? (
          <textarea className={`${inputCls} min-h-[80px]`} value={plan.note ?? ""} onChange={(e) => set({ note: e.target.value || undefined })} placeholder={tr("Aspirazioni della persona, accordi presi, prossimo colloquio…")} />
        ) : (
          <p className="whitespace-pre-wrap text-[12.5px] text-muted">{plan.note || "—"}</p>
        )}
      </section>

      {deleting && (
        <Modal
          title={tr("Eliminare il piano?")}
          onClose={() => setDeleting(false)}
          width="max-w-md"
          footer={
            <>
              <GhostButton onClick={() => setDeleting(false)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  c.setPlans((prev) => prev.filter((p) => p.id !== plan.id));
                  c.notify(tr("Piano eliminato"));
                  onBack();
                }}
              >
                {tr("Elimina")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{tr("Il piano di carriera di {0} verso {1} sarà eliminato.", [fullName(u), plan.targetRole])}</p>
        </Modal>
      )}
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="block text-[10.5px] font-bold uppercase tracking-wide text-muted">{label}</span>
      <span className="mt-1 block text-[13px]">{children}</span>
    </div>
  );
}

/* ---------------------------------------------------------------- paths */

function PathsTab({ c }: { c: Careers }) {
  const [editing, setEditing] = useState<CareerPath | null>(null);
  const [deleting, setDeleting] = useState<CareerPath | null>(null);
  const count = (role: string) => c.active.filter((u) => u.role === role).length;
  const plansTo = (role: string) => c.plans.filter((p) => p.targetRole === role && p.status === "attivo").length;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12.5px] text-muted">{tr("{0} percorsi", [c.paths.length])}</span>
        {c.canManage && (
          <span className="ml-auto flex items-center gap-2">
            {!c.paths.length && (
              <GhostButton className="inline-flex items-center gap-1.5" onClick={() => samplePaths(c.active).forEach(c.savePath)}>
                <Sparkles className="h-3.5 w-3.5" /> {tr("Proponi dall'organigramma")}
              </GhostButton>
            )}
            <button
              type="button"
              onClick={() => setEditing({ id: uid("cpath"), name: "", steps: [{ role: "" }, { role: "" }], updatedAt: today() })}
              className="btn-gradient flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-white"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={3} /> {tr("Nuovo percorso")}
            </button>
          </span>
        )}
      </div>

      {!c.paths.length ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessun percorso di carriera.")}</div>
      ) : (
        <div className="space-y-3">
          {c.paths.map((p) => (
            <div key={p.id} className="card p-4">
              <div className="mb-3 flex items-center gap-2">
                <h2 className="text-[13.5px] font-semibold">{p.name}</h2>
                {c.canManage && (
                  <span className="ml-auto flex items-center gap-0.5">
                    <GhostButton onClick={() => setEditing(p)}>{tr("Modifica")}</GhostButton>
                    <Tooltip label={tr("Elimina percorso")}>
                      <button type="button" aria-label={tr("Elimina percorso")} onClick={() => setDeleting(p)} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-red-50 hover:text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </Tooltip>
                  </span>
                )}
              </div>
              <div className="thin-scroll flex items-stretch gap-0 overflow-x-auto pb-1">
                {p.steps.map((s, i) => (
                  <div key={`${s.role}${i}`} className="flex items-stretch">
                    {i > 0 && (
                      <span className="flex w-10 shrink-0 items-center justify-center">
                        <ArrowRight className="h-4 w-4 text-faint" />
                      </span>
                    )}
                    <div className="w-[190px] shrink-0 rounded-xl border border-line bg-[#fbfcfe] px-3 py-2.5">
                      <span className="block text-[10.5px] font-bold uppercase tracking-wide text-faint">{tr("Livello {0}", [i + 1])}</span>
                      <span className="mt-0.5 block truncate text-[13px] font-semibold">{s.role || "—"}</span>
                      <span className="mt-1 block text-[11.5px] text-muted">
                        {tr("{0} persone", [count(s.role)])}
                        {plansTo(s.role) > 0 && ` · ${tr("{0} in crescita", [plansTo(s.role)])}`}
                      </span>
                      {s.years != null && i < p.steps.length - 1 && <span className="block text-[11px] text-faint">{tr("circa {0} anni", [s.years])}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <PathModal
          path={editing}
          roles={c.roles}
          onClose={() => setEditing(null)}
          onSave={(p) => {
            c.savePath(p);
            setEditing(null);
            c.notify(tr("Percorso salvato"));
          }}
        />
      )}
      {deleting && (
        <Modal
          title={tr("Eliminare il percorso?")}
          onClose={() => setDeleting(null)}
          width="max-w-md"
          footer={
            <>
              <GhostButton onClick={() => setDeleting(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  c.setPaths((prev) => prev.filter((x) => x.id !== deleting.id));
                  setDeleting(null);
                  c.notify(tr("Percorso eliminato"));
                }}
              >
                {tr("Elimina")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{tr("I piani di carriera già creati restano.")}</p>
        </Modal>
      )}
    </>
  );
}

function PathModal({ path, roles, onClose, onSave }: { path: CareerPath; roles: string[]; onClose: () => void; onSave: (p: CareerPath) => void }) {
  const [name, setName] = useState(path.name);
  const [steps, setSteps] = useState(path.steps);
  const clean = steps.filter((s) => s.role.trim());
  const ok = clean.length >= 2;
  const move = (i: number, d: number) =>
    setSteps((prev) => {
      const n = [...prev];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });

  return (
    <Modal
      title={path.name ? tr("Modifica percorso") : tr("Nuovo percorso")}
      onClose={onClose}
      width="max-w-lg"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton disabled={!ok} onClick={() => onSave({ ...path, name: name.trim() || `${tr("Percorso")} ${clean[clean.length - 1].role}`, steps: clean.map((s) => ({ ...s, role: s.role.trim() })) })}>
            {tr("Salva")}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={tr("Nome")}>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("es. Percorso tecnico")} />
        </Field>
        <div>
          <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Ruoli, dal primo all'ultimo")}</span>
          <datalist id="career-roles">
            {roles.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
          <div className="space-y-1.5">
            {steps.map((s, i) => (
              <div key={i} className="grid grid-cols-[20px_minmax(0,1fr)_96px_auto] items-center gap-2">
                <span className="text-right text-[12px] font-semibold tabular-nums text-muted">{i + 1}.</span>
                <input list="career-roles" aria-label={tr("Ruolo")} className={inputCls} value={s.role} onChange={(e) => setSteps((prev) => prev.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))} placeholder={tr("Ruolo")} />
                <input
                  type="number"
                  min={0}
                  aria-label={tr("Anni")}
                  className={inputCls}
                  value={s.years ?? ""}
                  disabled={i === steps.length - 1}
                  placeholder={tr("anni")}
                  onChange={(e) => setSteps((prev) => prev.map((x, j) => (j === i ? { ...x, years: e.target.value === "" ? undefined : Number(e.target.value) } : x)))}
                />
                <span className="flex items-center">
                  <Tooltip label={tr("Sposta su")}>
                    <button type="button" aria-label={tr("Sposta su")} disabled={i === 0} onClick={() => move(i, -1)} className="grid h-7 w-6 place-items-center text-muted hover:text-ink disabled:opacity-30">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip label={tr("Sposta giù")}>
                    <button type="button" aria-label={tr("Sposta giù")} disabled={i === steps.length - 1} onClick={() => move(i, 1)} className="grid h-7 w-6 place-items-center text-muted hover:text-ink disabled:opacity-30">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip label={tr("Rimuovi")}>
                    <button type="button" aria-label={tr("Rimuovi")} disabled={steps.length <= 2} onClick={() => setSteps((prev) => prev.filter((_, j) => j !== i))} className="grid h-7 w-7 place-items-center text-muted hover:text-red-600 disabled:opacity-30">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                </span>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setSteps((prev) => [...prev, { role: "" }])} className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-semibold text-brand hover:underline">
            <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi ruolo")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
