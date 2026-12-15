"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, CheckCheck, FileText, Loader2, RotateCcw, Sparkles } from "lucide-react";
import { Badge, GhostButton, PrimaryButton, Tooltip, companyContext, inputCls, tr, useData, useOrg } from "@spark/core";
import type { ComparisonRow } from "../lib/analysis/GapGroupAnalyzer";
import type { Employee } from "../lib/models/Employee";
import {
  CRITERIA,
  DEFAULT_WEIGHTS,
  MAX_BANDS,
  MIN_BANDS,
  bandName,
  bandOf,
  bandRange,
  equalValueBands,
  estimateScores,
  roleId,
  roleScore,
  rolesOf,
  type CriteriaWeights,
  type Criterion,
  type RoleProfileDoc,
  type RoleScores,
  type RoleWeightDoc,
} from "../lib/roleWeights";
import { useCriteriaWeights, useRoleProfiles, useRoleWeights } from "../store";
import { JOB_FAMILIES, STD_LEVELS, STD_LEVEL_HINTS, type Confidence, type RoleLevelDoc } from "../lib/leveling";
import { useLeveling } from "./levelRunner";
import { eur, gap, gapTone } from "./format";
import { ExpandToggle, GroupPeople, type PersonOpener } from "./GroupPeople";
import type { RgaSelection } from "../lib/analysis/RgaComponents";

const AI_ERRORS: Record<string, string> = {
  ai_config: "Servizio AI non configurato: manca la chiave ANTHROPIC_API_KEY sul server.",
  ai: "La proposta AI non è riuscita. Riprova tra poco.",
  rate: "Troppe richieste ravvicinate: riprova tra qualche minuto.",
  forbidden: "Non hai il permesso di modificare la pesatura dei ruoli.",
  body: "Elenco dei ruoli non valido (massimo 400 ruoli).",
};

type Status = "stima" | "ai" | "confermato";
const STATUS: Record<Status, { label: string; tone: "grey" | "blue" | "navy"; hint: string }> = {
  stima: { label: "Stima automatica", tone: "grey", hint: "Calcolata da livello CCNL e parole del titolo: falla proporre all'AI o correggila." },
  ai: { label: "Proposta AI", tone: "blue", hint: "Da rivedere e confermare." },
  confermato: { label: "Confermato", tone: "navy", hint: "Pesatura validata dall'azienda." },
};

/** Scores of every role: the saved weighting, else the keyword estimate. */
function useRoleTable(people: Employee[]) {
  const { weights: saved, upsert } = useRoleWeights();
  const { weights, bandCount } = useCriteriaWeights();
  const roles = useMemo(() => rolesOf(people), [people]);
  const key = JSON.stringify(weights);
  const rows = useMemo(
    () =>
      roles.map((r) => {
        const doc = saved.get(r.role);
        const scores = doc?.scores ?? estimateScores(r.role, r.people);
        const status: Status = !doc ? "stima" : doc.confirmed ? "confermato" : "ai";
        return { ...r, doc, scores, status, score: roleScore(scores, weights) };
      }),
    // weights change by value (settings doc)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roles, saved, key],
  );
  return { rows, upsert, bandCount };
}

/** Gender gap per job-grading band of a population, with how many roles are still unconfirmed. */
export function useEqualValueBands(people: Employee[], getSalary: (p: Employee) => number | null) {
  const { rows, bandCount } = useRoleTable(people);
  const scores = useMemo(() => new Map(rows.map((r) => [r.role, r.score])), [rows]);
  const bands = useMemo(() => equalValueBands(people, (role) => scores.get(role), getSalary, bandCount), [people, scores, getSalary, bandCount]);
  return { bands, bandCount, roles: rows.length, unconfirmed: rows.filter((r) => r.status !== "confermato").length };
}

