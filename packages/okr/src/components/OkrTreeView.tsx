"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown, ChevronUp, Clock, Expand, Minus, Plus, Shrink, Unlink } from "lucide-react";
import { GhostButton, Modal, PrimaryButton, Switch, Tooltip, tr } from "@spark/core";
import { LEVEL_LABEL, descendants, expectedProgress, healthOf, isStale, krProgress, okrProgress, okrTree, type Okr, type OkrLevel, type OkrNode } from "../lib/okr";
import { useOkrs } from "../store";
import { HealthPill, Progress, pct } from "./parts";

const href = (id: string) => `/okr/dettaglio?id=${encodeURIComponent(id)}`;
/** Levels open when the view loads (and after "Comprimi"). */
const OPEN_DEPTH = 2;
const ZOOMS = [0.6, 0.75, 0.9, 1];
const LINE = "bg-[#cdd5e1]";
const LEVEL_STYLE: Record<OkrLevel, { chip: string; edge: string }> = {
  azienda: { chip: "bg-[#24324a] text-white", edge: "border-t-[#24324a]" },
  team: { chip: "bg-brand text-white", edge: "border-t-brand" },
  persona: { chip: "bg-[#eef1f5] text-[#5b6476]", edge: "border-t-[#c3cbd8]" },
};

/**
 * OKR → Albero: the alignment ("Contribuisce a") as a top-down tree of cards, company objectives at the
 * top. Objectives without children are stacked under their parent; objectives linked to nothing and
 * supporting nothing are listed apart. Expand / collapse, zoom, key results inside the cards. Whoever may
 * edit an objective drags it onto another to change what it contributes to (loops refused).
 */
