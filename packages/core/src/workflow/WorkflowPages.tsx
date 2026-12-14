"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, ArrowRightLeft, BarChart3, Check, ChevronDown, ChevronRight, CopyPlus, Download, List, Loader2, Pencil, Play, Plus, Search, Trash2, Users, X } from "lucide-react";
import { tr } from "../i18n/i18n";
import { FilterMenu, GhostButton, Modal, PrimaryButton, Tooltip, inputCls } from "../ui/ui";
import { MultiSelect } from "../ui/MultiSelect";
import { useCollection, useData } from "../data/DataProvider";
import { useCore, useOrg, useSparkConfig } from "../shell/SparkProvider";
import { fullName } from "../people/data";
import { coreLetterValues, type LetterTemplate } from "../letters/data";
import { pdfUrl, renderLetter } from "../letters/pdf";
import {
  RUN_STATUSES,
  allFields,
  canStart,
  computeFields,
  filterPeople,
  findStep,
  formFields,
  isFile,
  isTask,
  runLetterValues,
  runStats,
  valueText,
  wfId,
  type FieldValue,
  type PeopleFilter,
  type RunEvent,
  type WfStep,
  type WorkflowDef,
  type WorkflowRun,
} from "./model";
import { WF_TEMPLATES, exampleWorkflows, type WfTemplate } from "./templates";
import { usePrivateValues, useWorkflows } from "./store";
import { FieldInput, FileLink, TableView, formEmpty, fromFormValue, toFormValue, type FormValue } from "./fields";
import { DefStatusPill, KindIcon, RunStatusPill, fmtDate } from "./ui";
import { discardDraft, workingDef } from "./approval";
import { ApprovalsTab } from "./WorkflowApprovals";
import { WorkflowEditor } from "./WorkflowEditor";
import { ExportButton } from "../export/ExportButton";
import type { ExcelSheet } from "../export/excel";

export function WorkflowArea({ slug = "" }: { slug?: string }) {
  return (
    <Suspense>
      <Area slug={slug} />
    </Suspense>
  );
}

function Area({ slug }: { slug: string }) {
  const params = useSearchParams();
  const id = params.get("id");
  if (slug === "") return <WorkflowHome />;
  if (slug === "avviati") return <RunsList />;
  if (slug === "configura") return <DefinitionsList tab={params.get("tab") === "approvare" ? "approvare" : "workflow"} />;
  if (slug === "modifica") return <WorkflowEditor id={id} />;
  if (slug === "assistente") return <WorkflowEditor id={id} />;
  if (slug === "dettaglio") return <RunPage id={id} />;
  return <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Pagina non trovata.")}</div>;
}

const late = (due?: string) => !!due && due < new Date().toISOString();

/** Current step of a run in a few words. */
function currentLabel(run: WorkflowRun, nameOf: (id?: string) => string) {
  if (run.status !== "in_corso" || !run.current) return "";
  const step = findStep(run.steps, run.current.stepId);
  if (run.current.until) return tr("{0} · fino al {1}", [step?.title ?? "", fmtDate(run.current.until)]);
  const who = run.current.assignees.map(nameOf);
  return `${step?.title ?? ""} · ${who.slice(0, 2).join(", ")}${who.length > 2 ? ` +${who.length - 2}` : ""}`;
}

// ----- home: my tasks and my workflows -----

function WorkflowHome() {
  const { runs, myTasks, startable, nameOf, me, hydrated, canApprove, pending } = useWorkflows();
  const [starting, setStarting] = useState(false);
  const mine = useMemo(
    () => (me ? runs.filter((r) => r.startedBy === me.id || r.subjectId === me.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 40) : []),
    [runs, me],
  );
  if (!hydrated) return null;
  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-3">
        <h1 className="text-[14px] font-semibold">{tr("Workflow")}</h1>
        {startable.length > 0 && (
          <PrimaryButton onClick={() => setStarting(true)} className="ml-auto flex items-center gap-1.5">
            <Play className="h-3.5 w-3.5" /> {tr("Avvia un workflow")}
          </PrimaryButton>
        )}
      </div>
      {canApprove && pending.length > 0 && (
        <Link href="/workflow/configura?tab=approvare" className="card flex items-center gap-2 px-4 py-2.5 text-[13px] font-semibold hover:text-brand">
          {tr("Workflow da approvare")}
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] tabular-nums text-amber-800">{pending.length}</span>
          <ChevronRight className="ml-auto h-4 w-4 text-faint" />
        </Link>
      )}
      <RunCard title="Da fare" runs={myTasks} empty="Nessuna attività da completare" nameOf={nameOf} />
      <RunCard title="I miei workflow" runs={mine} empty="Nessun workflow avviato" nameOf={nameOf} showStatus />
      {starting && <StartModal onClose={() => setStarting(false)} />}
    </div>
  );
}