/** Editor of the criteria weights (sum 100). */
function WeightsEditor({ canManage }: { canManage: boolean }) {
  const { weights, setWeights, bandCount, setBandCount } = useCriteriaWeights();
  const [draft, setDraft] = useState<CriteriaWeights>(weights);
  const [prev, setPrev] = useState(weights);
  if (JSON.stringify(prev) !== JSON.stringify(weights)) {
    setPrev(weights);
    setDraft(weights);
  }
  const total = CRITERIA.reduce((n, c) => n + (draft[c.id] || 0), 0);
  const changed = JSON.stringify(draft) !== JSON.stringify(weights);
  const isDefault = JSON.stringify(weights) === JSON.stringify(DEFAULT_WEIGHTS);
  return (
    <div className="card px-4 py-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label className="inline-block w-[110px]">
            <span className="mb-1 block whitespace-nowrap text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Numero di fasce")}</span>
            <select
              disabled={!canManage}
              value={bandCount}
              onChange={(e) => setBandCount(Number(e.target.value))}
              className="w-full rounded-lg border border-[#dfe3ea] bg-white px-2 py-1.5 text-[12.5px] tabular-nums outline-none focus:border-brand disabled:bg-canvas"
            >
              {Array.from({ length: MAX_BANDS - MIN_BANDS + 1 }, (_, i) => i + MIN_BANDS).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="pb-2 text-[12.5px] font-semibold">{tr("Pesi dei fattori")}</p>
        {CRITERIA.map((c) => (
          <label key={c.id} className="w-[110px]">
            <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr(c.label)}</span>
            <span className="relative block">
              <input
                type="number"
                min={0}
                max={100}
                disabled={!canManage}
                value={draft[c.id]}
                onChange={(e) => setDraft((d) => ({ ...d, [c.id]: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) }))}
                className="w-full rounded-lg border border-[#dfe3ea] bg-white py-1.5 pl-2 pr-6 text-[12.5px] tabular-nums outline-none focus:border-brand disabled:bg-canvas"
              />
              <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11.5px] text-muted">%</span>
            </span>
          </label>
        ))}
        <div className="flex items-center gap-2">
          <span className={`text-[12.5px] font-semibold tabular-nums ${total === 100 ? "text-emerald-700" : "text-red-600"}`}>{tr("Totale {0}%", [total])}</span>
          {canManage && changed && (
            <PrimaryButton disabled={total !== 100} onClick={() => setWeights(draft)}>
              {tr("Applica")}
            </PrimaryButton>
          )}
          {canManage && !isDefault && !changed && (
            <Tooltip label={tr("Ripristina 30 / 40 / 20 / 10")}>
              <button
                type="button"
                aria-label={tr("Ripristina 30 / 40 / 20 / 10")}
                onClick={() => setWeights(DEFAULT_WEIGHTS)}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  );
}

type SortKey = "ruolo" | Criterion | "punti" | "fascia" | "stato";
type SortRow = { role: string; scores: RoleScores; score: number; status: Status };
const STATUS_ORDER: Status[] = ["stima", "ai", "confermato"];

function compareRows(a: SortRow, b: SortRow, key: SortKey) {
  if (key === "ruolo") return a.role.localeCompare(b.role, "it");
  if (key === "stato") return STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status);
  // a band is a range of points: same order
  if (key === "punti" || key === "fascia") return a.score - b.score;
  return a.scores[key] - b.scores[key];
}

/** Column label that sorts the list (arrow = current direction). */
function SortLabel({ label, dir, onClick }: { label: string; dir: 0 | 1 | -1; onClick: () => void }) {
  const Icon = dir === 1 ? ArrowUp : ArrowDown;
  return (
    <button type="button" onClick={onClick} className={`group inline-flex items-center gap-0.5 uppercase hover:text-ink ${dir ? "text-ink" : ""}`}>
      {tr(label)}
      <Icon className={`h-3 w-3 shrink-0 ${dir ? "" : "opacity-0 group-hover:opacity-50"}`} />
    </button>
  );
}

