"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, Check, ChevronRight, CopyPlus, Download, Loader2, Pencil, Play, Plus, Search, Sparkles, Trash2, X } from "lucide-react";
import { tr } from "../i18n/i18n";
import { FilterMenu, GhostButton, Modal, PrimaryButton, Tooltip, inputCls } from "../ui/ui";
import { MultiSelect } from "../ui/MultiSelect";
import { useCollection, useData } from "../data/DataProvider";
import { useSparkConfig } from "../shell/SparkProvider";
import { fullName } from "../people/data";
import { coreLetterValues, type LetterTemplate } from "../letters/data";
import { pdfUrl, renderLetter } from "../letters/pdf";
import {
  NUMERIC,
  RUN_STATUSES,
  allFields,
  canStart,
  findStep,
  isTask,
  runLetterValues,
  valueText,
  wfId,
  type FieldValue,
  type RunEvent,
  type WfField,
  type WfStep,
  type WorkflowDef,
  type WorkflowRun,
} from "./model";
import { WF_TEMPLATES } from "./templates";
import { useWorkflows } from "./store";
import { DefStatusPill, KindIcon, RunStatusPill, fmtDate } from "./ui";
import { WorkflowEditor } from "./WorkflowEditor";
import { WorkflowAssistant } from "./WorkflowAssistant";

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
  if (slug === "configura") return <DefinitionsList />;
  if (slug === "modifica") return <WorkflowEditor id={id} />;
  if (slug === "assistente") return <WorkflowAssistant id={id} />;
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
  const { runs, myTasks, startable, nameOf, me, hydrated } = useWorkflows();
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
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Per chi")}</p>
            <MultiSelect options={options} value={people} onChange={setPeople} placeholder="Scegli le persone" />
          </div>
        )}
      </div>
    </Modal>
  );
}

// ----- HR: every run -----

function RunsList() {
  const { runs, defs, nameOf, hydrated } = useWorkflows();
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
        <FilterMenu icon={<Play className="h-3.5 w-3.5" />} label="Workflow" options={defs.map((d) => ({ value: d.id, label: d.name }))} value={wf} onChange={setWf} />
        <FilterMenu icon={<Check className="h-3.5 w-3.5" />} label="Stato" options={RUN_STATUSES} value={status} onChange={setStatus} />
        <label className="ml-auto flex items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1.5">
          <Search className="h-3.5 w-3.5 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Cerca")} className="w-44 bg-transparent text-[12.5px] outline-none" />
        </label>
      </div>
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

