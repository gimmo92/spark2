"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Eye, Flag, GripVertical, Plus, Sparkles, Trash2, TriangleAlert, X } from "lucide-react";
import { tr } from "../i18n/i18n";
import { Modal, PrimaryButton, Popover, Tooltip } from "../ui/ui";
import { useCollection } from "../data/DataProvider";
import type { LetterTemplate } from "../letters/data";
import { fullName } from "../people/data";
import {
  FIELD_TYPES,
  NUMERIC,
  OPS,
  ROLES,
  STARTERS,
  STEP_KINDS,
  allFields,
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
  type Slot,
  type StepKind,
  type WfField,
  type WfRole,
  type WfStep,
  type WorkflowDef,
} from "./model";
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
  const { defs, saveDef, runs, users, nameOf, canManage, hydrated } = useWorkflows();
  const { notify } = useCore();
  const [chatOpen, setChatOpen] = useState(true);
  /** The draft comes from an assistant proposal: its new / changed blocks are marked until saved. */
  const [fromAi, setFromAi] = useState(false);
  const stored = defs.find((d) => d.id === id);
  const [draft, setDraft] = useState<WorkflowDef | null>(null);
  const [sel, setSel] = useState<string>("avvio");
  const [drag, setDrag] = useState<Drag>(null);
  const [showIssues, setShowIssues] = useState(false);
  const [preview, setPreview] = useState(false);
  const def = draft ?? stored;
  const dirty = !!draft;

  // don't lose unsaved changes when the tab closes
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  if (!hydrated) return null;
  if (!def || !canManage)
    return (
      <div className="card p-6 text-center text-[13px] text-muted">
        {tr("Workflow non trovato")} ·{" "}
        <Link href="/workflow/configura" className="font-semibold text-brand">
          {tr("Torna ai workflow")}
        </Link>
      </div>
    );

  const edit = (fn: (d: WorkflowDef) => WorkflowDef) => setDraft((prev) => fn(prev ?? def));
  const setSteps = (fn: (s: WfStep[]) => WfStep[]) => edit((d) => ({ ...d, steps: fn(d.steps) }));
  const patchStep = (stepId: string, patch: Partial<WfStep>) => setSteps((s) => mapSteps(s, (x) => (x.id === stepId ? ({ ...x, ...patch } as WfStep) : x)));
  const issues = validate(def);
  const bad = new Set(issues.map((i) => i.stepId).filter(Boolean));
  const running = runs.filter((r) => r.workflowId === def.id && r.status === "in_corso").length;

  const save = (status = def.status) => {
    const now = new Date().toISOString();
    saveDef({ ...def, status, updatedAt: now, ...(status === "pubblicato" && { publishedAt: now }) });
    setDraft(null);
    setFromAi(false);
  };
  const publish = () => {
    if (issues.length) return setShowIssues(true);
    setShowIssues(false);
    save("pubblicato");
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

  const fieldLabel = (fid?: string) => allFields(def.steps).find((f) => f.id === fid)?.label ?? "—";
  const selected = sel === "avvio" ? undefined : findStep(def.steps, sel);

  const marks = fromAi && stored ? changes(stored, def).marks : new Map<string, "nuovo" | "modificato">();
  const ctx: FlowCtx = { drag, setDrag, drop, add, sel, setSel, bad: showIssues ? bad : new Set(), fieldLabel, nameOf, marks };
  const applyProposal = (p: WfContent) => {
    setDraft({ ...def, ...p });
    setFromAi(true);
    setSel("avvio");
    setShowIssues(false);
    notify(tr("Proposta caricata nell'editor: salva o pubblica per renderla effettiva."));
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
        <DefStatusPill status={def.status} />
        {dirty && <span className="text-[11.5px] font-semibold text-amber-700">{tr("Modifiche non salvate")}</span>}
        {running > 0 && def.status === "pubblicato" && <span className="text-[11.5px] text-muted">{tr("{0} in corso: le modifiche valgono per i nuovi avvii", [running])}</span>}
        <div className="ml-auto flex items-center gap-2">
          {!chatOpen && (
            <button type="button" onClick={() => setChatOpen(true)} className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand">
              <Sparkles className="h-3.5 w-3.5 text-brand" /> {tr("Assistente")}
            </button>
          )}
          <button type="button" onClick={() => setPreview(true)} className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand">
            <Eye className="h-3.5 w-3.5" /> {tr("Anteprima")}
          </button>
          {dirty && (
            <button type="button" onClick={() => save()} className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand">
              {def.status === "pubblicato" ? tr("Salva e pubblica") : tr("Salva bozza")}
            </button>
          )}
          {(def.status !== "pubblicato" || dirty) && (
            <PrimaryButton onClick={publish} className="px-3.5 py-2">
              {tr("Pubblica")}
            </PrimaryButton>
          )}
        </div>
      </div>

      {showIssues && issues.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12.5px] text-amber-900">
          <p className="mb-1 flex items-center gap-1.5 font-semibold">
            <TriangleAlert className="h-3.5 w-3.5" /> {tr("Prima di pubblicare")}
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
          <AssistantPanel workflowId={def.id} base={stored ?? def} current={def} onApply={applyProposal} onClose={() => setChatOpen(false)} />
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
        <div className="overflow-auto bg-[radial-gradient(#dfe3ea_1px,transparent_1px)] [background-size:16px_16px] px-6 py-6">
          <div className="mx-auto flex w-max min-w-full flex-col items-center">
            <NodeCard
              active={sel === "avvio"}
              onClick={() => setSel("avvio")}
              icon={<KindIcon kind="avvio" />}
              title={tr("Avvio")}
              subtitle={def.starters.map((s) => tr(STARTERS.find((x) => x.value === s)?.label ?? s)).join(" · ") || tr("Scegli chi può avviarlo")}
              error={showIssues && issues.some((i) => !i.stepId)}
            />
            <Flow steps={def.steps} ctx={ctx} />
            <div className="flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1 text-[11.5px] font-semibold text-muted">
              <Flag className="h-3 w-3" /> {tr("Fine")}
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
};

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
      subtitle={stepSubtitle(step, ctx.fieldLabel, ctx.nameOf)}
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
    </div>
  );
}