export function OkrTreeView({ list }: { list: Okr[] }) {
  const t = useOkrs();
  const [zoom, setZoom] = useState(ZOOMS.length - 1);
  const [showKrs, setShowKrs] = useState(false);
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [allOpen, setAllOpen] = useState(false);
  const [dragging, setDragging] = useState<Okr | null>(null);
  const [move, setMove] = useState<{ okr: Okr; to: Okr | null } | null>(null);

  const tree = okrTree(list);
  const linked = tree.filter((n) => n.children.length);
  const loose = tree.filter((n) => !n.children.length).map((n) => n.okr);
  const depthOf = (n: OkrNode, d: number): number => (n.children.length ? Math.max(...n.children.map((c) => depthOf(c, d + 1))) : d);

  const isOpen = (id: string, depth: number) => (allOpen || depth < OPEN_DEPTH) !== toggled.has(id);
  const toggle = (id: string) =>
    setToggled((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });
  const canDrop = (to: Okr | null) => !!dragging && (to ? to.id !== dragging.parentId && !descendants(t.okrs, dragging.id).has(to.id) : !!dragging.parentId);
  const card: CardCtx = {
    showKrs,
    dragging,
    canDrag: (o) => t.canEdit(o),
    canDrop,
    onDragStart: setDragging,
    onDragEnd: () => setDragging(null),
    onDrop: (to) => dragging && canDrop(to) && setMove({ okr: dragging, to }),
  };

  const confirmMove = () => {
    if (!move) return;
    t.save({ ...move.okr, parentId: move.to?.id });
    t.notify(move.to ? tr("«{0}» ora contribuisce a «{1}»", [move.okr.title, move.to.title]) : tr("«{0}» non contribuisce più ad altri obiettivi", [move.okr.title]));
    setMove(null);
  };

  const btn = "grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white hover:text-ink disabled:opacity-40";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] text-muted">
          {tr("{0} obiettivi collegati · {1} livelli", [list.length - loose.length, linked.length ? Math.max(...linked.map((n) => depthOf(n, 1))) : 0])}
        </span>
        <label className="ml-auto flex items-center gap-2 text-[12.5px] text-muted">
          <Switch checked={showKrs} onChange={setShowKrs} label="Mostra i key result" /> {tr("Mostra i key result")}
        </label>
        <span className="mx-1 h-5 w-px bg-line" />
        <Tooltip label={tr("Espandi tutto")}>
          <button type="button" aria-label={tr("Espandi tutto")} onClick={() => (setAllOpen(true), setToggled(new Set()))} className={btn}>
            <Expand className="h-4 w-4" />
          </button>
        </Tooltip>
        <Tooltip label={tr("Comprimi")}>
          <button type="button" aria-label={tr("Comprimi")} onClick={() => (setAllOpen(false), setToggled(new Set()))} className={btn}>
            <Shrink className="h-4 w-4" />
          </button>
        </Tooltip>
        <Tooltip label={tr("Riduci")}>
          <button type="button" aria-label={tr("Riduci")} disabled={zoom === 0} onClick={() => setZoom((z) => z - 1)} className={btn}>
            <Minus className="h-4 w-4" />
          </button>
        </Tooltip>
        <span className="w-10 text-center text-[12px] font-semibold tabular-nums text-muted">{Math.round(ZOOMS[zoom] * 100)}%</span>
        <Tooltip label={tr("Ingrandisci")}>
          <button type="button" aria-label={tr("Ingrandisci")} disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom((z) => z + 1)} className={btn}>
            <Plus className="h-4 w-4" />
          </button>
        </Tooltip>
      </div>

      {dragging && <DropZone active={canDrop(null)} onDrop={() => canDrop(null) && setMove({ okr: dragging, to: null })} />}

      {linked.length > 0 ? (
        <div className="card thin-scroll overflow-auto p-6">
          <div className="mx-auto flex w-max items-start gap-10" style={{ zoom: ZOOMS[zoom] }}>
            {linked.map((n) => (
              <Subtree key={n.okr.id} node={n} depth={0} isOpen={isOpen} toggle={toggle} card={card} />
            ))}
          </div>
        </div>
      ) : (
        <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Nessun obiettivo collegato: indica a quale obiettivo contribuisce ciascuno, o trascina un obiettivo su un altro.")}</div>
      )}

      {loose.length > 0 && (
        <section className="card p-4">
          <h2 className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">
            <Unlink className="h-3.5 w-3.5" /> {tr("Obiettivi non collegati")} · {loose.length}
          </h2>
          <div className="flex flex-wrap gap-3">
            {loose.map((o) => (
              <OkrCard key={o.id} okr={o} card={card} />
            ))}
          </div>
        </section>
      )}

      {move && (
        <Modal
          title={tr("Cambiare l'allineamento?")}
          onClose={() => setMove(null)}
          width="max-w-md"
          footer={
            <>
              <GhostButton onClick={() => setMove(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton onClick={confirmMove}>{tr("Conferma")}</PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">
            {move.to ? tr("«{0}» contribuirà a «{1}».", [move.okr.title, move.to.title]) : tr("«{0}» non contribuirà più ad altri obiettivi.", [move.okr.title])}
          </p>
        </Modal>
      )}
    </div>
  );
}

type CardCtx = {
  showKrs: boolean;
  dragging: Okr | null;
  canDrag: (o: Okr) => boolean;
  canDrop: (to: Okr) => boolean;
  onDragStart: (o: Okr) => void;
  onDragEnd: () => void;
  onDrop: (to: Okr) => void;
};

function Subtree({ node, depth, isOpen, toggle, card }: { node: OkrNode; depth: number; isOpen: (id: string, depth: number) => boolean; toggle: (id: string) => void; card: CardCtx }) {
  const open = node.children.length > 0 && isOpen(node.okr.id, depth);
  const branches = node.children.filter((c) => c.children.length);
  const leaves = node.children.filter((c) => !c.children.length).map((c) => c.okr);
  const columns = [...branches.map((b) => ({ key: b.okr.id, node: b as OkrNode | null })), ...(leaves.length ? [{ key: "_leaves", node: null }] : [])];
  return (
    <div className="flex flex-col items-center">
      <OkrCard okr={node.okr} card={card} count={node.children.length} open={open} onToggle={node.children.length ? () => toggle(node.okr.id) : undefined} />
      {open && (
        <>
          <span className={`h-5 w-px ${LINE}`} />
          <div className="flex items-start">
            {columns.map((c, i) => (
              <div key={c.key} className="relative flex flex-col items-center px-3 pt-5">
                {columns.length > 1 && <span className={`absolute top-0 h-px ${LINE}`} style={{ left: i === 0 ? "50%" : 0, right: i === columns.length - 1 ? "50%" : 0 }} />}
                <span className={`absolute left-1/2 top-0 h-5 w-px ${LINE}`} />
                {c.node ? (
                  <Subtree node={c.node} depth={depth + 1} isOpen={isOpen} toggle={toggle} card={card} />
                ) : (
                  <div className="flex flex-col gap-2">
                    {leaves.map((o) => (
                      <OkrCard key={o.id} okr={o} card={card} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function OkrCard({ okr: o, card, count = 0, open, onToggle }: { okr: Okr; card: CardCtx; count?: number; open?: boolean; onToggle?: () => void }) {
  const t = useOkrs();
  const [over, setOver] = useState(false);
  const draggable = card.canDrag(o);
  const droppable = !!card.dragging && card.dragging.id !== o.id && card.canDrop(o);
  const health = healthOf(o);
  const style = LEVEL_STYLE[o.level];

  return (
    <div
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", o.id);
        card.onDragStart(o);
      }}
      onDragEnd={card.onDragEnd}
      onDragOver={(e) => {
        if (!droppable) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        card.onDrop(o);
      }}
      className={`relative w-[260px] rounded-xl border border-t-[3px] bg-white px-3 pb-3 pt-2.5 text-left shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition-[box-shadow,border-color,opacity] ${style.edge} ${
        over ? "border-brand ring-3 ring-brand/20" : "border-x-line border-b-line"
      } ${card.dragging?.id === o.id ? "opacity-40" : ""} ${o.closed ? "opacity-60" : ""} ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <div className="flex items-center gap-1.5">
        <span className={`rounded px-1.5 py-px text-[10px] font-bold uppercase tracking-wide ${style.chip}`}>{o.level === "team" && o.team ? o.team : tr(LEVEL_LABEL[o.level])}</span>
        {isStale(o) && (
          <Tooltip label={tr("Nessun aggiornamento da più di 2 settimane")}>
            <Clock className="h-3.5 w-3.5 text-amber-600" aria-label={tr("Da aggiornare")} />
          </Tooltip>
        )}
        <span className="ml-auto">{o.closed ? <span className="text-[11px] text-muted">{tr("Chiuso")}</span> : <HealthPill health={health} />}</span>
      </div>
      <Link href={href(o.id)} draggable={false} className="mt-1.5 line-clamp-2 block text-[13px] font-semibold leading-snug hover:text-brand">
        {o.title}
      </Link>
      <p className="mt-0.5 truncate text-[11.5px] text-muted">{t.ownerName(o)}</p>
      <Progress value={okrProgress(o)} health={health} expected={o.closed ? undefined : expectedProgress(o.cycle)} className="mt-2" />
      {card.showKrs && o.keyResults.length > 0 && (
        <ul className="mt-2 space-y-1 border-t border-line pt-2">
          {o.keyResults.map((k) => (
            <li key={k.id} className="flex items-center gap-2 text-[11px]">
              <span className="min-w-0 flex-1 truncate text-ink/80">{k.title || "—"}</span>
              <span className="w-9 shrink-0 text-right font-semibold tabular-nums text-muted">{pct(krProgress(k))}</span>
            </li>
          ))}
        </ul>
      )}
      {onToggle && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="absolute -bottom-2.5 left-1/2 inline-flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-line bg-white px-1.5 py-px text-[10.5px] font-bold tabular-nums text-muted hover:border-brand hover:text-brand"
        >
          <Tooltip label={open ? tr("Comprimi") : tr("{0} obiettivi contribuiscono", [count])}>
            <span className="inline-flex items-center gap-0.5">
              {count}
              {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </span>
          </Tooltip>
        </button>
      )}
    </div>
  );
}

function DropZone({ active, onDrop }: { active: boolean; onDrop: () => void }) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        if (!active) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDrop();
      }}
      className={`flex items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-3 text-[12.5px] font-semibold ${
        !active ? "border-line text-faint" : over ? "border-brand bg-brand-soft text-brand" : "border-brand/40 text-brand"
      }`}
    >
      <Unlink className="h-3.5 w-3.5" /> {tr("Trascina qui per scollegarlo dall'obiettivo superiore")}
    </div>
  );
}