/** Job evaluation of the company's roles: AI proposal, review, confirmation (art. 4 of the directive). */
export function RoleWeightsView({ people, canManage }: { people: Employee[]; canManage: boolean }) {
  const { rows, upsert, bandCount } = useRoleTable(people);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const shown = sort ? [...rows].sort((a, b) => compareRows(a, b, sort.key) * sort.dir || a.role.localeCompare(b.role, "it")) : rows;
  // first click: from the highest (names and status from the first), then the other way
  const sortBy = (key: SortKey) => setSort((s) => (s?.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "ruolo" || key === "stato" ? 1 : -1 }));
  const head = (key: SortKey, label: string) => <SortLabel label={label} dir={sort?.key === key ? sort.dir : 0} onClick={() => sortBy(key)} />;
  const ariaSort = (key: SortKey) => (sort?.key !== key ? undefined : sort.dir === 1 ? "ascending" : "descending");
  const { weights } = useCriteriaWeights();
  const email = useData().viewer?.email;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "warn" } | null>(null);
  // the company's profile (welcome wizard) tailors the AI proposals
  const org = useOrg();
  // (apps with the welcome wizard only: elsewhere the profile is empty and nothing is sent)
  const company = Object.keys(org.profile).length ? companyContext(org.sector, org.profile) : undefined;

  const save = (role: string, scores: RoleScores, patch: Partial<RoleWeightDoc>) =>
    ({ id: roleId(role), role, scores, source: "manuale", confirmed: true, updatedAt: new Date().toISOString(), updatedBy: email, ...patch }) as RoleWeightDoc;

  const { profiles, upsert: upsertProfiles } = useRoleProfiles();
  const [enriching, setEnriching] = useState(false);
  const [openProfile, setOpenProfile] = useState<string | null>(null);
  const withoutProfile = rows.filter((r) => !profiles.get(r.role));
  const pending = rows.filter((r) => r.status !== "confermato");

  /** Job descriptions and required skills written by the AI for the roles without a profile. */
  const enrich = async () => {
    const todo = withoutProfile.length ? withoutProfile : rows;
    setEnriching(true);
    setMessage(null);
    const r = await fetch("/api/transparency/role-profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company, roles: todo.map(({ role, level, ccnl, qualification, description }) => ({ role, level, ccnl, qualification, description })) }),
    }).catch(() => null);
    const body = (await r?.json().catch(() => ({}))) as { roles?: { role: string; description: string; skills: string[] }[]; error?: string };
    setEnriching(false);
    if (!r?.ok || !body.roles) {
      setMessage({ text: tr(AI_ERRORS[body?.error ?? "ai"] ?? AI_ERRORS.ai), tone: "warn" });
      return;
    }
    const now = new Date().toISOString();
    upsertProfiles(body.roles.map((x) => ({ id: roleId(x.role), role: x.role, description: x.description, skills: x.skills, source: "ai", updatedAt: now, updatedBy: email })));
    setMessage({ text: tr("{0} profili scritti dall'AI: la proposta dei punteggi li userà.", [body.roles.length]), tone: "ok" });
  };
  const proposals = rows.filter((r) => r.status === "ai");

  // standard leveling (family + level shared by every company): proposals, review, confirmation
  const leveling = useLeveling();
  const levelInputs = leveling.inputs;
  const levelRows = useMemo(() => new Map(levelInputs(people).map((r) => [r.role, r])), [levelInputs, people]);
  const levelProposals = rows.map((r) => leveling.levels.get(r.role)).filter((d): d is RoleLevelDoc => !!d && !d.confirmed);
  const sureProposals = levelProposals.filter((d) => d.confidence === "alta");
  const unleveled = rows.filter((r) => !leveling.levels.get(r.role));
  const confirmLevels = (docs: RoleLevelDoc[]) => leveling.upsert(docs.map((d) => ({ ...d, confirmed: true, updatedAt: new Date().toISOString(), updatedBy: email })));
  const setLevel = (role: string, patch: { family?: string; level?: string }) => {
    const cur = leveling.levelOf(levelRows.get(role) ?? { role });
    leveling.upsert([
      { id: roleId(role), role, family: patch.family ?? cur.family, level: patch.level ?? cur.level, confidence: "alta", source: "manuale", confirmed: true, updatedAt: new Date().toISOString(), updatedBy: email },
    ]);
  };
  const proposeLevels = async () => {
    setMessage(null);
    const res = await leveling.propose(people, unleveled.length ? undefined : rows.filter((r) => !leveling.levels.get(r.role)?.confirmed).map((r) => r.role));
    setMessage(
      res.ok
        ? { text: tr("{0} ruoli livellati: rivedi family e livello e conferma.", [res.count]), tone: "ok" }
        : { text: tr(AI_ERRORS[res.error] ?? AI_ERRORS.ai), tone: "warn" },
    );
  };

  const propose = async () => {
    const todo = pending.length ? pending : rows;
    setBusy(true);
    setMessage(null);
    const r = await fetch("/api/transparency/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // the role profile (job description, required skills) makes the weighting more accurate
      body: JSON.stringify({
        company,
        roles: todo.map(({ role, n, level, ccnl, qualification, description }) => {
          const p = profiles.get(role);
          return { role, n, level, ccnl, qualification, description: p?.description || description, skills: p?.skills };
        }),
      }),
    }).catch(() => null);
    const body = (await r?.json().catch(() => ({}))) as { roles?: { role: string; scores: RoleScores; rationale: string }[]; error?: string };
    setBusy(false);
    if (!r?.ok || !body.roles) {
      setMessage({ text: tr(AI_ERRORS[body?.error ?? "ai"] ?? AI_ERRORS.ai), tone: "warn" });
      return;
    }
    upsert(body.roles.map((x) => save(x.role, x.scores, { rationale: x.rationale, source: "ai", confirmed: false })));
    setMessage({ text: tr("{0} ruoli pesati dall'AI: rivedi i punteggi e conferma.", [body.roles.length]), tone: "ok" });
  };

  if (!rows.length) return <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Il file non ha la colonna del ruolo: senza ruoli non si può fare la pesatura.")}</div>;

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-start gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold">{tr("Pesatura dei ruoli")}</p>
          <p className="mt-1 text-[12px] font-semibold">
            {tr("{0} ruoli · {1} confermati · {2} da rivedere", [rows.length, rows.length - pending.length, pending.length])}
            <span className="font-normal text-muted"> · {tr("{0} con profilo", [rows.length - withoutProfile.length])}</span>
            <span className="font-normal text-muted"> · {tr("{0} livelli confermati", [rows.filter((r) => leveling.levels.get(r.role)?.confirmed).length])}</span>
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {sureProposals.length > 0 && (
              <GhostButton onClick={() => confirmLevels(sureProposals)} className="flex items-center gap-1.5">
                <CheckCheck className="h-3.5 w-3.5" /> {tr("Conferma i livelli ad alta confidenza ({0})", [sureProposals.length])}
              </GhostButton>
            )}
            <GhostButton disabled={leveling.busy} onClick={() => void proposeLevels()} className="flex items-center gap-1.5">
              {leveling.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {unleveled.length ? tr("Proponi i livelli con AI ({0})", [unleveled.length]) : tr("Rilivella con AI")}
            </GhostButton>
            {proposals.length > 0 && (
              <GhostButton
                onClick={() => upsert(proposals.map((r) => ({ ...r.doc!, confirmed: true, updatedAt: new Date().toISOString(), updatedBy: email })))}
                className="flex items-center gap-1.5"
              >
                <CheckCheck className="h-3.5 w-3.5" /> {tr("Conferma le proposte")}
              </GhostButton>
            )}
            <GhostButton disabled={enriching} onClick={() => void enrich()} className="flex items-center gap-1.5">
              {enriching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
              {withoutProfile.length ? tr("Arricchisci profili con AI ({0})", [withoutProfile.length]) : tr("Riscrivi i profili con AI")}
            </GhostButton>
            <PrimaryButton disabled={busy} onClick={() => void propose()} className="flex items-center gap-1.5">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {pending.length ? tr("Proponi con AI ({0})", [pending.length]) : tr("Ripesa tutto con AI")}
            </PrimaryButton>
          </div>
        )}
      </div>
      {message && (
        <div className={`rounded-xl border px-3 py-2 text-[12.5px] font-semibold ${message.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          {message.text}
        </div>
      )}
      <WeightsEditor canManage={canManage} />

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1120px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
              <th aria-sort={ariaSort("ruolo")} className="px-3 py-2.5 pl-4">{head("ruolo", "Ruolo")}</th>
              {CRITERIA.map((c) => (
                <th key={c.id} aria-sort={ariaSort(c.id)} className="px-2 py-2.5 text-center">
                  <Tooltip label={`${tr(c.hint)} · ${tr("peso {0}%", [weights[c.id]])}`}>
                    <span>{head(c.id, c.label)}</span>
                  </Tooltip>
                </th>
              ))}
              <th aria-sort={ariaSort("punti")} className="px-3 py-2.5 text-right">{head("punti", "Punti")}</th>
              <th aria-sort={ariaSort("fascia")} className="px-3 py-2.5 text-center">{head("fascia", "Fascia")}</th>
              <th aria-sort={ariaSort("stato")} className="px-3 py-2.5">{head("stato", "Stato")}</th>
              <th className="px-3 py-2.5">{tr("Family")}</th>
              <th className="px-3 py-2.5 pr-4">{tr("Livello standard")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const [lo, hi] = bandRange(bandOf(r.score, bandCount), bandCount);
              const s = STATUS[r.status];
              return (
                <Fragment key={r.role}>
                <tr className="border-b border-line align-top text-[12.5px] last:border-0 hover:bg-[#f8fafd]">
                  <td className="max-w-[320px] px-3 py-2 pl-4">
                    <p className="font-semibold">{r.role}</p>
                    <p className="text-[11.5px] text-muted">
                      {tr("{0} persone", [r.n])}
                      {r.level && ` · ${r.level}`}
                      {r.qualification && ` · ${r.qualification}`}
                    </p>
                    {r.doc?.rationale && <p className="mt-0.5 text-[11.5px] text-faint">{r.doc.rationale}</p>}
                    <button
                      type="button"
                      aria-expanded={openProfile === r.role}
                      onClick={() => setOpenProfile(openProfile === r.role ? null : r.role)}
                      className="mt-0.5 inline-flex items-center gap-1 text-[11.5px] font-semibold text-brand hover:underline"
                    >
                      <FileText className="h-3 w-3" />
                      {profiles.get(r.role) ? tr("Profilo · {0} competenze", [profiles.get(r.role)!.skills.length]) : tr("Aggiungi profilo")}
                    </button>
                  </td>
                  {CRITERIA.map((c) => (
                    <td key={c.id} className="px-2 py-2 text-center">
                      <select
                        aria-label={`${tr(c.label)} · ${r.role}`}
                        disabled={!canManage}
                        value={r.scores[c.id]}
                        onChange={(e) => upsert([save(r.role, { ...r.scores, [c.id]: Number(e.target.value) }, { rationale: r.doc?.rationale })])}
                        className="rounded-md border border-[#dfe3ea] bg-white px-1.5 py-1 text-[12.5px] tabular-nums outline-none focus:border-brand disabled:bg-transparent"
                      >
                        {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.score}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-center tabular-nums text-muted">
                    {tr(bandName(bandOf(r.score, bandCount)))} · {lo}–{hi}
                  </td>
                  <td className="px-3 py-2 pr-4">
                    <Tooltip label={tr(s.hint)}>
                      <Badge tone={s.tone}>{tr(s.label)}</Badge>
                    </Tooltip>
                    {canManage && r.status === "ai" && (
                      <button
                        type="button"
                        onClick={() => upsert([{ ...r.doc!, confirmed: true, updatedAt: new Date().toISOString(), updatedBy: email }])}
                        className="mt-1 block text-[11.5px] font-semibold text-brand hover:underline"
                      >
                        {tr("Conferma")}
                      </button>
                    )}
                  </td>
                  <LevelCells
                    role={r.role}
                    value={leveling.levelOf(levelRows.get(r.role) ?? r)}
                    canManage={canManage}
                    onChange={(patch) => setLevel(r.role, patch)}
                    onConfirm={(d) => confirmLevels([d])}
                  />
                </tr>
                {openProfile === r.role && (
                  <tr className="border-b border-line bg-[#fafbfd]">
                    <td colSpan={CRITERIA.length + 6} className="px-4 py-3">
                      <ProfileEditor
                        key={r.role}
                        role={r.role}
                        profile={profiles.get(r.role)}
                        canManage={canManage}
                        onSave={(p) => {
                          upsertProfiles([{ id: roleId(r.role), role: r.role, ...p, source: "manuale", updatedAt: new Date().toISOString(), updatedBy: email }]);
                          setOpenProfile(null);
                        }}
                      />
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const LEVEL_STATUS: Record<"stima" | "ai" | "confermato", { label: string; tone: "grey" | "blue" | "navy"; hint: string }> = {
  stima: { label: "Stima automatica", tone: "grey", hint: "Dedotto da qualifica, titolo e riporti: fallo proporre all'AI o correggilo." },
  ai: { label: "Proposta AI", tone: "blue", hint: "Da rivedere e confermare." },
  confermato: { label: "Confermato", tone: "navy", hint: "Livello validato dall'azienda: usato nei benchmark per livello." },
};
const CONFIDENCE_LABEL: Record<Confidence, string> = { alta: "Confidenza alta", media: "Confidenza media", bassa: "Confidenza bassa" };

/** Family and standard level of a role: selects, status and one-click confirmation. */
function LevelCells({
  role,
  value,
  canManage,
  onChange,
  onConfirm,
}: {
  role: string;
  value: { family: string; level: string; doc?: RoleLevelDoc };
  canManage: boolean;
  onChange: (patch: { family?: string; level?: string }) => void;
  onConfirm: (d: RoleLevelDoc) => void;
}) {
  const d = value.doc;
  const status = !d ? "stima" : d.confirmed ? "confermato" : "ai";
  const s = LEVEL_STATUS[status];
  const sel = "rounded-md border border-[#dfe3ea] bg-white px-1.5 py-1 text-[12.5px] outline-none focus:border-brand disabled:bg-transparent";
  return (
    <>
      <td className="px-3 py-2">
        <select aria-label={`${tr("Family")} · ${role}`} disabled={!canManage} value={value.family} onChange={(e) => onChange({ family: e.target.value })} className={`${sel} max-w-[150px]`}>
          {JOB_FAMILIES.map((f) => (
            <option key={f} value={f}>
              {tr(f)}
            </option>
          ))}
        </select>
      </td>
      <td className="px-3 py-2 pr-4">
        <Tooltip label={tr(STD_LEVEL_HINTS[value.level] ?? "")}>
          <select aria-label={`${tr("Livello standard")} · ${role}`} disabled={!canManage} value={value.level} onChange={(e) => onChange({ level: e.target.value })} className={`${sel} tabular-nums`}>
            {STD_LEVELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </Tooltip>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <Tooltip label={[tr(s.hint), d?.reason].filter(Boolean).join(" · ")}>
            <span>
              <Badge tone={s.tone}>{tr(s.label)}</Badge>
            </span>
          </Tooltip>
          {d && !d.confirmed && <span className="text-[11px] text-muted">{tr(CONFIDENCE_LABEL[d.confidence])}</span>}
          {canManage && d && !d.confirmed && (
            <button type="button" onClick={() => onConfirm(d)} className="text-[11.5px] font-semibold text-brand hover:underline">
              {tr("Conferma")}
            </button>
          )}
        </div>
      </td>
    </>
  );
}

/** Job description and required skills of a role, edited by HR. */
function ProfileEditor({ role, profile, canManage, onSave }: { role: string; profile?: RoleProfileDoc; canManage: boolean; onSave: (p: { description: string; skills: string[] }) => void }) {
  const [description, setDescription] = useState(profile?.description ?? "");
  const [skills, setSkills] = useState((profile?.skills ?? []).join("\n"));
  const list = skills
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  return (
    <div className="grid gap-3 md:grid-cols-[2fr_1fr]">
      <label className="block">
        <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">
          {tr("Job description")} · {role}
          {profile && <span className="ml-1.5 normal-case">{profile.source === "ai" ? tr("(scritta dall'AI)") : tr("(modificata)")}</span>}
        </span>
        <textarea disabled={!canManage} className={`${inputCls} min-h-[110px]`} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className="block">
        <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Competenze richieste (una per riga)")}</span>
        <textarea disabled={!canManage} className={`${inputCls} min-h-[110px]`} value={skills} onChange={(e) => setSkills(e.target.value)} />
      </label>
      {canManage && (
        <div className="flex justify-end md:col-span-2">
          <PrimaryButton disabled={!description.trim() && !list.length} onClick={() => onSave({ description: description.trim(), skills: list.slice(0, 10) })}>
            {tr("Salva profilo")}
          </PrimaryButton>
        </div>
      )}
    </div>
  );
}

function StatusDot({ row }: { row: ComparisonRow }) {
  if (row.insufficientSample) return <span className="text-[11.5px] text-muted">{tr("campione ridotto")}</span>;
  const c = row.status === "red" ? "bg-red-500" : row.status === "yellow" ? "bg-amber-400" : "bg-emerald-500";
  return <span className={`inline-block h-2 w-2 rounded-full ${c}`} />;
}

/** Gender pay gap per equal-value band, across CCNL levels. */
export function EqualValueView({
  people,
  getSalary,
  weighHref,
  opener,
  rga,
}: {
  people: Employee[];
  getSalary: (p: Employee) => number | null;
  weighHref: string;
  opener: PersonOpener;
  rga?: RgaSelection | null;
}) {
  const { bands, roles, unconfirmed } = useEqualValueBands(people, getSalary);
  const [open, setOpen] = useState<Record<number, boolean>>({});

  if (!roles) return <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Il file non ha la colonna del ruolo: senza ruoli non si possono formare le fasce di pari valore.")}</div>;

  return (
    <div className="space-y-3">
      {unconfirmed > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">
          <span className="flex-1">{tr("{0} ruoli su {1} hanno una pesatura non confermata: le fasce sono provvisorie.", [unconfirmed, roles])}</span>
          <Link href={weighHref} className="rounded-lg px-2 py-1 underline hover:bg-amber-100">
            {tr("Vai al Job grading")}
          </Link>
        </div>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
              <th className="px-3 py-2.5 pl-4">{tr("Fascia")}</th>
              <th className="px-3 py-2.5">{tr("Ruoli")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Uomini")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Donne")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Media uomini")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Media donne")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Gap medio")}</th>
              <th className="w-[110px] px-3 py-2.5 pr-4 text-center">{tr("Stato")}</th>
            </tr>
          </thead>
          <tbody>
            {bands.map(({ band, row, roles }) => (
              <Fragment key={band}>
              <tr className="border-b border-line align-top text-[12.5px] last:border-0 hover:bg-[#f8fafd]">
                <td className="whitespace-nowrap px-3 py-[8px] pl-3">
                  <ExpandToggle open={!!open[band]} label={tr(bandName(band))} onClick={() => setOpen((o) => ({ ...o, [band]: !o[band] }))} />
                  <span className="font-semibold">{tr(bandName(band))}</span>
                  <span className="block pl-6 text-[11.5px] text-muted">{tr("{0} punti", [row.groupLabel])}</span>
                </td>
                <td className="max-w-[360px] px-3 py-[8px] text-[12px] text-muted">{roles.map((r) => `${r.role} (${r.n})`).join(", ")}</td>
                <td className="px-3 py-[8px] text-right tabular-nums">{row.nM}</td>
                <td className="px-3 py-[8px] text-right tabular-nums">{row.nF}</td>
                <td className="px-3 py-[8px] text-right tabular-nums">{eur(row.avgM)}</td>
                <td className="px-3 py-[8px] text-right tabular-nums">{eur(row.avgF)}</td>
                <td className={`px-3 py-[8px] text-right font-semibold tabular-nums ${row.insufficientSample ? "text-muted" : gapTone(row.gapMean)}`}>{gap(row.gapMean)}</td>
                <td className="px-3 py-[8px] pr-4 text-center">
                  <StatusDot row={row} />
                </td>
              </tr>
              {open[band] && (
                <tr className="border-b border-line">
                  <td colSpan={8} className="p-0">
                    <GroupPeople people={row.people} opener={opener} rga={rga} />
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