function StepSettings({ step, def, users, patch, remove }: { step: WfStep; def: WorkflowDef; users: { id: string; firstName: string; lastName: string; status: string }[]; patch: (p: Partial<WfStep>) => void; remove: () => void }) {
  const active = users.filter((u) => u.status !== "disattivato").sort((a, b) => fullName(a).localeCompare(fullName(b)));
  const before = fieldsBefore(def.steps, step.id);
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

      {isTask(step) && <AssignmentFields value={step} people={active} aboutPerson={def.aboutPerson} onChange={patch} />}

      {(step.kind === "modulo" || step.kind === "approvazione" || step.kind === "gestionale") && (
        <div>
          <label className={labelCls}>{tr("Istruzioni")}</label>
          <textarea value={step.description ?? ""} onChange={(e) => patch({ description: e.target.value })} rows={2} className={smallInput} />
        </div>
      )}

      {step.kind === "modulo" && <FieldsEditor fields={step.fields} onChange={(fields) => patch({ fields })} />}

      {step.kind === "approvazione" && (
        <div>
          <label className={labelCls}>{tr("Se respinto")}</label>
          <select value={step.onReject} onChange={(e) => patch({ onReject: e.target.value as "fine" | "indietro" })} className={smallInput}>
            <option value="fine">{tr("Il workflow si chiude")}</option>
            <option value="indietro">{tr("Torna al modulo precedente")}</option>
          </select>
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

function AssignmentFields({ value, people, aboutPerson, onChange }: { value: Assignment; people: { id: string; firstName: string; lastName: string }[]; aboutPerson: boolean; onChange: (p: Partial<Assignment>) => void }) {
  return (
    <>
      <div>
        <label className={labelCls}>{tr("Chi lo svolge")}</label>
        <select value={value.role} onChange={(e) => onChange({ role: e.target.value as WfRole })} className={smallInput}>
          {ROLES.filter((r) => aboutPerson || r.value !== "persona").map((r) => (
            <option key={r.value} value={r.value}>
              {tr(r.label)}
            </option>
          ))}
        </select>
        {value.role === "utente" && (
          <div className="mt-1.5">
            <PersonSelect value={value.userId} people={people} onChange={(userId) => onChange({ userId })} />
          </div>
        )}
      </div>
      <div>
        <label className={labelCls}>{tr("Giorni per completarlo")}</label>
        <input type="number" min={0} value={value.dueDays ?? ""} onChange={(e) => onChange({ dueDays: Number(e.target.value) || undefined })} placeholder={tr("Senza scadenza")} className={smallInput} />
      </div>
    </>
  );
}

function FieldsEditor({ fields, onChange }: { fields: WfField[]; onChange: (f: WfField[]) => void }) {
  const set = (i: number, p: Partial<WfField>) => onChange(fields.map((f, n) => (n === i ? { ...f, ...p } : f)));
  const move = (i: number, d: number) => {
    const next = [...fields];
    const [f] = next.splice(i, 1);
    next.splice(i + d, 0, f);
    onChange(next);
  };
  return (
    <div>
      <label className={labelCls}>{tr("Campi")}</label>
      <div className="space-y-2">
        {fields.map((f, i) => (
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
              <label className="flex items-center gap-1 whitespace-nowrap text-[11.5px] text-muted">
                <input type="checkbox" checked={!!f.required} onChange={(e) => set(i, { required: e.target.checked })} className="accent-brand" />
                {tr("Richiesto")}
              </label>
            </div>
            {f.type === "scelta" && (
              <input
                value={(f.options ?? []).join(", ")}
                onChange={(e) => set(i, { options: e.target.value.split(",").map((o) => o.trimStart()) })}
                onBlur={(e) => set(i, { options: e.target.value.split(",").map((o) => o.trim()).filter(Boolean) })}
                placeholder={tr("Opzioni separate da virgola")}
                className={`${smallInput} mt-1.5`}
              />
            )}
          </div>
        ))}
      </div>
      <button type="button" onClick={() => onChange([...fields, { id: wfId("f"), label: "", type: "testo" }])} className="mt-2 flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline">
        <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi campo")}
      </button>
    </div>
  );
}

function ConditionFields({ step, fields, patch }: { step: Extract<WfStep, { kind: "condizione" }>; fields: WfField[]; patch: (p: Partial<WfStep>) => void }) {
  const field = fields.find((f) => f.id === step.field);
  const kind = !field ? "any" : NUMERIC.includes(field.type) ? "num" : field.type === "si_no" ? "bool" : "text";
  const ops = OPS.filter((o) => o.types === "any" || o.types === kind || (kind === "any" && o.types !== "bool"));
  return (
    <>
      <div>
        <label className={labelCls}>{tr("Se il campo")}</label>
        <select
          value={step.field}
          onChange={(e) => {
            const f = fields.find((x) => x.id === e.target.value);
            patch({ field: e.target.value, ...(f?.type === "si_no" ? { op: "si" as const, value: "" } : NUMERIC.includes(f?.type ?? "testo") ? { op: "gt" as const } : { op: "eq" as const }) });
          }}
          className={smallInput}
        >
          <option value="">{fields.length ? "—" : tr("Nessun campo nei moduli precedenti")}</option>
          {fields.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-2">
        <select value={step.op} onChange={(e) => patch({ op: e.target.value as typeof step.op })} className={`${smallInput} flex-1`}>
          {ops.map((o) => (
            <option key={o.value} value={o.value}>
              {tr(o.label)}
            </option>
          ))}
        </select>
        {step.op !== "si" && step.op !== "no" &&
          (field?.type === "scelta" ? (
            <select value={step.value} onChange={(e) => patch({ value: e.target.value })} className={`${smallInput} flex-1`}>
              <option value="">—</option>
              {(field.options ?? []).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : (
            <input value={step.value} onChange={(e) => patch({ value: e.target.value })} placeholder={tr("Valore")} className={`${smallInput} flex-1`} />
          ))}
      </div>
    </>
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
  const opLabel = (s: Extract<WfStep, { kind: "condizione" }>) => `${fieldLabel(s.field)} ${tr(OPS.find((o) => o.value === s.op)?.label ?? "")}${s.op === "si" || s.op === "no" ? "" : ` ${s.value}`}`;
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

