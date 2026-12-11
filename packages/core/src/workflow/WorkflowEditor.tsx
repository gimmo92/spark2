"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, ClipboardPaste, Copy, Eye, Flag, FlaskConical, GripVertical, History, Minus, Plus, Redo2, Sparkles, Trash2, TriangleAlert, Undo2, X } from "lucide-react";
import { tr } from "../i18n/i18n";
import { GhostButton, Modal, PrimaryButton, Popover, Tooltip } from "../ui/ui";
import { useCollection } from "../data/DataProvider";
import { MultiSelect } from "../ui/MultiSelect";
import { useOrg, useSparkConfig } from "../shell/SparkProvider";
import type { LetterTemplate } from "../letters/data";
import { fullName } from "../people/data";
import {
  COLUMN_TYPES,
  FIELD_TYPES,
  NUMERIC,
  OPS,
  PERSON_ATTRS,
  ROLES,
  STARTERS,
  STEP_KINDS,
  allFields,
  allSteps,
  cloneStep,
  rulesOf,
  fieldKey,
  fieldsBefore,
  findStep,
  insertStep,
  isTask,
  kindInfo,
  mapSteps,
  newStep,
  removeStep,
  slotOf,
  validate,
  wfId,
  type Assignment,
  type CondRule,
  type PeopleFilter,
  type Slot,
  type StepKind,
  type WfField,
  type WfRole,
  type WfStep,
  type WfTrigger,
  type WorkflowDef,
} from "./model";
import { discardDraft, hasDraft, saveDraft, sendForApproval, workingDef } from "./approval";
import { ReviewActions } from "./WorkflowApprovals";
import { WorkflowSimulator } from "./WorkflowSimulator";
import { useWorkflows } from "./store";
import { DefStatusPill, KindIcon, stepSubtitle } from "./ui";
import { AssistantPanel } from "./WorkflowAssistant";
import { changes, type WfContent } from "./assistant";
import { useCore } from "../shell/SparkProvider";

type Drag = { kind: StepKind } | { move: string } | null;
const labelCls = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted";
const smallInput = "w-full rounded-lg border border-[#dfe3ea] bg-white px-2.5 py-1.5 text-[12.5px] outline-none focus:border-brand";

/**
 * Workflow → Configura → a workflow, full screen: the assistant chat on the left (closable), then the
 * blocks, the flow and the settings of the selected block.
 */
export function WorkflowEditor({ id }: { id: string | null }) {
  const { defs, canManage, hydrated } = useWorkflows();
  const stored = defs.find((d) => d.id === id);
  if (!hydrated) return null;
  if (!stored || !canManage)
    return (
      <div className="card p-6 text-center text-[13px] text-muted">
        {tr("Workflow non trovato")} ·{" "}
        <Link href="/workflow/configura" className="font-semibold text-brand">
          {tr("Torna ai workflow")}
        </Link>
      </div>
    );
  return <Editor key={stored.id} stored={stored} />;
}

/** Milliseconds now (kept out of render: undo groups the edits of one burst of typing). */
const clock = () => Date.now();