function RunCard({ title, runs, empty, nameOf, showStatus }: { title: string; runs: WorkflowRun[]; empty: string; nameOf: (id?: string) => string; showStatus?: boolean }) {
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr(title)}</p>
        {runs.length > 0 && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold tabular-nums text-brand">{runs.length}</span>}
      </div>
      {runs.length === 0 ? (
        <p className="px-4 py-5 text-center text-[12.5px] text-muted">{tr(empty)}</p>
      ) : (
        <ul>
          {runs.map((r) => (
            <li key={r.id} className="border-b border-line last:border-0">
              <Link href={`/workflow/dettaglio?id=${encodeURIComponent(r.id)}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-canvas">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">
                    {r.name}
                    {r.subjectId && <span className="font-normal text-muted"> · {nameOf(r.subjectId)}</span>}
                  </p>
                  <p className="truncate text-[12px] text-muted">
                    {r.status === "in_corso" ? currentLabel(r, nameOf) : tr("Concluso il {0}", [fmtDate(r.endedAt)])}
                    {r.current?.due && <span className={late(r.current.due) ? "font-semibold text-red-600" : ""}> · {tr("Scadenza {0}", [fmtDate(r.current.due)])}</span>}
                  </p>
                </div>
                {showStatus && <RunStatusPill status={r.status} />}
                <ChevronRight className="h-4 w-4 text-faint" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Pick a published workflow and, when it is about a person, the people to start it for. */
function StartModal({ onClose, workflowId }: { onClose: () => void; workflowId?: string }) {
  const router = useRouter();
  const { startable, start, users, me, isHr, reports } = useWorkflows();
  const [defId, setDefId] = useState(workflowId ?? startable[0]?.id ?? "");
  const [people, setPeople] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [bulk, setBulk] = useState(false);
  const def = startable.find((d) => d.id === defId);
  const options = useMemo(() => {
    if (!def?.aboutPerson) return [];
    return users
      .filter((u) => u.status !== "disattivato" && canStart(def, me?.id ?? "", u.id, isHr, reports))
      .sort((a, b) => fullName(a).localeCompare(fullName(b)))
      .map((u) => ({ value: u.id, label: fullName(u), hint: [u.role, u.team].filter(Boolean).join(" · ") }));
  }, [def, users, me, isHr, reports]);

  const go = async () => {
    if (!def) return;
    setBusy(true);
    const runs = await start(def.id, def.aboutPerson ? people : undefined);
    setBusy(false);
    if (!runs) return;
    onClose();
    // one run: open it (the first task may be the starter's)
    router.push(runs.length === 1 ? `/workflow/dettaglio?id=${encodeURIComponent(runs[0].id)}` : "/workflow");
  };

  return (
    <Modal
      title="Avvia un workflow"
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={go} disabled={busy || !def || (def.aboutPerson && !people.length)} className="flex items-center gap-1.5">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {def?.aboutPerson && people.length > 1 ? tr("Avvia per {0} persone", [people.length]) : tr("Avvia")}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-3">
        <div className="space-y-1.5">
          {startable.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                setDefId(d.id);
                setPeople([]);
              }}
              className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left ${defId === d.id ? "border-brand bg-brand-soft/50" : "border-line hover:border-brand/50"}`}
            >
              <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${defId === d.id ? "border-brand bg-brand" : "border-[#c9d0db]"}`}>
                {defId === d.id && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold">{d.name}</span>
                {d.description && <span className="block text-[12px] text-muted">{d.description}</span>}
              </span>
            </button>
          ))}
        </div>
        {def?.aboutPerson && (
          <div>
            <div className="mb-1 flex items-center gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Per chi")}</p>
              {isHr && options.length > 1 && (
                <button type="button" onClick={() => setBulk((b) => !b)} className="ml-auto flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline">
                  <Users className="h-3.5 w-3.5" /> {tr("Seleziona per gruppo")}
                </button>
              )}
            </div>
            {bulk && <BulkPicker eligible={new Set(options.map((o) => o.value))} onAdd={(ids) => setPeople((p) => [...new Set([...p, ...ids])])} />}
            <MultiSelect options={options} value={people} onChange={setPeople} placeholder="Scegli le persone" />
          </div>
        )}
      </div>
    </Modal>
  );
}

/** HR: adds everyone of some companies / teams / roles (or only the managers) to a bulk start. */
function BulkPicker({ eligible, onAdd }: { eligible: Set<string>; onAdd: (ids: string[]) => void }) {
  const { users } = useWorkflows();
  const { companies, teams } = useOrg();
  const [f, setF] = useState<PeopleFilter>({});
  const roles = useMemo(() => [...new Set(users.map((u) => u.role).filter(Boolean))].sort(), [users]);
  const match = filterPeople(users, f).filter((u) => eligible.has(u.id));
  const opts = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));
  return (
    <div className="mb-2 space-y-2 rounded-xl border border-line bg-canvas/60 p-2.5">
      <div className="grid grid-cols-3 gap-2">
        <MultiSelect options={opts(companies)} value={f.companies ?? []} onChange={(companies) => setF((p) => ({ ...p, companies }))} placeholder="Società" />
        <MultiSelect options={opts([...new Set(teams.map((t) => t.name))])} value={f.teams ?? []} onChange={(teams) => setF((p) => ({ ...p, teams }))} placeholder="Team" />
        <MultiSelect options={opts(roles)} value={f.roles ?? []} onChange={(roles) => setF((p) => ({ ...p, roles }))} placeholder="Ruoli" />
      </div>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-[12.5px]">
          <input type="checkbox" checked={!!f.managersOnly} onChange={(e) => setF((p) => ({ ...p, managersOnly: e.target.checked }))} className="accent-brand" />
          {tr("Solo chi ha dei collaboratori")}
        </label>
        <button type="button" disabled={!match.length} onClick={() => onAdd(match.map((u) => u.id))} className="ml-auto rounded-lg border border-line bg-white px-3 py-1 text-[12px] font-semibold hover:border-brand hover:text-brand disabled:opacity-40">
          {tr("Aggiungi {0} persone", [match.length])}
        </button>
      </div>
    </div>
  );
}

// ----- HR: every run -----

function RunsList() {
  const { runs, defs, nameOf, hydrated } = useWorkflows();
  const [view, setView] = useState<"elenco" | "report">("elenco");
  const [wf, setWf] = useState("");
  const [status, setStatus] = useState("in_corso");
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return runs
      .filter((r) => (!wf || r.workflowId === wf) && (!status || r.status === status))
      .filter((r) => !n || `${r.name} ${nameOf(r.subjectId)} ${nameOf(r.startedBy)}`.toLowerCase().includes(n))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }, [runs, wf, status, q, nameOf]);
  if (!hydrated) return null;
  const lateCount = list.filter((r) => late(r.current?.due)).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-[14px] font-semibold">{tr("Workflow avviati")}</h1>
        <div className="flex rounded-lg bg-[#eef0f4] p-0.5 text-[12px] font-semibold">
          {(
            [
              ["elenco", "Elenco", List],
              ["report", "Report", BarChart3],
            ] as const
          ).map(([v, l, Icon]) => (
            <button key={v} type="button" onClick={() => setView(v)} className={`flex items-center gap-1 rounded-md px-2.5 py-1 ${view === v ? "bg-white text-ink shadow-sm" : "text-muted"}`}>
              <Icon className="h-3.5 w-3.5" /> {tr(l)}
            </button>
          ))}
        </div>
        <FilterMenu icon={<Play className="h-3.5 w-3.5" />} label="Workflow" options={defs.map((d) => ({ value: d.id, label: d.name }))} value={wf} onChange={setWf} />
        {view === "elenco" && <FilterMenu icon={<Check className="h-3.5 w-3.5" />} label="Stato" options={RUN_STATUSES} value={status} onChange={setStatus} />}
        {view === "elenco" && (
          <label className="ml-auto flex items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Cerca")} className="w-44 bg-transparent text-[12.5px] outline-none" />
          </label>
        )}
        <ExportButton
          name={tr("Workflow avviati")}
          sheets={() => (view === "report" ? reportSheets(wf ? runs.filter((r) => r.workflowId === wf) : runs, nameOf) : listSheets(list, lateCount, nameOf))}
          className={view === "report" ? "ml-auto" : ""}
        />
      </div>
      {view === "report" ? <RunsReport runs={wf ? runs.filter((r) => r.workflowId === wf) : runs} /> : <RunsTable list={list} lateCount={lateCount} nameOf={nameOf} />}
    </div>
  );
}

const statusText = (s: WorkflowRun["status"]) => tr(RUN_STATUSES.find((x) => x.value === s)?.label ?? s);

/** Excel rows of runs: the columns of the Elenco table. */
function runsSheet(list: WorkflowRun[], nameOf: (id?: string) => string): ExcelSheet {
  return {
    name: tr("Workflow avviati"),
    columns: [
      { header: tr("Workflow"), width: 30 },
      { header: tr("Persona"), width: 24 },
      { header: tr("Avviato da"), width: 24 },
      { header: tr("Avvio"), kind: "date" },
      { header: tr("Passaggio attuale"), width: 36 },
      { header: tr("Da completare entro"), kind: "date" },
      { header: tr("Stato"), width: 14 },
    ],
    rows: list.map((r) => [r.name, r.subjectId ? nameOf(r.subjectId) : "", nameOf(r.startedBy), r.startedAt, currentLabel(r, nameOf), r.current?.due, statusText(r.status)]),
  };
}

/** Excel of the Elenco view: its figures and the runs listed with the current filters. */
function listSheets(list: WorkflowRun[], lateCount: number, nameOf: (id?: string) => string): ExcelSheet[] {
  return [
    {
      name: tr("Riepilogo"),
      columns: [{ header: tr("Indicatore"), width: 24 }, { header: tr("Valore"), kind: "number" }],
      rows: [
        [tr("Workflow"), list.length],
        [tr("In corso"), list.filter((r) => r.status === "in_corso").length],
        [tr("In ritardo"), lateCount],
      ],
    },
    runsSheet(list, nameOf),
  ];
}

/** Excel of the Report view: runs per status and average duration per workflow, time per step, the runs it counts. */
function reportSheets(runs: WorkflowRun[], nameOf: (id?: string) => string): ExcelSheet[] {
  const stats = runStats(runs, new Date().toISOString()).sort((a, b) => b.total - a.total);
  const n = { kind: "number" as const };
  return [
    {
      name: tr("Report"),
      columns: [
        { header: tr("Workflow"), width: 30 },
        { header: tr("Avviati"), ...n },
        { header: tr("In corso"), ...n },
        { header: tr("Completati"), ...n },
        { header: tr("Respinti"), ...n },
        { header: tr("Annullati"), ...n },
        { header: tr("In ritardo"), ...n },
        { header: tr("Durata media (giorni)"), kind: "decimal" },
      ],
      rows: stats.map((s) => [s.name, s.total, s.open, s.completed, s.rejected, s.cancelled, s.late, s.avgDays]),
    },
    {
      name: tr("Tempo per passaggio"),
      columns: [
        { header: tr("Workflow"), width: 30 },
        { header: tr("Passaggio"), width: 30 },
        { header: tr("Completati"), ...n },
        { header: tr("Durata media (giorni)"), kind: "decimal" },
        { header: tr("Aperti"), ...n },
      ],
      rows: stats.flatMap((s) => s.steps.map((st) => [s.name, st.title, st.done, st.avgDays, st.open])),
    },
    runsSheet([...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt)), nameOf),
  ];
}

const fmtDays = (d?: number) => (d === undefined ? "—" : d < 1 ? tr("{0} ore", [Math.max(1, Math.round(d * 24))]) : tr("{0} gg", [d.toLocaleString("it-IT", { maximumFractionDigits: 1 })]));

/** Report: per workflow runs by status, average duration and time spent on each task (where it stalls). */
function RunsReport({ runs }: { runs: WorkflowRun[] }) {
  const stats = useMemo(() => runStats(runs, new Date().toISOString()).sort((a, b) => b.total - a.total), [runs]);
  const [open, setOpen] = useState<string | null>(null);
  if (!stats.length) return <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Nessun workflow avviato")}</div>;
  return (
    <div className="card overflow-hidden">
      <table className="w-full text-[12.5px]">
        <thead className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2">{tr("Workflow")}</th>
            {["Avviati", "In corso", "Completati", "Respinti", "Annullati", "In ritardo", "Durata media"].map((h) => (
              <th key={h} className="px-3 py-2 text-right">
                {tr(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {stats.map((s) => {
            const max = Math.max(...s.steps.map((x) => x.avgDays ?? 0), 0.01);
            return (
              <Fragment key={s.workflowId}>
                <tr onClick={() => setOpen(open === s.workflowId ? null : s.workflowId)} className="cursor-pointer border-b border-line hover:bg-canvas">
                  <td className="px-4 py-2 font-semibold">
                    <span className="flex items-center gap-1.5">
                      {open === s.workflowId ? <ChevronDown className="h-3.5 w-3.5 text-muted" /> : <ChevronRight className="h-3.5 w-3.5 text-muted" />}
                      {s.name}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.total}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.open}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.completed}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.rejected}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.cancelled}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${s.late ? "font-semibold text-red-600" : ""}`}>{s.late}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtDays(s.avgDays)}</td>
                </tr>
                {open === s.workflowId && (
                  <tr className="border-b border-line bg-canvas/50">
                    <td colSpan={8} className="px-4 py-2.5">
                      <div className="space-y-1.5">
                        {s.steps.map((st) => (
                          <div key={st.stepId} className="grid grid-cols-[220px_1fr_90px_90px] items-center gap-3 text-[12px]">
                            <span className="truncate font-medium">{st.title}</span>
                            <span className="h-2 overflow-hidden rounded-full bg-[#e7eaf0]">
                              <span className="block h-full rounded-full bg-brand" style={{ width: `${((st.avgDays ?? 0) / max) * 100}%` }} />
                            </span>
                            <span className="text-right tabular-nums text-muted">{fmtDays(st.avgDays)}</span>
                            <span className={`text-right tabular-nums ${st.open ? "font-semibold" : "text-muted"}`}>{tr("{0} aperti", [st.open])}</span>
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RunsTable({ list, lateCount, nameOf }: { list: WorkflowRun[]; lateCount: number; nameOf: (id?: string) => string }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3">
        {[
          [tr("Workflow"), list.length],
          [tr("In corso"), list.filter((r) => r.status === "in_corso").length],
          [tr("In ritardo"), lateCount],
        ].map(([l, v]) => (
          <div key={l} className="card px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{l}</p>
            <p className={`text-[20px] font-bold tabular-nums ${l === tr("In ritardo") && lateCount ? "text-red-600" : ""}`}>{v}</p>
          </div>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
              <th className="px-4 py-2 font-bold">{tr("Workflow")}</th>
              <th className="px-3 py-2 font-bold">{tr("Persona")}</th>
              <th className="px-3 py-2 font-bold">{tr("Avviato da")}</th>
              <th className="px-3 py-2 font-bold">{tr("Avvio")}</th>
              <th className="px-3 py-2 font-bold">{tr("Passaggio attuale")}</th>
              <th className="px-3 py-2 font-bold">{tr("Da completare entro")}</th>
              <th className="px-3 py-2 font-bold">{tr("Stato")}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0 hover:bg-canvas">
                <td className="px-4 py-2 font-semibold">
                  <Link href={`/workflow/dettaglio?id=${encodeURIComponent(r.id)}`} className="hover:text-brand">
                    {r.name}
                  </Link>
                </td>
                <td className="px-3 py-2">{r.subjectId ? nameOf(r.subjectId) : "—"}</td>
                <td className="px-3 py-2">{nameOf(r.startedBy)}</td>
                <td className="px-3 py-2 tabular-nums">{fmtDate(r.startedAt)}</td>
                <td className="max-w-[260px] truncate px-3 py-2">{currentLabel(r, nameOf) || "—"}</td>
                <td className={`px-3 py-2 tabular-nums ${late(r.current?.due) ? "font-semibold text-red-600" : ""}`}>{r.current?.due ? fmtDate(r.current.due) : "—"}</td>
                <td className="px-3 py-2">
                  <RunStatusPill status={r.status} />
                </td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  {tr("Nessun workflow")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ----- HR: definitions -----

function Pipeline({ steps }: { steps: WfStep[] }) {
  const flat = steps.flatMap((s) => (s.kind === "condizione" ? [s, ...s.yes, ...s.no] : [s]));
  return (
    <div className="flex items-center">
      {flat.slice(0, 10).map((s, i) => (
        <span key={s.id} className="flex items-center">
          {i > 0 && <span className="h-px w-2 bg-[#d5dae2]" />}
          <Tooltip label={s.title}>
            <span>
              <KindIcon kind={s.kind} size="sm" />
            </span>
          </Tooltip>
        </span>
      ))}
      {flat.length > 10 && <span className="ml-1 text-[11px] text-muted">+{flat.length - 10}</span>}
    </div>
  );
}

function DefinitionsList({ tab }: { tab: "workflow" | "approvare" }) {
  const router = useRouter();
  const { defs, runs, saveDef, removeDef, canManage, canApprove, pending, hydrated } = useWorkflows();
  const config = useSparkConfig();
  const { notify } = useCore();
  const [letters, setLetters] = useCollection<LetterTemplate>("letters");
  const [creating, setCreating] = useState(false);
  const templates = useMemo(() => allTemplates(config.modules), [config.modules]);
  const missing = templates.filter((t) => !defs.some((d) => d.template === t.id));
  const [starting, setStarting] = useState<string | null>(null);
  const counts = useMemo(() => {
    const m = new Map<string, { open: number; all: number }>();
    for (const r of runs) {
      const c = m.get(r.workflowId) ?? { open: 0, all: 0 };
      c.all++;
      if (r.status === "in_corso") c.open++;
      m.set(r.workflowId, c);
    }
    return m;
  }, [runs]);
  if (!hydrated) return null;
  if (!canManage) return <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Non hai il permesso di configurare i workflow.")}</div>;

  const loadExamples = () => {
    const { defs: made, addLetters } = exampleWorkflows(missing, letters, (config.seed?.().letters ?? []) as LetterTemplate[]);
    if (addLetters.length) setLetters((prev) => [...prev, ...addLetters.filter((l) => !prev.some((p) => p.id === l.id))]);
    // who can't approve loads them as drafts
    const ready = canApprove ? made : made.map((d) => ({ ...d, status: "bozza" as const, publishedAt: undefined }));
    ready.forEach(saveDef);
    const drafts = ready.filter((d) => d.status === "bozza").length;
    notify(drafts ? tr("{0} workflow di esempio caricati, {1} in bozza da completare", [made.length, drafts]) : tr("{0} workflow di esempio caricati", [made.length]));
  };
  const create = (base: Pick<WorkflowDef, "name" | "description" | "aboutPerson" | "starters" | "steps"> & Partial<Pick<WorkflowDef, "triggers" | "template" | "module">>) => {
    const d: WorkflowDef = { ...base, draft: undefined, review: undefined, returned: undefined, id: wfId("wf"), status: "bozza", createdAt: new Date().toISOString() };
    saveDef(d);
    router.push(`/workflow/modifica?id=${encodeURIComponent(d.id)}`);
  };
  const sorted = [...defs].sort((a, b) => Number(a.status === "archiviato") - Number(b.status === "archiviato") || a.name.localeCompare(b.name));

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <h1 className="text-[14px] font-semibold">{tr("Configura workflow")}</h1>
        {missing.length > 0 && (
          <GhostButton onClick={loadExamples} className="ml-auto flex items-center gap-1.5">
            <Download className="h-3.5 w-3.5" /> {tr("Carica i workflow di esempio")}
          </GhostButton>
        )}
        <PrimaryButton onClick={() => setCreating(true)} className={`${missing.length ? "" : "ml-auto "}flex items-center gap-1.5`}>
          <Plus className="h-3.5 w-3.5" /> {tr("Nuovo workflow")}
        </PrimaryButton>
      </div>

      {defs.length > 0 && (
        <div className="flex w-max rounded-lg bg-[#eef0f4] p-0.5 text-[12px] font-semibold">
          {(
            [
              ["workflow", "Workflow", "/workflow/configura"],
              ["approvare", "Da approvare", "/workflow/configura?tab=approvare"],
            ] as const
          ).map(([t, label, href]) => (
            <Link key={t} href={href} replace scroll={false} className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 ${tab === t ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`}>
              {tr(label)}
              {t === "approvare" && pending.length > 0 && <span className="rounded-full bg-amber-100 px-1.5 text-[11px] tabular-nums text-amber-800">{pending.length}</span>}
            </Link>
          ))}
        </div>
      )}

      {tab === "approvare" && defs.length > 0 ? (
        <ApprovalsTab />
      ) : !defs.length ? (
        <TemplatePicker onPick={create} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
                <th className="px-4 py-2 font-bold">{tr("Workflow")}</th>
                <th className="px-3 py-2 font-bold">{tr("Blocchi")}</th>
                <th className="px-3 py-2 font-bold">{tr("Stato")}</th>
                <th className="px-3 py-2 text-right font-bold">{tr("In corso")}</th>
                <th className="px-3 py-2 font-bold">{tr("Modificato")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((d) => {
                const c = counts.get(d.id);
                return (
                  <tr key={d.id} className={`border-b border-line last:border-0 hover:bg-canvas ${d.status === "archiviato" ? "opacity-60" : ""}`}>
                    <td className="px-4 py-2">
                      <Link href={`/workflow/modifica?id=${encodeURIComponent(d.id)}`} className="font-semibold hover:text-brand">
                        {d.name || tr("Senza nome")}
                      </Link>
                      {d.description && <p className="max-w-[360px] truncate text-[12px] text-muted">{d.description}</p>}
                    </td>
                    <td className="px-3 py-2">
                      <Pipeline steps={d.steps} />
                    </td>
                    <td className="px-3 py-2">
                      <DefStatusPill def={d} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{c?.open ?? 0}</td>
                    <td className="px-3 py-2 tabular-nums text-muted">{fmtDate(d.updatedAt ?? d.createdAt)}</td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-0.5">
                        {d.status === "pubblicato" && (
                          <IconAction label="Avvia" onClick={() => setStarting(d.id)}>
                            <Play className="h-3.5 w-3.5" />
                          </IconAction>
                        )}
                        <IconAction label="Modifica" href={`/workflow/modifica?id=${encodeURIComponent(d.id)}`}>
                          <Pencil className="h-3.5 w-3.5" />
                        </IconAction>
                        <IconAction label="Duplica" onClick={() => create({ ...d, name: `${d.name} (copia)` })}>
                          <CopyPlus className="h-3.5 w-3.5" />
                        </IconAction>
                        {d.status === "archiviato" ? (
                          <IconAction label="Ripristina come bozza" onClick={() => saveDef({ ...discardDraft(workingDef(d)), status: "bozza", updatedAt: new Date().toISOString() })}>
                            <ArchiveRestore className="h-3.5 w-3.5" />
                          </IconAction>
                        ) : (
                          <IconAction label="Archivia" onClick={() => saveDef({ ...d, status: "archiviato", review: undefined, updatedAt: new Date().toISOString() })}>
                            <Archive className="h-3.5 w-3.5" />
                          </IconAction>
                        )}
                        {!c?.all && (
                          <IconAction label="Elimina" danger onClick={() => removeDef(d.id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </IconAction>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {creating && (
        <Modal title="Nuovo workflow" onClose={() => setCreating(false)} width="max-w-2xl">
          <TemplatePicker onPick={create} />
        </Modal>
      )}
      {starting && <StartModal workflowId={starting} onClose={() => setStarting(null)} />}
    </div>
  );
}

function IconAction({ label, onClick, href, danger, children }: { label: string; onClick?: () => void; href?: string; danger?: boolean; children: React.ReactNode }) {
  const cls = `grid h-7 w-7 place-items-center rounded-md text-muted ${danger ? "hover:bg-red-50 hover:text-red-600" : "hover:bg-brand-soft hover:text-brand"}`;
  return (
    <Tooltip label={label}>
      {href ? (
        <Link href={href} aria-label={tr(label)} className={cls}>
          {children}
        </Link>
      ) : (
        <button type="button" onClick={onClick} aria-label={tr(label)} className={cls}>
          {children}
        </button>
      )}
    </Tooltip>
  );
}

/** Core templates + those of the app's modules (with the module id). */
function allTemplates(modules: { id: string; workflow?: { templates?: WfTemplate[] } }[]): (WfTemplate & { module?: string })[] {
  return [...WF_TEMPLATES, ...modules.flatMap((m) => (m.workflow?.templates ?? []).map((t) => ({ ...t, module: m.id })))];
}

function TemplatePicker({ onPick }: { onPick: (d: ReturnType<WfTemplate["build"]> & Pick<WorkflowDef, "template" | "module">) => void }) {
  const { modules } = useSparkConfig();
  const templates = allTemplates(modules);
  return (
    <div className="grid grid-cols-2 gap-2.5">

      <button
        type="button"
        onClick={() => onPick({ name: tr("Nuovo workflow"), aboutPerson: true, starters: ["hr"], steps: [] })}
        className="flex items-start gap-2.5 rounded-xl border border-dashed border-[#c9d0db] bg-white px-3.5 py-3 text-left hover:border-brand"
      >
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-soft text-brand">
          <Plus className="h-4 w-4" />
        </span>
        <span>
          <span className="block text-[13px] font-semibold">{tr("Workflow personalizzato")}</span>
          <span className="block text-[12px] text-muted">{tr("Componi i blocchi o descrivi il processo all'assistente")}</span>
        </span>
      </button>
      {templates.map((t) => (
        <button key={t.id} type="button" onClick={() => onPick({ ...t.build(), template: t.id, module: t.module })} className="flex items-start gap-2.5 rounded-xl border border-line bg-white px-3.5 py-3 text-left hover:border-brand">
          <KindIcon kind="avvio" />
          <span>
            <span className="block text-[13px] font-semibold">{tr(t.name)}</span>
            <span className="block text-[12px] text-muted">{tr(t.description)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

// ----- one run -----

function RunPage({ id }: { id: string | null }) {
  const { runs, nameOf, me, canManage, isHr, cancel, reassign, hydrated, userById } = useWorkflows();
  const stored = runs.find((r) => r.id === id);
  const reserved = usePrivateValues(stored);
  const run = stored && Object.keys(reserved).length ? { ...stored, values: { ...stored.values, ...reserved } } : stored;
  const [cancelling, setCancelling] = useState(false);
  const [moving, setMoving] = useState(false);
  if (!hydrated) return null;
  if (!run)
    return (
      <div className="card p-6 text-center text-[13px] text-muted">
        {tr("Workflow non trovato")} ·{" "}
        <Link href="/workflow" className="font-semibold text-brand">
          {tr("Torna ai workflow")}
        </Link>
      </div>
    );
  const step = run.current ? findStep(run.steps, run.current.stepId) : undefined;
  const done = run.current?.done ?? [];
  const myTurn = !!me && run.status === "in_corso" && !!run.current?.assignees.includes(me.id) && !done.includes(me.id) && !!step && isTask(step);
  const canMove = run.status === "in_corso" && !!run.current && !run.current.until && (myTurn || canManage || isHr);
  const canCancel = run.status === "in_corso" && (canManage || (run.startedBy === me?.id && run.history.every((h) => !h.by || h.by === me?.id)));
  const fields = allFields(run.steps).filter((f) => run.values[f.id] !== undefined && run.values[f.id] !== "");
  const subject = run.subjectId ? userById.get(run.subjectId) : undefined;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[13px] text-muted">
          <Link href="/workflow" className="hover:text-ink">
            {tr("Workflow")}
          </Link>
          <span className="mx-1.5">/</span>
          <span className="font-semibold text-ink">{run.name}</span>
          {subject && <span> · {fullName(subject)}</span>}
        </p>
        <RunStatusPill status={run.status} />
        {canMove && (
          <button type="button" onClick={() => setMoving(true)} className="ml-auto flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold text-muted hover:border-brand hover:text-brand">
            <ArrowRightLeft className="h-3.5 w-3.5" /> {myTurn ? tr("Delega") : tr("Riassegna")}
          </button>
        )}
        {canCancel && (
          <button type="button" onClick={() => setCancelling(true)} className={`${canMove ? "" : "ml-auto "}flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold text-muted hover:border-red-300 hover:text-red-600`}>
            <X className="h-3.5 w-3.5" /> {tr("Annulla workflow")}
          </button>
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          {myTurn && step && isTask(step) ? (
            <TaskPanel run={run} step={step} />
          ) : run.status === "in_corso" && run.current ? (
            <div className="card flex items-center gap-3 px-4 py-3">
              {step && <KindIcon kind={step.kind} />}
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold">{step?.title}</p>
                <p className="text-[12px] text-muted">
                  {run.current.until
                    ? tr("Riprende da solo il {0}", [fmtDate(run.current.until)])
                    : tr("In attesa di: {0}", [run.current.assignees.filter((a) => !done.includes(a)).map(nameOf).join(", ")])}
                  {done.length > 0 && <span> · {tr("Hanno già approvato: {0}", [done.map(nameOf).join(", ")])}</span>}
                  {run.current.due && <span className={late(run.current.due) ? "font-semibold text-red-600" : ""}> · {tr("Scadenza {0}", [fmtDate(run.current.due)])}</span>}
                </p>
              </div>
            </div>
          ) : null}

          <div className="card overflow-hidden">
            <p className="border-b border-line px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Dati raccolti")}</p>
            {fields.length ? (
              <dl className="grid grid-cols-[minmax(140px,220px)_1fr] text-[12.5px]">
                {fields.map((f) => (
                  <div key={f.id} className="contents">
                    <dt className="border-b border-line px-4 py-2 text-muted last:border-0">{f.label}</dt>
                    <dd className="whitespace-pre-wrap border-b border-line px-3 py-2 font-medium">
                      {Array.isArray(run.values[f.id]) ? (
                        <TableView f={f} rows={run.values[f.id] as never} nameOf={nameOf} />
                      ) : isFile(run.values[f.id]) ? (
                        <FileLink runId={run.id} file={run.values[f.id] as never} />
                      ) : (
                        valueText(f, run.values[f.id], (uid) => nameOf(uid))
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="px-4 py-5 text-center text-[12.5px] text-muted">{tr("Ancora nessun dato")}</p>
            )}
          </div>
        </div>

        <div className="card p-4">
          <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Cronologia")}</p>
          <ol className="space-y-3">
            {run.history.map((h, i) => (
              <HistoryItem key={i} e={h} nameOf={nameOf} />
            ))}
            {run.status === "in_corso" && step && (
              <li className="flex gap-2.5 opacity-80">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg border border-dashed border-brand text-brand">
                  <Loader2 className="h-3 w-3" />
                </span>
                <div className="text-[12.5px]">
                  <p className="font-semibold">{step.title}</p>
                  <p className="text-muted">{run.current?.until ? tr("Fino al {0}", [fmtDate(run.current.until)]) : tr("In corso dal {0}", [fmtDate(run.current?.since)])}</p>
                </div>
              </li>
            )}
          </ol>
        </div>
      </div>

      {cancelling && <CancelModal onClose={() => setCancelling(false)} onConfirm={(note) => cancel(run.id, note).then(() => setCancelling(false))} />}
      {moving && <ReassignModal delegate={myTurn} exclude={run.current?.assignees ?? []} onClose={() => setMoving(false)} onConfirm={(to, note) => reassign(run.id, to, note).then(() => setMoving(false))} />}
    </div>
  );
}

function HistoryItem({ e, nameOf }: { e: RunEvent; nameOf: (id?: string) => string }) {
  const tone = e.decision === "respinto" || e.kind === "annullato" ? "text-red-600" : e.decision === "approvato" ? "text-emerald-700" : "text-muted";
  const what =
    e.decision === "approvato"
      ? tr("Approvato")
      : e.decision === "respinto"
        ? tr("Respinto")
        : e.branch
          ? e.branch === "si"
            ? tr("Sì")
            : tr("No")
          : e.kind === "riassegnato"
            ? tr("Assegnato a {0}", [e.sentTo?.map(nameOf).join(", ") || "—"])
            : e.kind === "escalation"
              ? tr("Passato anche a {0}", [e.sentTo?.map(nameOf).join(", ") || "—"])
              : e.sentTo
                ? tr("Email a {0}", [e.sentTo.map(nameOf).join(", ") || "—"])
                : "";
  return (
    <li className="flex gap-2.5">
      {e.kind === "annullato" ? (
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-red-50 text-red-600">
          <X className="h-3.5 w-3.5" />
        </span>
      ) : (
        <KindIcon kind={e.kind} size="sm" />
      )}
      <div className="min-w-0 text-[12.5px]">
        <p className="font-semibold">{e.kind === "avvio" || e.kind === "annullato" || (!e.by && (e.kind === "webhook" || e.kind === "azione") && e.stepId === e.kind) ? tr(e.title) : e.title}</p>
        <p className="text-muted">
          {[e.by ? nameOf(e.by) : "", fmtDate(e.at)].filter(Boolean).join(" · ")}
          {what && <span className={`font-semibold ${tone}`}> · {what}</span>}
        </p>
        {e.note && <p className="mt-0.5 whitespace-pre-wrap rounded-md bg-canvas px-2 py-1 text-[12px]">{e.note}</p>}
      </div>
    </li>
  );
}

function CancelModal({ onClose, onConfirm }: { onClose: () => void; onConfirm: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <Modal
      title="Annulla workflow"
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Indietro")}</GhostButton>
          <button type="button" onClick={() => onConfirm(note)} className="rounded-lg bg-red-600 px-4 py-2 text-[12.5px] font-bold text-white hover:bg-red-700">
            {tr("Annulla workflow")}
          </button>
        </>
      }
    >
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder={tr("Motivo (facoltativo)")} className={inputCls} />
    </Modal>
  );
}

/** Delegate my task, or (HR) reassign the current task to someone else. */
function ReassignModal({ delegate, exclude, onClose, onConfirm }: { delegate: boolean; exclude: string[]; onClose: () => void; onConfirm: (to: string, note: string) => void }) {
  const { users } = useWorkflows();
  const [to, setTo] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const options = users
    .filter((u) => u.status !== "disattivato" && !exclude.includes(u.id))
    .sort((a, b) => fullName(a).localeCompare(fullName(b)))
    .map((u) => ({ value: u.id, label: fullName(u), hint: [u.role, u.team].filter(Boolean).join(" · ") }));
  return (
    <Modal
      title={delegate ? "Delega l'attività" : "Riassegna l'attività"}
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton disabled={!to.length} onClick={() => onConfirm(to[0], note)}>
            {delegate ? tr("Delega") : tr("Riassegna")}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-2.5">
        <MultiSelect options={options} value={to} onChange={(v) => setTo(v.slice(-1))} multiple={false} placeholder="Scegli la persona" />
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={tr("Nota (facoltativa)")} className={inputCls} />
      </div>
    </Modal>
  );
}

/** The current task of the logged-in user: a form, an approval, a letter or a payroll update. */
function TaskPanel({ run, step }: { run: WorkflowRun; step: Extract<WfStep, { role: string }> }) {
  const { complete } = useWorkflows();
  const fields = formFields(run, step);
  const [values, setValues] = useState<Record<string, FormValue>>(() => Object.fromEntries(fields.filter((f) => run.values[f.id] !== undefined).map((f) => [f.id, toFormValue(f, run.values[f.id])])));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  const out = useMemo(() => {
    const o: Record<string, FieldValue> = {};
    for (const f of fields) {
      if (f.type === "calcolato" || !(f.id in values)) continue;
      const v = fromFormValue(f, values[f.id]);
      o[f.id] = v === undefined ? "" : v;
    }
    return o;
  }, [fields, values]);
  const computed = useMemo(() => computeFields(run.steps, { ...run.values, ...out }), [run, out]);
  const missing = fields.filter((f) => f.required && f.type !== "si_no" && f.type !== "calcolato" && formEmpty(f, values[f.id] ?? toFormValue(f, run.values[f.id])));
  const send = async (decision?: "approvato" | "respinto") => {
    setTried(true);
    if (missing.length) return;
    setBusy(true);
    await complete(run.id, { values: out, decision, note });
    setBusy(false);
  };

  return (
    <div className="card border-brand/40 p-4 ring-3 ring-brand/10">
      <div className="mb-3 flex items-center gap-2.5">
        <KindIcon kind={step.kind} />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-bold">{step.title}</p>
          {run.current?.due && <p className={`text-[12px] ${late(run.current.due) ? "font-semibold text-red-600" : "text-muted"}`}>{tr("Scadenza {0}", [fmtDate(run.current.due)])}</p>}
        </div>
      </div>
      {"description" in step && step.description && <p className="mb-3 whitespace-pre-wrap text-[12.5px] text-muted">{step.description}</p>}

      {step.kind === "modulo" && (
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((f) => (
            <FieldInput key={f.id} f={f} runId={run.id} value={values[f.id]} computed={computed[f.id]} error={tried && missing.includes(f)} onChange={(v) => setValues((p) => ({ ...p, [f.id]: v }))} />
          ))}
        </div>
      )}

      {step.kind === "lettera" && <LetterAction run={run} template={step.template} />}

      {step.kind !== "modulo" && (
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={tr(step.kind === "approvazione" ? "Nota (facoltativa, obbligatoria se respingi)" : "Nota (facoltativa)")} className={`${inputCls} mt-3`} />
      )}

      <div className="mt-3 flex justify-end gap-2">
        {step.kind === "approvazione" ? (
          <>
            <button type="button" disabled={busy || !note.trim()} onClick={() => send("respinto")} className="rounded-lg border border-red-200 bg-white px-4 py-2 text-[12.5px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-40">
              {tr("Respingi")}
            </button>
            <PrimaryButton disabled={busy} onClick={() => send("approvato")}>
              {tr("Approva")}
            </PrimaryButton>
          </>
        ) : (
          <PrimaryButton disabled={busy} onClick={() => send()} className="flex items-center gap-1.5">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {step.kind === "modulo" ? tr("Invia") : tr("Segna come fatto")}
          </PrimaryButton>
        )}
      </div>
    </div>
  );
}

/** Letter step: the PDF from the chosen template, with the person's and the workflow's variables. */
function LetterAction({ run, template }: { run: WorkflowRun; template?: string }) {
  const config = useSparkConfig();
  const { data } = useData();
  const [letters] = useCollection<LetterTemplate>("letters");
  const { users, userById } = useWorkflows();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  const t = letters.find((l) => l.id === template);
  const person = userById.get(run.subjectId ?? run.startedBy);
  if (!t || !person) return <p className="text-[12.5px] text-muted">{tr("Modello di lettera non disponibile: serve il permesso di gestire le lettere.")}</p>;
  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const ctx = { user: person, users, data, orgName: config.org.name };
      const sources = [...config.modules.flatMap((m) => (m.letters ? [m.letters] : [])), ...(config.letters ? [config.letters] : [])];
      const values = Object.assign(coreLetterValues(ctx), ...sources.map((s) => s.values(ctx)), runLetterValues(run, (id) => fullName(userById.get(id) ?? { firstName: id, lastName: "" })));
      setUrl(pdfUrl(await renderLetter(t, values)));
    } catch (e) {
      setError(tr(e instanceof Error ? e.message : "Impossibile generare la lettera"));
    } finally {
      setBusy(false);
    }
  };
  const file = `${t.name} - ${fullName(person)}.pdf`.replace(/[\\/:*?"<>|]/g, "");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={generate} disabled={busy} className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand disabled:opacity-50">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} {tr("Genera lettera")} · {t.name}
      </button>
      {url && (
        <a href={url} download={file} className="text-[12.5px] font-semibold text-brand hover:underline">
          {file}
        </a>
      )}
      {error && <p className="text-[12px] text-red-600">{error}</p>}
    </div>
  );
}

/** Profilo → the workflow tasks waiting for the user (shown only when the module is on). */
export function MyWorkflowInbox() {
  const { modules } = useSparkConfig();
  if (!modules.some((m) => m.id === "workflow")) return null;
  return <Inbox />;
}

function Inbox() {
  const { myTasks, nameOf, hydrated } = useWorkflows();
  if (!hydrated || !myTasks.length) return null;
  return <RunCard title="Workflow da completare" runs={myTasks} empty="Nessuna attività da completare" nameOf={nameOf} />;
}