function DefinitionsList() {
  const router = useRouter();
  const { defs, runs, saveDef, removeDef, canManage, hydrated } = useWorkflows();
  const [creating, setCreating] = useState(false);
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

  const create = (base: Pick<WorkflowDef, "name" | "description" | "aboutPerson" | "starters" | "steps">, assistant?: boolean) => {
    const d: WorkflowDef = { ...base, id: wfId("wf"), status: "bozza", createdAt: new Date().toISOString() };
    saveDef(d);
    router.push(`/workflow/${assistant ? "assistente" : "modifica"}?id=${encodeURIComponent(d.id)}`);
  };
  const sorted = [...defs].sort((a, b) => Number(a.status === "archiviato") - Number(b.status === "archiviato") || a.name.localeCompare(b.name));

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <h1 className="text-[14px] font-semibold">{tr("Configura workflow")}</h1>
        <PrimaryButton onClick={() => setCreating(true)} className="ml-auto flex items-center gap-1.5">
          <Plus className="h-3.5 w-3.5" /> {tr("Nuovo workflow")}
        </PrimaryButton>
      </div>

      {!defs.length ? (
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
                      <DefStatusPill status={d.status} />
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
                        <IconAction label="Modifica con l'assistente" href={`/workflow/assistente?id=${encodeURIComponent(d.id)}`}>
                          <Sparkles className="h-3.5 w-3.5" />
                        </IconAction>
                        <IconAction label="Duplica" onClick={() => create({ ...d, name: `${d.name} (copia)` })}>
                          <CopyPlus className="h-3.5 w-3.5" />
                        </IconAction>
                        {d.status === "archiviato" ? (
                          <IconAction label="Ripristina come bozza" onClick={() => saveDef({ ...d, status: "bozza", updatedAt: new Date().toISOString() })}>
                            <ArchiveRestore className="h-3.5 w-3.5" />
                          </IconAction>
                        ) : (
                          <IconAction label="Archivia" onClick={() => saveDef({ ...d, status: "archiviato", updatedAt: new Date().toISOString() })}>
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

function TemplatePicker({ onPick }: { onPick: (d: Pick<WorkflowDef, "name" | "description" | "aboutPerson" | "starters" | "steps">, assistant?: boolean) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <button
        type="button"
        onClick={() => onPick({ name: tr("Nuovo workflow"), aboutPerson: true, starters: ["hr"], steps: [] }, true)}
        className="flex items-start gap-2.5 rounded-xl border border-brand/40 bg-brand-soft/40 px-3.5 py-3 text-left hover:border-brand"
      >
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand text-white">
          <Sparkles className="h-4 w-4" />
        </span>
        <span>
          <span className="block text-[13px] font-semibold">{tr("Descrivilo all'assistente")}</span>
          <span className="block text-[12px] text-muted">{tr("Spiega il processo o allega una procedura")}</span>
        </span>
      </button>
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
          <span className="block text-[12px] text-muted">{tr("Parti da zero e componi i blocchi")}</span>
        </span>
      </button>
      {WF_TEMPLATES.map((t) => (
        <button key={t.id} type="button" onClick={() => onPick(t.build())} className="flex items-start gap-2.5 rounded-xl border border-line bg-white px-3.5 py-3 text-left hover:border-brand">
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
  const { runs, nameOf, me, canManage, cancel, hydrated, userById } = useWorkflows();
  const run = runs.find((r) => r.id === id);
  const [cancelling, setCancelling] = useState(false);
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
  const myTurn = !!me && run.status === "in_corso" && !!run.current?.assignees.includes(me.id) && !!step && isTask(step);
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
        {canCancel && (
          <button type="button" onClick={() => setCancelling(true)} className="ml-auto flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold text-muted hover:border-red-300 hover:text-red-600">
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
                    : tr("In attesa di: {0}", [run.current.assignees.map(nameOf).join(", ")])}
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
                    <dd className="whitespace-pre-wrap border-b border-line px-3 py-2 font-medium">{valueText(f, run.values[f.id])}</dd>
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
        <p className="font-semibold">{e.kind === "avvio" || e.kind === "annullato" ? tr(e.title) : e.title}</p>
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

const toInput = (f: WfField, v: FieldValue | undefined) => (v === undefined ? "" : f.type === "data" && typeof v === "string" ? v.slice(0, 10) : String(v));
const parseNum = (s: string) => {
  const t = s.trim().replace(/\s|€|%/g, "");
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isNaN(n) ? s : n;
};

/** The current task of the logged-in user: a form, an approval, a letter or a payroll update. */
function TaskPanel({ run, step }: { run: WorkflowRun; step: Extract<WfStep, { role: string }> }) {
  const { complete } = useWorkflows();
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    step.kind === "modulo" ? Object.fromEntries(step.fields.filter((f) => run.values[f.id] !== undefined).map((f) => [f.id, f.type === "si_no" ? !!run.values[f.id] : toInput(f, run.values[f.id])])) : {},
  );
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  const missing = step.kind === "modulo" ? step.fields.filter((f) => f.required && f.type !== "si_no" && !String(values[f.id] ?? "").trim()) : [];
  const send = async (decision?: "approvato" | "respinto") => {
    setTried(true);
    if (missing.length) return;
    setBusy(true);
    const out: Record<string, FieldValue> = {};
    if (step.kind === "modulo")
      for (const f of step.fields) {
        const v = values[f.id];
        if (v === undefined || v === "") continue;
        out[f.id] = typeof v === "boolean" ? v : NUMERIC.includes(f.type) ? parseNum(v) : v;
      }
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
          {step.fields.map((f) => (
            <FieldInput key={f.id} f={f} value={values[f.id]} error={tried && missing.includes(f)} onChange={(v) => setValues((p) => ({ ...p, [f.id]: v }))} />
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

function FieldInput({ f, value, error, onChange }: { f: WfField; value: string | boolean | undefined; error: boolean; onChange: (v: string | boolean) => void }) {
  const label = (
    <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">
      {f.label}
      {f.required && f.type !== "si_no" && <span className="text-red-500"> *</span>}
    </span>
  );
  const cls = `${inputCls} ${error ? "border-red-400" : ""}`;
  const v = typeof value === "string" ? value : "";
  return (
    <label className={`block ${f.type === "testo_lungo" ? "sm:col-span-2" : ""}`}>
      {label}
      {f.type === "testo_lungo" ? (
        <textarea value={v} onChange={(e) => onChange(e.target.value)} rows={3} className={cls} />
      ) : f.type === "si_no" ? (
        <div className="flex rounded-lg bg-canvas p-0.5 text-[12.5px] font-semibold">
          {[
            [true, "Sì"],
            [false, "No"],
          ].map(([b, l]) => (
            <button key={String(b)} type="button" onClick={() => onChange(b as boolean)} className={`flex-1 rounded-md px-2 py-1.5 ${value === b ? "bg-white text-ink shadow-sm" : "text-muted"}`}>
              {tr(l as string)}
            </button>
          ))}
        </div>
      ) : f.type === "scelta" ? (
        <select value={v} onChange={(e) => onChange(e.target.value)} className={cls}>
          <option value="">—</option>
          {(f.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : (
        <div className="relative">
          <input type={f.type === "data" ? "date" : "text"} inputMode={NUMERIC.includes(f.type) ? "decimal" : undefined} value={v} onChange={(e) => onChange(e.target.value)} className={cls} />
          {(f.type === "importo" || f.type === "percentuale") && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-muted">{f.type === "importo" ? "€" : "%"}</span>}
        </div>
      )}
    </label>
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
      const values = Object.assign(coreLetterValues(ctx), ...sources.map((s) => s.values(ctx)), runLetterValues(run));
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