function Editor({ stored }: { stored: WorkflowDef }) {
  const { saveDef, runs, users, nameOf, me, canApprove } = useWorkflows();
  /** What is being worked on: the draft of an active workflow, else the workflow. */
  const working = useMemo(() => workingDef(stored), [stored]);
  const [discarding, setDiscarding] = useState(false);
  const { notify } = useCore();
  const config = useSparkConfig();
  const [chatOpen, setChatOpen] = useState(true);
  /** The draft comes from an assistant proposal: its new / changed blocks are marked until saved. */
  const [fromAi, setFromAi] = useState(false);
  const [draft, setDraft] = useState<WorkflowDef | null>(null);
  const [sel, setSel] = useState<string>("avvio");
  const [drag, setDrag] = useState<Drag>(null);
  const [showIssues, setShowIssues] = useState(false);
  const [preview, setPreview] = useState(false);
  const [simulate, setSimulate] = useState(false);
  const [versions, setVersions] = useState(false);
  const [zoom, setZoom] = useState(1);
  /** Undo / redo: earlier and later states of the draft (null = the saved workflow). */
  const [past, setPast] = useState<(WorkflowDef | null)[]>([]);
  const [future, setFuture] = useState<(WorkflowDef | null)[]>([]);
  const lastPush = useRef(0);
  const [clip, setClip] = useState<WfStep | null>(null);
  const def = draft ?? working;
  const dirty = !!draft;
  const keys = useRef<{ undo: () => void; redo: () => void; copy: () => void; paste: () => void }>(null);

  // keyboard: undo / redo / copy / paste blocks (not while typing in a field)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!(e.ctrlKey || e.metaKey) || t?.closest("input, textarea, select, [contenteditable=true]")) return;
      const k = e.key.toLowerCase();
      const a = keys.current;
      if (!a) return;
      if (k === "z" && !e.shiftKey) a.undo();
      else if (k === "y" || (k === "z" && e.shiftKey)) a.redo();
      else if (k === "c") a.copy();
      else if (k === "v") a.paste();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // don't lose unsaved changes when the tab closes
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const edit = (fn: (d: WorkflowDef) => WorkflowDef) => {
    // typing in a field makes one step of undo, not one per key
    const now = clock();
    if (now - lastPush.current > 700) {
      setPast((p) => [...p.slice(-60), draft]);
      setFuture([]);
    }
    lastPush.current = now;
    setDraft((prev) => fn(prev ?? def));
  };
  const setSteps = (fn: (s: WfStep[]) => WfStep[]) => edit((d) => ({ ...d, steps: fn(d.steps) }));
  const undo = () => {
    if (!past.length) return;
    setFuture((f) => [draft, ...f]);
    setDraft(past[past.length - 1]);
    setPast((p) => p.slice(0, -1));
    lastPush.current = 0;
  };
  const redo = () => {
    if (!future.length) return;
    setPast((p) => [...p, draft]);
    setDraft(future[0]);
    setFuture((f) => f.slice(1));
    lastPush.current = 0;
  };
  const selStep = findStep(def.steps, sel);
  const copy = () => {
    if (!selStep) return;
    setClip(selStep);
    notify(tr("Blocco copiato: incollalo con Ctrl+V"));
  };
  const paste = () => {
    if (!clip) return;
    const step = cloneStep(clip);
    const at = selStep ? slotOf(def.steps, selStep.id) : undefined;
    lastPush.current = 0;
    setSteps((s) => insertStep(s, step, at ? { ...at, index: at.index + 1 } : { index: s.length }));
    setSel(step.id);
  };
  useEffect(() => {
    keys.current = { undo, redo, copy, paste };
  });
  const patchStep = (stepId: string, patch: Partial<WfStep>) => setSteps((s) => mapSteps(s, (x) => (x.id === stepId ? ({ ...x, ...patch } as WfStep) : x)));
  const issues = validate(def);
  const bad = new Set(issues.map((i) => i.stepId).filter(Boolean));
  const running = runs.filter((r) => r.workflowId === def.id && r.status === "in_corso").length;

  const save = (send = false) => {
    const now = new Date().toISOString();
    const saved = dirty ? saveDraft(stored, def, now) : stored;
    saveDef(send ? sendForApproval(saved, me?.id, now) : saved);
    reset();
  };
  const reset = () => {
    setDraft(null);
    setFromAi(false);
    setPast([]);
    setFuture([]);
  };
  const send = () => {
    if (issues.length) return setShowIssues(true);
    setShowIssues(false);
    // edits equal to the active workflow: nothing to approve
    if (!hasDraft(dirty ? saveDraft(stored, def, "") : stored)) return save();
    save(true);
    notify(tr("Workflow mandato in approvazione."));
  };

  const drop = (slot: Slot) => {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if ("kind" in d) {
      const step = newStep(d.kind);
      setSteps((s) => insertStep(s, step, slot));
      setSel(step.id);
      return;
    }
    const moving = findStep(def.steps, d.move);
    if (!moving) return;
    // a condition can't go inside its own branches
    if (moving.kind === "condizione" && slot.parent && (slot.parent === moving.id || findStep([...moving.yes, ...moving.no], slot.parent))) return;
    const from = slotOf(def.steps, d.move);
    if (!from) return;
    const same = from.parent === slot.parent && from.branch === slot.branch;
    const to = same && from.index < slot.index ? { ...slot, index: slot.index - 1 } : slot;
    if (same && to.index === from.index) return;
    setSteps((s) => insertStep(removeStep(s, d.move), moving, to));
  };
  const add = (kind: StepKind, slot: Slot) => {
    const step = newStep(kind);
    setSteps((s) => insertStep(s, step, slot));
    setSel(step.id);
  };

  const fieldLabel = (fid?: string) => (fid?.startsWith("p:") ? personAttrLabel(fid.slice(2), config.userFields) : allFields(def.steps).find((f) => f.id === fid)?.label ?? "—");
  const actionLabel = (module: string, action: string) => tr(config.modules.find((m) => m.id === module)?.workflow?.actions?.find((a) => a.id === action)?.label ?? action);
  const selected = sel === "avvio" ? undefined : findStep(def.steps, sel);

  const marks = fromAi && stored ? changes(working, def).marks : new Map<string, "nuovo" | "modificato">();
  const ctx: FlowCtx = { drag, setDrag, drop, add, sel, setSel, bad: showIssues ? bad : new Set(), fieldLabel, nameOf, marks, actionLabel };
  const applyProposal = (p: WfContent) => {
    setDraft({ ...def, ...p });
    setFromAi(true);
    setSel("avvio");
    setShowIssues(false);
    notify(tr("Proposta caricata nell'editor: salva la bozza per tenerla."));
  };

  return (
    <div className="flex h-[calc(100vh-40px)] min-h-[600px] flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Tooltip label="Torna ai workflow">
          <Link href="/workflow/configura" aria-label={tr("Torna ai workflow")} className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-white text-muted hover:border-brand hover:text-brand">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Tooltip>
        <p className="text-[13px] font-semibold">{def.name || tr("Senza nome")}</p>
        <DefStatusPill def={stored} />
        {dirty && <span className="text-[11.5px] font-semibold text-amber-700">{tr("Modifiche non salvate")}</span>}
        {running > 0 && def.status === "pubblicato" && <span className="text-[11.5px] text-muted">{tr("{0} in corso: le modifiche valgono per i nuovi avvii", [running])}</span>}
        <div className="ml-auto flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-line bg-white">
            <IconBtn label="Annulla (Ctrl+Z)" onClick={undo} disabled={!past.length}>
              <Undo2 className="h-3.5 w-3.5" />
            </IconBtn>
            <IconBtn label="Ripristina (Ctrl+Y)" onClick={redo} disabled={!future.length}>
              <Redo2 className="h-3.5 w-3.5" />
            </IconBtn>
            <IconBtn label="Copia il blocco (Ctrl+C)" onClick={copy} disabled={!selStep}>
              <Copy className="h-3.5 w-3.5" />
            </IconBtn>
            <IconBtn label="Incolla il blocco (Ctrl+V)" onClick={paste} disabled={!clip}>
              <ClipboardPaste className="h-3.5 w-3.5" />
            </IconBtn>
            {!!def.versions?.length && (
              <IconBtn label="Versioni pubblicate" onClick={() => setVersions(true)}>
                <History className="h-3.5 w-3.5" />
              </IconBtn>
            )}
          </div>
          {!chatOpen && (
            <button type="button" onClick={() => setChatOpen(true)} className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand">
              <Sparkles className="h-3.5 w-3.5 text-brand" /> {tr("Assistente")}
            </button>
          )}
          <button type="button" onClick={() => setPreview(true)} className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand">
            <Eye className="h-3.5 w-3.5" /> {tr("Anteprima")}
          </button>
          <button type="button" onClick={() => setSimulate(true)} className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand">
            <FlaskConical className="h-3.5 w-3.5" /> {tr("Prova")}
          </button>
          {dirty && (
            <button type="button" onClick={() => save()} className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand">
              {tr("Salva bozza")}
            </button>
          )}
          {!dirty && stored.status === "pubblicato" && stored.draft && !stored.review && (
            <button type="button" onClick={() => setDiscarding(true)} className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-red-300 hover:text-red-600">
              {tr("Scarta bozza")}
            </button>
          )}
          {!dirty && stored.review ? (
            canApprove && <ReviewActions def={stored} />
          ) : (
            (dirty || hasDraft(stored)) && (
              <PrimaryButton onClick={send} className="px-3.5 py-2">
                {tr("Manda in approvazione")}
              </PrimaryButton>
            )
          )}
        </div>
      </div>

      {stored.returned && !stored.review && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12.5px] text-amber-900">
          <p className="font-semibold">{stored.returned.by ? tr("Rimandato in bozza da {0}", [nameOf(stored.returned.by)]) : tr("Rimandato in bozza")}</p>
          {stored.returned.note && <p className="whitespace-pre-line">{stored.returned.note}</p>}
        </div>
      )}

      {showIssues && issues.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12.5px] text-amber-900">
          <p className="mb-1 flex items-center gap-1.5 font-semibold">
            <TriangleAlert className="h-3.5 w-3.5" /> {tr("Prima di mandarlo in approvazione")}
          </p>
          <ul className="list-disc pl-5">
            {issues.map((i, n) => (
              <li key={n}>
                <button type="button" onClick={() => i.stepId && setSel(i.stepId)} className="text-left hover:underline">
                  {tr(i.message, [findStep(def.steps, i.stepId ?? "")?.title ?? ""])}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-3">
      {chatOpen && (
        <div className="flex w-[340px] shrink-0 flex-col">
          <AssistantPanel workflowId={def.id} base={working} current={def} onApply={applyProposal} onClose={() => setChatOpen(false)} />
        </div>
      )}
      <div className="card grid min-h-0 min-w-0 flex-1 grid-cols-[170px_1fr_290px] overflow-hidden">
        {/* blocks */}
        <aside className="overflow-y-auto border-r border-line p-3">
          <p className={labelCls}>{tr("Blocchi")}</p>
          <div className="space-y-1.5">
            {STEP_KINDS.map((k) => (
              <div
                key={k.kind}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", k.kind);
                  e.dataTransfer.effectAllowed = "copy";
                  setDrag({ kind: k.kind });
                }}
                onDragEnd={() => setDrag(null)}
                onClick={() => add(k.kind, { index: def.steps.length })}
                className="flex cursor-grab items-center gap-2 rounded-lg border border-line bg-white px-2 py-1.5 text-[12.5px] font-semibold hover:border-brand active:cursor-grabbing"
              >
                <GripVertical className="h-3.5 w-3.5 text-faint" />
                <KindIcon kind={k.kind} size="sm" />
                {tr(k.label)}
              </div>
            ))}
          </div>
        </aside>

        {/* flow */}
        <div className="relative min-h-0 overflow-hidden">
        <div className="absolute bottom-3 right-3 z-10 flex items-center rounded-lg border border-line bg-white shadow-sm">
          <IconBtn label="Riduci" onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 10) / 10))} disabled={zoom <= 0.5}>
            <Minus className="h-3.5 w-3.5" />
          </IconBtn>
          <button type="button" onClick={() => setZoom(1)} className="w-11 text-center text-[11.5px] font-semibold tabular-nums text-muted hover:text-ink">
            {Math.round(zoom * 100)}%
          </button>
          <IconBtn label="Ingrandisci" onClick={() => setZoom((z) => Math.min(1.3, Math.round((z + 0.1) * 10) / 10))} disabled={zoom >= 1.3}>
            <Plus className="h-3.5 w-3.5" />
          </IconBtn>
        </div>
        <div className="h-full overflow-auto bg-[radial-gradient(#dfe3ea_1px,transparent_1px)] [background-size:16px_16px] px-6 py-6">
          <div className="mx-auto flex w-max min-w-full flex-col items-center" style={{ zoom }}>
            <NodeCard
              active={sel === "avvio"}
              onClick={() => setSel("avvio")}
              icon={<KindIcon kind="avvio" />}
              title={tr("Avvio")}
              subtitle={
                [...def.starters.map((s) => tr(STARTERS.find((x) => x.value === s)?.label ?? s)), ...(def.triggers?.length ? [tr("{0} avvii automatici", [def.triggers.length])] : [])].join(" · ") || tr("Scegli chi può avviarlo")
              }
              error={showIssues && issues.some((i) => !i.stepId)}
            />
            <Flow steps={def.steps} ctx={ctx} />
            <div className="flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1 text-[11.5px] font-semibold text-muted">
              <Flag className="h-3 w-3" /> {tr("Fine")}
            </div>
          </div>
        </div>
        </div>

        {/* settings */}
        <aside className="overflow-y-auto border-l border-line p-4">
          {sel === "avvio" ? (
            <StartSettings def={def} edit={edit} />
          ) : selected ? (
            <StepSettings
              key={selected.id}
              step={selected}
              def={def}
              users={users}
              patch={(p) => patchStep(selected.id, p)}
              remove={() => {
                setSteps((s) => removeStep(s, selected.id));
                setSel("avvio");
              }}
            />
          ) : (
            <p className="text-[12.5px] text-muted">{tr("Seleziona un blocco per vederne le impostazioni")}</p>
          )}
        </aside>
      </div>
      </div>

      {preview && <Preview def={def} fieldLabel={fieldLabel} nameOf={nameOf} onClose={() => setPreview(false)} />}
      {simulate && <WorkflowSimulator def={def} onClose={() => setSimulate(false)} />}
      {discarding && (
        <Modal
          title="Scarta bozza"
          onClose={() => setDiscarding(false)}
          width="max-w-md"
          footer={
            <>
              <GhostButton onClick={() => setDiscarding(false)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  saveDef(discardDraft(stored));
                  reset();
                  setSel("avvio");
                  setDiscarding(false);
                }}
              >
                {tr("Scarta bozza")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{tr("Le modifiche in bozza vanno perse: resta il workflow attivo.")}</p>
        </Modal>
      )}
      {versions && (
        <VersionsModal
          def={def}
          nameOf={nameOf}
          onClose={() => setVersions(false)}
          onRestore={(v) => {
            lastPush.current = 0;
            edit((d) => ({ ...d, name: v.name, description: v.description, aboutPerson: v.aboutPerson, starters: v.starters, steps: v.steps }));
            setSel("avvio");
            setVersions(false);
            notify(tr("Versione caricata nell'editor: salva la bozza per tenerla."));
          }}
        />
      )}
    </div>
  );
}

type FlowCtx = {
  drag: Drag;
  setDrag: (d: Drag) => void;
  drop: (slot: Slot) => void;
  add: (kind: StepKind, slot: Slot) => void;
  sel: string;
  setSel: (id: string) => void;
  bad: Set<string | undefined>;
  fieldLabel: (id?: string) => string;
  nameOf: (id?: string) => string;
  marks: Map<string, "nuovo" | "modificato">;
  actionLabel: (module: string, action: string) => string;
};

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip label={label}>
      <button type="button" onClick={onClick} disabled={disabled} aria-label={tr(label)} className="grid h-8 w-8 place-items-center text-muted hover:text-brand disabled:opacity-30 disabled:hover:text-muted">
        {children}
      </button>
    </Tooltip>
  );
}

/** Name of a person data ("p:<attr>" in conditions, prefilled fields). */
export function personAttrLabel(attr: string, userFields?: { key: string; label: string }[]) {
  if (attr.startsWith("extra:")) return userFields?.find((f) => f.key === attr.slice(6))?.label ?? attr.slice(6);
  return tr(PERSON_ATTRS.find((a) => a.value === attr)?.label ?? attr);
}

function VersionsModal({ def, nameOf, onClose, onRestore }: { def: WorkflowDef; nameOf: (id?: string) => string; onClose: () => void; onRestore: (v: NonNullable<WorkflowDef["versions"]>[number]) => void }) {
  const fmt = (d: string) => new Date(d).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <Modal title="Versioni pubblicate" onClose={onClose}>
      <ul className="divide-y divide-line">
        {(def.versions ?? []).map((v, i) => (
          <li key={v.at} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold">
                {fmt(v.at)}
                {i === 0 && <span className="ml-1.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-bold text-emerald-700">{tr("Attiva")}</span>}
              </p>
              <p className="text-[12px] text-muted">
                {[v.by ? nameOf(v.by) : "", v.approvedBy && v.approvedBy !== v.by ? tr("approvato da {0}", [nameOf(v.approvedBy)]) : "", v.name, tr("{0} blocchi", [allSteps(v.steps).length])].filter(Boolean).join(" · ")}
              </p>
            </div>
            <button type="button" onClick={() => onRestore(v)} className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12px] font-semibold hover:border-brand hover:text-brand">
              {tr("Ripristina nell'editor")}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function NodeCard({ active, onClick, icon, title, subtitle, error, drag, mark }: { active: boolean; onClick: () => void; icon: React.ReactNode; title: string; subtitle: string; error?: boolean; drag?: { onStart: (e: React.DragEvent) => void; onEnd: () => void }; mark?: "nuovo" | "modificato" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      draggable={!!drag}
      onDragStart={drag?.onStart}
      onDragEnd={drag?.onEnd}
      className={`relative flex w-[250px] items-center gap-2.5 rounded-xl border bg-white px-3 py-2.5 text-left shadow-[0_1px_2px_rgb(16_24_40/0.05)] transition-colors ${
        error ? "border-red-400" : active ? "border-brand ring-3 ring-brand/15" : "border-line hover:border-brand/50"
      } ${drag ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      {icon}
      <span className="min-w-0">
        <span className="block truncate text-[12.5px] font-semibold">{title}</span>
        <span className="block truncate text-[11.5px] text-muted">{subtitle}</span>
      </span>
      {mark && <span className="absolute -right-2 -top-2 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold text-white">{mark === "nuovo" ? tr("Nuovo") : tr("Modificato")}</span>}
    </button>
  );
}

/** A list of steps (the root, or a branch of a condition) with a drop zone between every two. */
function Flow({ steps, ctx, parent, branch }: { steps: WfStep[]; ctx: FlowCtx; parent?: string; branch?: "yes" | "no" }) {
  if (parent && !steps.length) return <EmptyBranch ctx={ctx} slot={{ parent, branch, index: 0 }} />;
  return (
    <>
      <Gap ctx={ctx} slot={{ parent, branch, index: 0 }} />
      {steps.map((s, i) => (
        <div key={s.id} className="flex flex-col items-center">
          <StepNode step={s} ctx={ctx} />
          <Gap ctx={ctx} slot={{ parent, branch, index: i + 1 }} />
        </div>
      ))}
    </>
  );
}

function StepNode({ step, ctx }: { step: WfStep; ctx: FlowCtx }) {
  const card = (
    <NodeCard
      active={ctx.sel === step.id}
      onClick={() => ctx.setSel(step.id)}
      icon={<KindIcon kind={step.kind} />}
      title={step.title || tr(kindInfo(step.kind).label)}
      subtitle={stepSubtitle(step, ctx.fieldLabel, ctx.nameOf, ctx.actionLabel)}
      error={ctx.bad.has(step.id)}
      mark={ctx.marks.get(step.id)}
      drag={{
        onStart: (e) => {
          e.dataTransfer.setData("text/plain", step.id);
          e.dataTransfer.effectAllowed = "move";
          ctx.setDrag({ move: step.id });
        },
        onEnd: () => ctx.setDrag(null),
      }}
    />
  );
  if (step.kind !== "condizione") return card;
  return (
    <div className="flex flex-col items-center">
      {card}
      <div className="h-3 w-px bg-[#c9d0db]" />
      <div className="flex items-stretch">
        {(["yes", "no"] as const).map((b, i) => (
          <div key={b} className="relative flex min-w-[270px] flex-col items-center px-3">
            <span className={`absolute top-0 h-px w-1/2 bg-[#c9d0db] ${i === 0 ? "right-0" : "left-0"}`} />
            <span className={`absolute bottom-0 h-px w-1/2 bg-[#c9d0db] ${i === 0 ? "right-0" : "left-0"}`} />
            <div className="h-3 w-px bg-[#c9d0db]" />
            <span className="rounded-full border border-line bg-white px-2 py-0.5 text-[10.5px] font-bold text-muted">{b === "yes" ? tr("Sì") : tr("No")}</span>
            <Flow steps={step[b]} ctx={ctx} parent={step.id} branch={b} />
            <div className="w-px flex-1 bg-[#c9d0db]" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Connector between two steps: a drop target while dragging, a "+" to add a block otherwise. */
function Gap({ ctx, slot }: { ctx: FlowCtx; slot: Slot }) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        if (!ctx.drag) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        ctx.drop(slot);
      }}
      className="group relative flex h-7 w-[250px] items-center justify-center"
    >
      <div className={`absolute inset-y-0 w-px ${over ? "bg-brand" : "bg-[#c9d0db]"}`} />
      {over ? (
        <div className="relative h-1.5 w-[180px] rounded-full bg-brand/60" />
      ) : (
        !ctx.drag && <AddMenu ctx={ctx} slot={slot} />
      )}
    </div>
  );
}

function AddMenu({ ctx, slot, label }: { ctx: FlowCtx; slot: Slot; label?: string }) {
  return (
    <Popover
      align="left"
      trigger={(toggle, open) =>
        label ? (
          <button type="button" onClick={toggle} className="flex items-center gap-1 text-[12px] text-muted hover:text-brand">
            <Plus className="h-3.5 w-3.5" /> {label}
          </button>
        ) : (
          <Tooltip label="Aggiungi un blocco">
            <button
              type="button"
              onClick={toggle}
              aria-label={tr("Aggiungi un blocco")}
              className={`relative grid h-5 w-5 place-items-center rounded-full border border-line bg-white text-muted transition-opacity hover:border-brand hover:text-brand ${open ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
            >
              <Plus className="h-3 w-3" />
            </button>
          </Tooltip>
        )
      }
    >
      {STEP_KINDS.map((k) => (
        <button key={k.kind} type="button" onClick={() => ctx.add(k.kind, slot)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-canvas">
          <KindIcon kind={k.kind} size="sm" /> {tr(k.label)}
        </button>
      ))}
    </Popover>
  );
}

function EmptyBranch({ ctx, slot }: { ctx: FlowCtx; slot: Slot }) {
  const [over, setOver] = useState(false);
  return (
    <div className="flex flex-col items-center">
      <div className="h-3 w-px bg-[#c9d0db]" />
      <div
        onDragOver={(e) => {
          if (!ctx.drag) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          ctx.drop(slot);
        }}
        className={`flex h-[52px] w-[230px] items-center justify-center rounded-xl border border-dashed text-[12px] ${over ? "border-brand bg-brand-soft text-brand" : "border-[#c9d0db] bg-white/70 text-muted"}`}
      >
        {ctx.drag ? tr("Rilascia qui") : <AddMenu ctx={ctx} slot={slot} label={tr("Trascina qui un blocco")} />}
      </div>
      <div className="h-3 w-px bg-[#c9d0db]" />
    </div>
  );
}

// ----- settings -----

function StartSettings({ def, edit }: { def: WorkflowDef; edit: (fn: (d: WorkflowDef) => WorkflowDef) => void }) {
  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-2">
        <KindIcon kind="avvio" />
        <p className="text-[13px] font-bold">{tr("Avvio")}</p>
      </div>
      <div>
        <label className={labelCls}>{tr("Nome del workflow")}</label>
        <input value={def.name} onChange={(e) => edit((d) => ({ ...d, name: e.target.value }))} className={smallInput} />
      </div>
      <div>
        <label className={labelCls}>{tr("Descrizione")}</label>
        <textarea value={def.description ?? ""} onChange={(e) => edit((d) => ({ ...d, description: e.target.value }))} rows={2} className={smallInput} />
      </div>
      <div>
        <label className={labelCls}>{tr("Riguarda")}</label>
        <div className="flex rounded-lg bg-canvas p-0.5 text-[12px] font-semibold">
          {[
            [true, "Una persona"],
            [false, "Chi lo avvia"],
          ].map(([v, l]) => (
            <button
              key={String(v)}
              type="button"
              onClick={() => edit((d) => ({ ...d, aboutPerson: v as boolean }))}
              className={`flex-1 rounded-md px-2 py-1 ${def.aboutPerson === v ? "bg-white text-ink shadow-sm" : "text-muted"}`}
            >
              {tr(l as string)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className={labelCls}>{tr("Chi può avviarlo")}</label>
        <div className="space-y-1">
          {STARTERS.map((s) => (
            <label key={s.value} className="flex items-center gap-2 text-[12.5px]">
              <input
                type="checkbox"
                checked={def.starters.includes(s.value)}
                onChange={(e) => edit((d) => ({ ...d, starters: e.target.checked ? [...d.starters, s.value] : d.starters.filter((x) => x !== s.value) }))}
                className="accent-brand"
              />
              {tr(s.label)}
            </label>
          ))}
        </div>
      </div>
      <TriggersEditor triggers={def.triggers ?? []} aboutPerson={def.aboutPerson} onChange={(triggers) => edit((d) => ({ ...d, triggers }))} />
    </div>
  );
}

const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/** Automatic starts: a new user, every year on a day, once on a date; each for some people only. */
function TriggersEditor({ triggers, aboutPerson, onChange }: { triggers: WfTrigger[]; aboutPerson: boolean; onChange: (t: WfTrigger[]) => void }) {
  const set = (i: number, t: WfTrigger) => onChange(triggers.map((x, n) => (n === i ? t : x)));
  const kinds: [WfTrigger["kind"], string][] = [
    ["nuovo_utente", "Quando si aggiunge una persona"],
    ["annuale", "Ogni anno"],
    ["data", "Una volta, in una data"],
  ];
  return (
    <div>
      <label className={labelCls}>{tr("Avvio automatico")}</label>
      <div className="space-y-2">
        {triggers.map((t, i) => (
          <div key={t.id} className="space-y-1.5 rounded-lg border border-line bg-[#fafbfc] p-2">
            <div className="flex items-center gap-1">
              <select
                value={t.kind}
                onChange={(e) => {
                  const kind = e.target.value as WfTrigger["kind"];
                  const base = { id: t.id, ...(t.filter && { filter: t.filter }) };
                  set(i, kind === "annuale" ? { ...base, kind, month: 1, day: 1 } : kind === "data" ? { ...base, kind, date: "" } : { ...base, kind });
                }}
                className={`${smallInput} flex-1`}
              >
                {kinds.map(([k, l]) => (
                  <option key={k} value={k}>
                    {tr(l)}
                  </option>
                ))}
              </select>
              <Tooltip label="Togli l'avvio automatico">
                <button type="button" onClick={() => onChange(triggers.filter((_, n) => n !== i))} aria-label={tr("Togli l'avvio automatico")} className="grid h-6 w-6 place-items-center rounded text-muted hover:text-red-600">
                  <X className="h-3 w-3" />
                </button>
              </Tooltip>
            </div>
            {t.kind === "annuale" && (
              <div className="flex gap-1.5">
                <input type="number" min={1} max={31} value={t.day} onChange={(e) => set(i, { ...t, day: Number(e.target.value) || 1 })} className={`${smallInput} w-16`} />
                <select value={t.month} onChange={(e) => set(i, { ...t, month: Number(e.target.value) })} className={`${smallInput} flex-1`}>
                  {MONTHS.map((m, n) => (
                    <option key={m} value={n + 1}>
                      {tr(m)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {t.kind === "data" && <input type="date" value={t.date} onChange={(e) => set(i, { ...t, date: e.target.value })} className={smallInput} />}
            <PeopleFilterFields value={t.filter ?? {}} onChange={(filter) => set(i, { ...t, filter })} />
          </div>
        ))}
      </div>
      <button type="button" onClick={() => onChange([...triggers, { id: wfId("t"), kind: aboutPerson ? "nuovo_utente" : "annuale", ...(aboutPerson ? {} : { month: 1, day: 1 }) } as WfTrigger])} className="mt-2 flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline">
        <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi avvio automatico")}
      </button>
    </div>
  );
}

function PeopleFilterFields({ value, onChange }: { value: PeopleFilter; onChange: (f: PeopleFilter) => void }) {
  const { companies, teams } = useOrg();
  const { users } = useWorkflows();
  const roles = [...new Set(users.map((u) => u.role).filter(Boolean))].sort();
  const opts = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));
  return (
    <div className="space-y-1.5">
      <MultiSelect options={opts(companies)} value={value.companies ?? []} onChange={(companies) => onChange({ ...value, companies })} placeholder="Tutte le società" />
      <MultiSelect options={opts([...new Set(teams.map((t) => t.name))])} value={value.teams ?? []} onChange={(teams) => onChange({ ...value, teams })} placeholder="Tutti i team" />
      <MultiSelect options={opts(roles)} value={value.roles ?? []} onChange={(roles) => onChange({ ...value, roles })} placeholder="Tutti i ruoli" />
      <label className="flex items-center gap-1.5 text-[12px] text-muted">
        <input type="checkbox" checked={!!value.managersOnly} onChange={(e) => onChange({ ...value, managersOnly: e.target.checked })} className="accent-brand" />
        {tr("Solo chi ha dei collaboratori")}
      </label>
    </div>
  );
}

function StepSettings({ step, def, users, patch, remove }: { step: WfStep; def: WorkflowDef; users: { id: string; firstName: string; lastName: string; status: string }[]; patch: (p: Partial<WfStep>) => void; remove: () => void }) {
  const config = useSparkConfig();
  const active = users.filter((u) => u.status !== "disattivato").sort((a, b) => fullName(a).localeCompare(fullName(b)));
  const before = fieldsBefore(def.steps, step.id);
  const order = allSteps(def.steps);
  const tasksBefore = order.slice(0, order.findIndex((s) => s.id === step.id)).filter(isTask);
  const actions = config.modules.flatMap((m) => (m.workflow?.actions ?? []).map((a) => ({ key: `${m.id}:${a.id}`, module: m.id, action: a })));
  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-2">
        <KindIcon kind={step.kind} />
        <p className="flex-1 text-[13px] font-bold">{tr(kindInfo(step.kind).label)}</p>
        <Tooltip label="Elimina il blocco">
          <button type="button" onClick={remove} aria-label={tr("Elimina il blocco")} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-red-50 hover:text-red-600">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      </div>
      <div>
        <label className={labelCls}>{tr("Titolo")}</label>
        <input value={step.title} onChange={(e) => patch({ title: e.target.value })} className={smallInput} />
      </div>

      {isTask(step) && <AssignmentFields value={step} approval={step.kind === "approvazione"} people={active} aboutPerson={def.aboutPerson} onChange={patch} />}

      {(step.kind === "modulo" || step.kind === "approvazione" || step.kind === "gestionale") && (
        <div>
          <label className={labelCls}>{tr("Istruzioni")}</label>
          <textarea value={step.description ?? ""} onChange={(e) => patch({ description: e.target.value })} rows={2} className={smallInput} />
        </div>
      )}

      {step.kind === "modulo" && before.length > 0 && (
        <div>
          <label className={labelCls}>{tr("Campi precedenti da rivedere")}</label>
          <MultiSelect options={before.map((f) => ({ value: f.id, label: f.label || "—" }))} value={step.editFields ?? []} onChange={(editFields) => patch({ editFields })} placeholder="Nessuno" />
        </div>
      )}

      {step.kind === "modulo" && <FieldsEditor fields={step.fields} all={allFields(def.steps)} onChange={(fields) => patch({ fields })} />}

      {step.kind === "approvazione" && (
        <div>
          <label className={labelCls}>{tr("Se respinto")}</label>
          <select value={step.onReject} onChange={(e) => patch({ onReject: e.target.value as "fine" | "indietro" | "passo" })} className={smallInput}>
            <option value="fine">{tr("Il workflow si chiude")}</option>
            <option value="indietro">{tr("Torna al modulo precedente")}</option>
            <option value="passo">{tr("Torna a un passo a scelta")}</option>
          </select>
          {step.onReject === "passo" && (
            <select value={step.backTo ?? ""} onChange={(e) => patch({ backTo: e.target.value })} className={`${smallInput} mt-1.5`}>
              <option value="">{tasksBefore.length ? "—" : tr("Nessun passo precedente")}</option>
              {tasksBefore.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {step.kind === "condizione" && <ConditionFields step={step} fields={before} patch={patch} />}

      {step.kind === "scadenza" && (
        <>
          <div>
            <label className={labelCls}>{tr("Attendi")}</label>
            <select value={step.mode} onChange={(e) => patch({ mode: e.target.value as "giorni" | "data" })} className={smallInput}>
              <option value="giorni">{tr("Alcuni giorni")}</option>
              <option value="data">{tr("Fino alla data di un campo")}</option>
            </select>
          </div>
          {step.mode === "giorni" ? (
            <div>
              <label className={labelCls}>{tr("Giorni")}</label>
              <input type="number" min={1} value={step.days ?? ""} onChange={(e) => patch({ days: Number(e.target.value) || undefined })} className={smallInput} />
            </div>
          ) : (
            <div>
              <label className={labelCls}>{tr("Campo data")}</label>
              <select value={step.field ?? ""} onChange={(e) => patch({ field: e.target.value })} className={smallInput}>
                <option value="">—</option>
                {before
                  .filter((f) => f.type === "data")
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
              </select>
            </div>
          )}
        </>
      )}

      {step.kind === "notifica" && <NotifyFields step={step} people={active} aboutPerson={def.aboutPerson} fields={before} patch={patch} />}

      {step.kind === "lettera" && <LetterFields step={step} fields={before} patch={patch} />}

      {step.kind === "webhook" && (
        <div>
          <label className={labelCls}>{tr("Indirizzo del sistema (https)")}</label>
          <input value={step.url} onChange={(e) => patch({ url: e.target.value })} placeholder="https://" className={smallInput} />
          <p className="mt-1 text-[11.5px] text-muted">{tr("Riceve in POST il workflow, la persona e i valori dei moduli.")}</p>
        </div>
      )}

      {step.kind === "azione" && (
        <>
          <div>
            <label className={labelCls}>{tr("Azione")}</label>
            <select
              value={step.module && step.action ? `${step.module}:${step.action}` : ""}
              onChange={(e) => {
                const [module = "", action = ""] = e.target.value.split(":");
                patch({ module, action, params: {} });
              }}
              className={smallInput}
            >
              <option value="">{actions.length ? "—" : tr("Nessuna azione dai moduli attivi")}</option>
              {actions.map((a) => (
                <option key={a.key} value={a.key}>
                  {tr(a.action.label)}
                </option>
              ))}
            </select>
          </div>
          {(() => {
            const a = actions.find((x) => x.module === step.module && x.action.id === step.action)?.action;
            if (!a) return null;
            return (
              <>
                <p className="text-[12px] text-muted">{tr(a.description)}</p>
                {(a.params ?? []).map((p) => (
                  <div key={p.key}>
                    <label className={labelCls}>{tr(p.label)}</label>
                    <input value={step.params?.[p.key] ?? ""} onChange={(e) => patch({ params: { ...step.params, [p.key]: e.target.value } })} placeholder={p.placeholder} className={smallInput} />
                  </div>
                ))}
              </>
            );
          })()}
        </>
      )}
    </div>
  );
}

function PersonSelect({ value, people, onChange }: { value?: string; people: { id: string; firstName: string; lastName: string }[]; onChange: (id: string) => void }) {
  return (
    <select value={value ?? ""} onChange={(e) => onChange(e.target.value)} className={smallInput}>
      <option value="">{tr("Scegli la persona")}</option>
      {people.map((u) => (
        <option key={u.id} value={u.id}>
          {fullName(u)}
        </option>
      ))}
    </select>
  );
}

function AssignmentFields({ value, approval, people, aboutPerson, onChange }: { value: Assignment; approval: boolean; people: { id: string; firstName: string; lastName: string }[]; aboutPerson: boolean; onChange: (p: Partial<Assignment>) => void }) {
  const roles = ROLES.filter((r) => aboutPerson || r.value !== "persona");
  const also = value.also ?? [];
  return (
    <>
      <div>
        <label className={labelCls}>{tr("Chi lo svolge")}</label>
        <select value={value.role} onChange={(e) => onChange({ role: e.target.value as WfRole, also: also.filter((r) => r !== e.target.value) })} className={smallInput}>
          {roles.map((r) => (
            <option key={r.value} value={r.value}>
              {tr(r.label)}
            </option>
          ))}
        </select>
        {(value.role === "utente" || also.includes("utente")) && (
          <div className="mt-1.5">
            <PersonSelect value={value.userId} people={people} onChange={(userId) => onChange({ userId })} />
          </div>
        )}
      </div>
      <div>
        <label className={labelCls}>{tr("Insieme a")}</label>
        <MultiSelect
          options={roles.filter((r) => r.value !== value.role).map((r) => ({ value: r.value, label: tr(r.label) }))}
          value={also}
          onChange={(v) => onChange({ also: v as WfRole[] })}
          placeholder="Nessun altro"
        />
        {approval && also.length > 0 && (
          <select value={value.consensus ?? "uno"} onChange={(e) => onChange({ consensus: e.target.value as "uno" | "tutti" })} className={`${smallInput} mt-1.5`}>
            <option value="uno">{tr("Basta l'approvazione di uno")}</option>
            <option value="tutti">{tr("Devono approvare tutti")}</option>
          </select>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={labelCls}>{tr("Giorni per completarlo")}</label>
          <input type="number" min={0} value={value.dueDays ?? ""} onChange={(e) => onChange({ dueDays: Number(e.target.value) || undefined })} placeholder={tr("Senza scadenza")} className={smallInput} />
        </div>
        <div>
          <label className={labelCls}>{tr("Escalation dopo")}</label>
          <input type="number" min={0} value={value.escalateDays ?? ""} onChange={(e) => onChange({ escalateDays: Number(e.target.value) || undefined, escalateTo: value.escalateTo ?? "responsabile" })} placeholder={tr("giorni")} className={smallInput} />
        </div>
      </div>
      {!!value.escalateDays && (
        <div>
          <label className={labelCls}>{tr("Poi")}</label>
          <select value={value.escalateTo ?? "responsabile"} onChange={(e) => onChange({ escalateTo: e.target.value as Assignment["escalateTo"] })} className={smallInput}>
            <option value="responsabile">{tr("Passa anche al suo responsabile")}</option>
            <option value="hr">{tr("Passa anche a HR")}</option>
            {approval && <option value="approva">{tr("Si approva da sola")}</option>}
          </select>
        </div>
      )}
    </>
  );
}

function FieldsEditor({ fields, all, onChange }: { fields: WfField[]; all: WfField[]; onChange: (f: WfField[]) => void }) {
  const config = useSparkConfig();
  const [open, setOpen] = useState<string | null>(null);
  const set = (i: number, p: Partial<WfField>) => onChange(fields.map((f, n) => (n === i ? { ...f, ...p } : f)));
  const move = (i: number, d: number) => {
    const next = [...fields];
    const [f] = next.splice(i, 1);
    next.splice(i + d, 0, f);
    onChange(next);
  };
  const prefills = [...PERSON_ATTRS.map((a) => ({ value: a.value as string, label: tr(a.label) })), ...(config.userFields ?? []).map((f) => ({ value: `extra:${f.key}`, label: f.label }))];
  const numericLabels = all.filter((f) => NUMERIC.includes(f.type) && f.label.trim()).map((f) => f.label.trim());
  return (
    <div>
      <label className={labelCls}>{tr("Campi")}</label>
      <div className="space-y-2">
        {fields.map((f, i) => {
          const more = open === f.id;
          return (
            <div key={f.id} className="rounded-lg border border-line bg-[#fafbfc] p-2">
              <div className="flex items-center gap-1">
                <input value={f.label} onChange={(e) => set(i, { label: e.target.value })} placeholder={tr("Nome del campo")} className={`${smallInput} flex-1`} />
                <Tooltip label="Sposta su">
                  <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={tr("Sposta su")} className="grid h-6 w-6 place-items-center rounded text-muted hover:text-ink disabled:opacity-30">
                    <ArrowUp className="h-3 w-3" />
                  </button>
                </Tooltip>
                <Tooltip label="Sposta giù">
                  <button type="button" disabled={i === fields.length - 1} onClick={() => move(i, 1)} aria-label={tr("Sposta giù")} className="grid h-6 w-6 place-items-center rounded text-muted hover:text-ink disabled:opacity-30">
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </Tooltip>
                <Tooltip label="Togli il campo">
                  <button type="button" onClick={() => onChange(fields.filter((_, n) => n !== i))} aria-label={tr("Togli il campo")} className="grid h-6 w-6 place-items-center rounded text-muted hover:text-red-600">
                    <X className="h-3 w-3" />
                  </button>
                </Tooltip>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <select value={f.type} onChange={(e) => set(i, { type: e.target.value as WfField["type"] })} className={`${smallInput} flex-1`}>
                  {FIELD_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {tr(t.label)}
                    </option>
                  ))}
                </select>
                {f.type !== "calcolato" && (
                  <label className="flex items-center gap-1 whitespace-nowrap text-[11.5px] text-muted">
                    <input type="checkbox" checked={!!f.required} onChange={(e) => set(i, { required: e.target.checked })} className="accent-brand" />
                    {tr("Richiesto")}
                  </label>
                )}
              </div>
              {f.type === "scelta" && (
                <>
                  <select value={f.optionsFrom ?? ""} onChange={(e) => set(i, { optionsFrom: (e.target.value || undefined) as WfField["optionsFrom"] })} className={`${smallInput} mt-1.5`}>
                    <option value="">{tr("Opzioni scritte qui")}</option>
                    <option value="team">{tr("I team dell'azienda")}</option>
                    <option value="societa">{tr("Le società del gruppo")}</option>
                  </select>
                  {!f.optionsFrom && (
                    <input
                      value={(f.options ?? []).join(", ")}
                      onChange={(e) => set(i, { options: e.target.value.split(",").map((o) => o.trimStart()) })}
                      onBlur={(e) => set(i, { options: e.target.value.split(",").map((o) => o.trim()).filter(Boolean) })}
                      placeholder={tr("Opzioni separate da virgola")}
                      className={`${smallInput} mt-1.5`}
                    />
                  )}
                </>
              )}
              {f.type === "calcolato" && (
                <div className="mt-1.5">
                  <input value={f.formula ?? ""} onChange={(e) => set(i, { formula: e.target.value })} placeholder="{RAL} * (1 + {Aumento %} / 100)" className={`${smallInput} font-mono`} />
                  <div className="mt-1 flex flex-wrap gap-1">
                    {numericLabels
                      .filter((l) => l !== f.label.trim())
                      .map((l) => (
                        <button key={l} type="button" onClick={() => set(i, { formula: `${f.formula ?? ""}{${l}}` })} className="rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-semibold text-brand hover:bg-brand hover:text-white">
                          {`{${l}}`}
                        </button>
                      ))}
                  </div>
                </div>
              )}
              {f.type === "tabella" && <ColumnsEditor field={f} onChange={(p) => set(i, p)} />}
              <button type="button" onClick={() => setOpen(more ? null : f.id)} className="mt-1.5 text-[11.5px] font-semibold text-muted hover:text-brand">
                {more ? tr("Meno opzioni") : tr("Altre opzioni")}
                {!more && (f.prefill || f.private) ? " ·" : ""}
                {!more && f.prefill ? ` ${tr("precompilato")}` : ""}
                {!more && f.private ? ` ${tr("riservato")}` : ""}
              </button>
              {more && (
                <div className="mt-1.5 space-y-1.5">
                  {!["tabella", "allegato", "calcolato"].includes(f.type) && (
                    <select value={f.prefill ?? ""} onChange={(e) => set(i, { prefill: (e.target.value || undefined) as WfField["prefill"] })} className={smallInput}>
                      <option value="">{tr("Non precompilato")}</option>
                      {prefills.map((p) => (
                        <option key={p.value} value={p.value}>
                          {tr("Precompila con: {0}", [p.label])}
                        </option>
                      ))}
                    </select>
                  )}
                  <label className="flex items-center gap-1.5 text-[12px]">
                    <input type="checkbox" checked={!!f.private} onChange={(e) => set(i, { private: e.target.checked || undefined })} className="accent-brand" />
                    {tr("Riservato: non visibile alla persona interessata")}
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button type="button" onClick={() => onChange([...fields, { id: wfId("f"), label: "", type: "testo" }])} className="mt-2 flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline">
        <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi campo")}
      </button>
    </div>
  );
}

function ColumnsEditor({ field, onChange }: { field: WfField; onChange: (p: Partial<WfField>) => void }) {
  const cols = field.columns ?? [];
  const set = (i: number, p: Partial<NonNullable<WfField["columns"]>[number]>) => onChange({ columns: cols.map((c, n) => (n === i ? { ...c, ...p } : c)) });
  return (
    <div className="mt-1.5 space-y-1">
      {cols.map((c, i) => (
        <div key={c.id} className="flex items-center gap-1">
          <input value={c.label} onChange={(e) => set(i, { label: e.target.value })} placeholder={tr("Colonna")} className={`${smallInput} flex-1`} />
          <select value={c.type} onChange={(e) => set(i, { type: e.target.value as typeof c.type })} className={`${smallInput} w-24`}>
            {COLUMN_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {tr(t.label)}
              </option>
            ))}
          </select>
          <Tooltip label="Togli la colonna">
            <button type="button" onClick={() => onChange({ columns: cols.filter((_, n) => n !== i) })} aria-label={tr("Togli la colonna")} className="grid h-6 w-6 place-items-center rounded text-muted hover:text-red-600">
              <X className="h-3 w-3" />
            </button>
          </Tooltip>
        </div>
      ))}
      {cols
        .map((c, i) => [c, i] as const)
        .filter(([c]) => c.type === "scelta")
        .map(([c, i]) => (
          <input key={c.id} value={(c.options ?? []).join(", ")} onChange={(e) => set(i, { options: e.target.value.split(",").map((o) => o.trimStart()) })} placeholder={tr("Opzioni di {0}, separate da virgola", [c.label || "—"])} className={smallInput} />
        ))}
      <button type="button" onClick={() => onChange({ columns: [...cols, { id: wfId("c"), label: "", type: "testo" }] })} className="flex items-center gap-1 text-[11.5px] font-semibold text-brand hover:underline">
        <Plus className="h-3 w-3" /> {tr("Aggiungi colonna")}
      </button>
      <label className="flex items-center gap-1.5 text-[12px]">
        <input type="checkbox" checked={field.rowsFrom === "riporti"} onChange={(e) => onChange({ rowsFrom: e.target.checked ? "riporti" : undefined })} className="accent-brand" />
        {tr("Una riga per ogni riporto diretto")}
      </label>
    </div>
  );
}

/** Tests of a condition: fields of earlier forms or data of the person, all (E) or any (O). */
function ConditionFields({ step, fields, patch }: { step: Extract<WfStep, { kind: "condizione" }>; fields: WfField[]; patch: (p: Partial<WfStep>) => void }) {
  const config = useSparkConfig();
  const rules = rulesOf(step);
  const write = (next: CondRule[]) => {
    const [first, ...rest] = next.length ? next : [{ field: "", op: "eq" as const, value: "" }];
    patch({ field: first.field, op: first.op, value: first.value, rules: rest.length ? rest : undefined, match: rest.length ? (step.match ?? "tutte") : undefined });
  };
  const attrs = [...PERSON_ATTRS.map((a) => ({ value: `p:${a.value}`, label: tr(a.label) })), ...(config.userFields ?? []).map((f) => ({ value: `p:extra:${f.key}`, label: f.label }))];
  return (
    <div>
      <label className={labelCls}>{tr("Se")}</label>
      <div className="space-y-2">
        {rules.map((r, i) => {
          const field = fields.find((f) => f.id === r.field);
          const kind = r.field.startsWith("p:") ? "text" : !field ? "any" : NUMERIC.includes(field.type) ? "num" : field.type === "si_no" ? "bool" : "text";
          const ops = OPS.filter((o) => o.types === "any" || o.types === kind || (kind === "any" && o.types !== "bool"));
          const setRule = (p: Partial<CondRule>) => write(rules.map((x, n) => (n === i ? { ...x, ...p } : x)));
          return (
            <div key={i} className="space-y-1.5 rounded-lg border border-line bg-[#fafbfc] p-2">
              {i > 0 && <p className="text-[10.5px] font-bold uppercase text-muted">{step.match === "una" ? tr("oppure") : tr("e")}</p>}
              <div className="flex items-center gap-1">
                <select
                  value={r.field}
                  onChange={(e) => {
                    const f = fields.find((x) => x.id === e.target.value);
                    setRule({ field: e.target.value, ...(f?.type === "si_no" ? { op: "si" as const, value: "" } : NUMERIC.includes(f?.type ?? "testo") ? { op: "gt" as const } : { op: "eq" as const }) });
                  }}
                  className={`${smallInput} flex-1`}
                >
                  <option value="">—</option>
                  {fields.length > 0 && (
                    <optgroup label={tr("Campi dei moduli")}>
                      {fields.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label={tr("Dati della persona")}>
                    {attrs.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </optgroup>
                </select>
                {rules.length > 1 && (
                  <Tooltip label="Togli la condizione">
                    <button type="button" onClick={() => write(rules.filter((_, n) => n !== i))} aria-label={tr("Togli la condizione")} className="grid h-6 w-6 place-items-center rounded text-muted hover:text-red-600">
                      <X className="h-3 w-3" />
                    </button>
                  </Tooltip>
                )}
              </div>
              <div className="flex gap-2">
                <select value={r.op} onChange={(e) => setRule({ op: e.target.value as CondRule["op"] })} className={`${smallInput} flex-1`}>
                  {ops.map((o) => (
                    <option key={o.value} value={o.value}>
                      {tr(o.label)}
                    </option>
                  ))}
                </select>
                {r.op !== "si" && r.op !== "no" &&
                  (field?.type === "scelta" && !field.optionsFrom ? (
                    <select value={r.value} onChange={(e) => setRule({ value: e.target.value })} className={`${smallInput} flex-1`}>
                      <option value="">—</option>
                      {(field.options ?? []).map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input value={r.value} onChange={(e) => setRule({ value: e.target.value })} placeholder={tr("Valore")} className={`${smallInput} flex-1`} />
                  ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" onClick={() => write([...rules, { field: "", op: "eq", value: "" }])} className="flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline">
          <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi condizione")}
        </button>
        {rules.length > 1 && (
          <div className="ml-auto flex rounded-lg bg-canvas p-0.5 text-[11.5px] font-semibold">
            {(
              [
                ["tutte", "Tutte"],
                ["una", "Almeno una"],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" onClick={() => patch({ match: v })} className={`rounded-md px-2 py-0.5 ${(step.match ?? "tutte") === v ? "bg-white text-ink shadow-sm" : "text-muted"}`}>
                {tr(l)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const VARS = ["persona", "richiedente", "workflow", "azienda"];

function NotifyFields({ step, people, aboutPerson, fields, patch }: { step: Extract<WfStep, { kind: "notifica" }>; people: { id: string; firstName: string; lastName: string }[]; aboutPerson: boolean; fields: WfField[]; patch: (p: Partial<WfStep>) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const insert = (v: string) => {
    const el = area.current;
    const at = el?.selectionStart ?? step.text.length;
    patch({ text: `${step.text.slice(0, at)}{${v}}${step.text.slice(at)}` });
  };
  return (
    <>
      <div>
        <label className={labelCls}>{tr("Destinatari")}</label>
        <div className="space-y-1">
          {ROLES.filter((r) => aboutPerson || r.value !== "persona").map((r) => (
            <label key={r.value} className="flex items-center gap-2 text-[12.5px]">
              <input
                type="checkbox"
                checked={step.to.includes(r.value)}
                onChange={(e) => patch({ to: e.target.checked ? [...step.to, r.value] : step.to.filter((x) => x !== r.value) })}
                className="accent-brand"
              />
              {tr(r.label)}
            </label>
          ))}
        </div>
        {step.to.includes("utente") && (
          <div className="mt-1.5">
            <PersonSelect value={step.userId} people={people} onChange={(userId) => patch({ userId })} />
          </div>
        )}
      </div>
      <div>
        <label className={labelCls}>{tr("Oggetto")}</label>
        <input value={step.subject} onChange={(e) => patch({ subject: e.target.value })} className={smallInput} />
      </div>
      <div>
        <label className={labelCls}>{tr("Testo")}</label>
        <textarea ref={area} value={step.text} onChange={(e) => patch({ text: e.target.value })} rows={4} className={smallInput} />
        <div className="mt-1.5 flex flex-wrap gap-1">
          {[...VARS, ...fields.map((f) => f.label.toLowerCase())].map((v) => (
            <button key={v} type="button" onClick={() => insert(v)} className="rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-semibold text-brand hover:bg-brand hover:text-white">
              {`{${v}}`}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function LetterFields({ step, fields, patch }: { step: Extract<WfStep, { kind: "lettera" }>; fields: WfField[]; patch: (p: Partial<WfStep>) => void }) {
  const [letters] = useCollection<LetterTemplate>("letters");
  return (
    <>
      <div>
        <label className={labelCls}>{tr("Modello di lettera")}</label>
        <select value={step.template ?? ""} onChange={(e) => patch({ template: e.target.value })} className={smallInput}>
          <option value="">{letters.length ? "—" : tr("Nessun modello in Gestione Lettere")}</option>
          {letters.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>
      {fields.length > 0 && (
        <div>
          <label className={labelCls}>{tr("Variabili del workflow")}</label>
          <div className="flex flex-wrap gap-1">
            {fields.map((f) => (
              <span key={f.id} className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-muted">{`{{${fieldKey(f.label)}}}`}</span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// ----- preview -----

function Preview({ def, fieldLabel, nameOf, onClose }: { def: WorkflowDef; fieldLabel: (id?: string) => string; nameOf: (id?: string) => string; onClose: () => void }) {
  const lines = useMemo(() => {
    const out: { depth: number; step?: WfStep; text?: string }[] = [];
    const walk = (list: WfStep[], depth: number) => {
      for (const s of list) {
        out.push({ depth, step: s });
        if (s.kind === "condizione") {
          out.push({ depth: depth + 1, text: tr("Se sì") });
          walk(s.yes, depth + 2);
          out.push({ depth: depth + 1, text: tr("Se no") });
          walk(s.no, depth + 2);
        }
      }
    };
    walk(def.steps, 0);
    return out;
  }, [def.steps]);
  const opLabel = (s: Extract<WfStep, { kind: "condizione" }>) =>
    rulesOf(s)
      .map((r) => `${fieldLabel(r.field)} ${tr(OPS.find((o) => o.value === r.op)?.label ?? "")}${r.op === "si" || r.op === "no" ? "" : ` ${r.value}`}`)
      .join(s.match === "una" ? ` ${tr("oppure")} ` : ` ${tr("e")} `);
  return (
    <Modal title={def.name || "Anteprima"} onClose={onClose} width="max-w-xl">
      <div className="space-y-1.5 text-[12.5px]">
        <p className="text-muted">
          {tr("Avviato da")}: {def.starters.map((s) => tr(STARTERS.find((x) => x.value === s)?.label ?? s)).join(", ") || "—"}
        </p>
        {lines.map((l, i) =>
          l.text ? (
            <p key={i} className="text-[11px] font-bold uppercase tracking-wide text-muted" style={{ paddingLeft: l.depth * 18 }}>
              {l.text}
            </p>
          ) : (
            <div key={i} className="flex items-center gap-2" style={{ paddingLeft: l.depth * 18 }}>
              <KindIcon kind={l.step!.kind} size="sm" />
              <span className="font-semibold">{l.step!.title}</span>
              <span className="text-muted">
                {l.step!.kind === "condizione" ? opLabel(l.step!) : stepSubtitle(l.step!, fieldLabel, nameOf)}
                {l.step!.kind === "modulo" && ` · ${l.step!.fields.map((f) => f.label).join(", ")}`}
                {l.step!.kind === "approvazione" && l.step!.onReject === "indietro" && ` · ${tr("se respinto torna al modulo")}`}
              </span>
            </div>
          ),
        )}
        {!def.steps.length && <p className="text-muted">{tr("Nessun blocco")}</p>}
      </div>
    </Modal>
  );
}

