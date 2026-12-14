"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Minus, Plus, Search, Shrink, Expand, X } from "lucide-react";
import { useAccess } from "../access/useAccess";
import { useCore, useOrg } from "../shell/SparkProvider";
import { GhostButton, Modal, PrimaryButton, Tooltip } from "../ui/ui";
import { localeTag, tr } from "../i18n/i18n";
import { fullName, type User } from "./data";
import { buildOrgTree, createsLoop, flatten, orgDepth, pathTo, spanOfControl, type OrgNode } from "./orgTree";

/** Levels open when the page loads (and after "Comprimi"). */
const OPEN_DEPTH = 2;
const ZOOMS = [0.6, 0.75, 0.9, 1];

const initials = (u: User) => (u.firstName[0] + (u.lastName[0] ?? "")).toUpperCase();

/**
 * La mia azienda → Organigramma: the reporting lines (`User.managerId`, "Responsabile") as a tree, top down.
 * People without direct reports are stacked in a column under their manager, so wide teams stay readable.
 * Search a person (opens the path to them), filter by company, expand / collapse, zoom. Whoever may edit a
 * person drags their card onto another one to change their manager (or onto "Vertice" to remove it).
 */
export function OrgChart() {
  const { users, updateUser, notify } = useCore();
  const { companies } = useOrg();
  const { canEditUser } = useAccess();
  const [company, setCompany] = useState("");
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState<string | null>(null);
  const [zoom, setZoom] = useState(ZOOMS.length - 1);
  const [dragging, setDragging] = useState<User | null>(null);
  const [move, setMove] = useState<{ user: User; to: User | null } | null>(null);
  // nodes whose state differs from the default (open above OPEN_DEPTH, closed below)
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const [allOpen, setAllOpen] = useState(false);

  const active = useMemo(() => users.filter((u) => u.status === "attivo" && (!company || u.company === company)), [users, company]);
  const tree = useMemo(() => buildOrgTree(active), [active]);
  const nodes = useMemo(() => flatten(tree), [tree]);
  const span = spanOfControl(tree);
  const chart = tree.filter((n) => n.size > 0);
  const loose = tree.filter((n) => n.size === 0).map((n) => n.user);

  const isOpen = (n: OrgNode) => (allOpen || n.depth < OPEN_DEPTH) !== toggled.has(n.user.id);
  const toggle = (id: string) =>
    setToggled((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });

  const needle = q.trim().toLowerCase();
  const matches = needle ? nodes.filter((n) => `${fullName(n.user)} ${n.user.role} ${n.user.team}`.toLowerCase().includes(needle)).slice(0, 8) : [];

  const show = (id: string) => {
    // open every manager on the way to the person
    const path = pathTo(tree, id).slice(0, -1);
    setToggled((prev) => {
      const s = new Set(prev);
      for (const pid of path) {
        const n = nodes.find((x) => x.user.id === pid);
        if (n && !isOpen(n)) {
          if (s.has(pid)) s.delete(pid);
          else s.add(pid);
        }
      }
      return s;
    });
    setFocus(id);
    setQ("");
  };

  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => document.getElementById(`org-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" }), 60);
    const off = setTimeout(() => setFocus(null), 2400);
    return () => {
      clearTimeout(t);
      clearTimeout(off);
    };
  }, [focus]);

  const canDrop = (to: User | null) => !!dragging && (to ? to.id !== dragging.managerId && !createsLoop(users, dragging.id, to.id) : !!dragging.managerId);
  const card = {
    focus,
    dragging,
    canDrag: (u: User) => canEditUser(u),
    canDrop,
    onDragStart: setDragging,
    onDragEnd: () => setDragging(null),
    onDrop: (to: User) => dragging && canDrop(to) && setMove({ user: dragging, to }),
  };

  const confirmMove = () => {
    if (!move) return;
    updateUser(move.user.id, { managerId: move.to?.id });
    notify(move.to ? tr("{0} ora riporta a {1}", [fullName(move.user), fullName(move.to)]) : tr("{0} non ha più un responsabile", [fullName(move.user)]));
    setMove(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <h1 className="text-[14px] font-semibold">{tr("Organigramma")}</h1>
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[12px]">
          {[
            [tr("Persone"), active.length.toLocaleString(localeTag())],
            [tr("Livelli"), String(orgDepth(chart))],
            [tr("Responsabili"), String(span.managers)],
            [tr("Riporti diretti in media"), span.average.toLocaleString(localeTag(), { maximumFractionDigits: 1 })],
          ].map(([k, v]) => (
            <div key={k} className="flex items-baseline gap-1.5">
              <dt className="text-muted">{k}</dt>
              <dd className="font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && matches[0] && show(matches[0].user.id)}
            placeholder={tr("Cerca una persona…")}
            className="w-full rounded-lg border border-[#e3e7ee] bg-white py-1.5 pl-9 pr-3 text-[13px] outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-brand focus:ring-3 focus:ring-brand/15"
          />
          {matches.length > 0 && (
            <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-line bg-white shadow-lg">
              {matches.map((n) => (
                <button key={n.user.id} type="button" onClick={() => show(n.user.id)} className="block w-full px-3 py-1.5 text-left hover:bg-canvas">
                  <span className="block text-[12.5px] font-semibold">{fullName(n.user)}</span>
                  <span className="block truncate text-[11.5px] text-muted">{[n.user.role, n.user.team].filter(Boolean).join(" · ")}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {companies.length > 1 && (
          <select
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            aria-label={tr("Società")}
            className="h-[34px] rounded-lg border border-[#e3e7ee] bg-white px-2.5 text-[12.5px] outline-none focus:border-brand"
          >
            <option value="">{tr("Tutte le società")}</option>
            {companies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Tooltip label={tr("Espandi tutto")}>
            <button type="button" aria-label={tr("Espandi tutto")} onClick={() => (setAllOpen(true), setToggled(new Set()))} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
              <Expand className="h-4 w-4" />
            </button>
          </Tooltip>
          <Tooltip label={tr("Comprimi")}>
            <button type="button" aria-label={tr("Comprimi")} onClick={() => (setAllOpen(false), setToggled(new Set()))} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
              <Shrink className="h-4 w-4" />
            </button>
          </Tooltip>
          <span className="mx-1 h-5 w-px bg-line" />
          <Tooltip label={tr("Riduci")}>
            <button type="button" aria-label={tr("Riduci")} disabled={zoom === 0} onClick={() => setZoom((z) => z - 1)} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink disabled:opacity-40">
              <Minus className="h-4 w-4" />
            </button>
          </Tooltip>
          <span className="w-10 text-center text-[12px] font-semibold tabular-nums text-muted">{Math.round(ZOOMS[zoom] * 100)}%</span>
          <Tooltip label={tr("Ingrandisci")}>
            <button type="button" aria-label={tr("Ingrandisci")} disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom((z) => z + 1)} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink disabled:opacity-40">
              <Plus className="h-4 w-4" />
            </button>
          </Tooltip>
        </div>
      </div>

      {dragging && (
        <DropZone active={canDrop(null)} onDrop={() => canDrop(null) && setMove({ user: dragging, to: null })}>
          {tr("Trascina qui per togliere il responsabile")}
        </DropZone>
      )}

      {active.length === 0 ? (
        <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Nessun utente attivo.")}</div>
      ) : chart.length === 0 ? (
        <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Nessun responsabile impostato: indica il responsabile di ogni persona in Lista Utenti.")}</div>
      ) : (
        <div className="card thin-scroll overflow-auto p-6">
          <div className="mx-auto flex w-max items-start gap-10" style={{ zoom: ZOOMS[zoom] }}>
            {chart.map((n) => (
              <Subtree key={n.user.id} node={n} isOpen={isOpen} toggle={toggle} card={card} />
            ))}
          </div>
        </div>
      )}

      {loose.length > 0 && (
        <section className="card p-4">
          <h2 className="mb-2.5 text-[11px] font-bold uppercase tracking-wide text-muted">
            {tr("Senza responsabile e senza riporti")} · {loose.length}
          </h2>
          <div className="flex flex-wrap gap-2">
            {loose.map((u) => (
              <PersonCard key={u.id} user={u} compact card={card} />
            ))}
          </div>
        </section>
      )}

      {move && (
        <Modal
          title={tr("Cambiare responsabile?")}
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
            {move.to
              ? tr("{0} riporterà a {1}.", [fullName(move.user), fullName(move.to)])
              : tr("{0} non avrà più un responsabile.", [fullName(move.user)])}
          </p>
          <p className="mt-1.5 text-[12px] text-muted">{tr("Il responsabile decide anche cosa vedono i responsabili nei permessi «riporti».")}</p>
        </Modal>
      )}
    </div>
  );
}

type CardProps = {
  focus: string | null;
  dragging: User | null;
  canDrag: (u: User) => boolean;
  canDrop: (to: User) => boolean;
  onDragStart: (u: User) => void;
  onDragEnd: () => void;
  onDrop: (to: User) => void;
};

const LINE = "bg-[#cdd5e1]";

/** A person and, when open, their reports: managers side by side, the others stacked in one column. */
function Subtree({ node, isOpen, toggle, card }: { node: OrgNode; isOpen: (n: OrgNode) => boolean; toggle: (id: string) => void; card: CardProps }) {
  const open = isOpen(node) && node.children.length > 0;
  const managers = node.children.filter((c) => c.children.length);
  const others = node.children.filter((c) => !c.children.length).map((c) => c.user);
  const columns = [...managers.map((m) => ({ key: m.user.id, node: m })), ...(others.length ? [{ key: "_others", node: null }] : [])];

  return (
    <div className="flex flex-col items-center">
      <PersonCard user={node.user} card={card} reports={node.children.length} size={node.size} open={open} onToggle={node.children.length ? () => toggle(node.user.id) : undefined} />
      {open && (
        <>
          <span className={`h-5 w-px ${LINE}`} />
          <div className="flex items-start">
            {columns.map((c, i) => (
              <div key={c.key} className="relative flex flex-col items-center px-3 pt-5">
                {columns.length > 1 && <span className={`absolute top-0 h-px ${LINE}`} style={{ left: i === 0 ? "50%" : 0, right: i === columns.length - 1 ? "50%" : 0 }} />}
                <span className={`absolute left-1/2 top-0 h-5 w-px ${LINE}`} />
                {c.node ? (
                  <Subtree node={c.node} isOpen={isOpen} toggle={toggle} card={card} />
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {others.map((u) => (
                      <PersonCard key={u.id} user={u} compact card={card} />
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

function PersonCard({
  user: u,
  card,
  compact,
  reports = 0,
  size = 0,
  open,
  onToggle,
}: {
  user: User;
  card: CardProps;
  compact?: boolean;
  reports?: number;
  size?: number;
  open?: boolean;
  onToggle?: () => void;
}) {
  const { buForTeam } = useOrg();
  const [over, setOver] = useState(false);
  const draggable = card.canDrag(u);
  const droppable = !!card.dragging && card.dragging.id !== u.id && card.canDrop(u);
  const focused = card.focus === u.id;
  const bu = u.team ? buForTeam(u.team) : undefined;

  return (
    <div
      id={`org-${u.id}`}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", u.id);
        card.onDragStart(u);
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
        card.onDrop(u);
      }}
      className={`relative rounded-xl border bg-white text-left transition-[box-shadow,border-color,opacity] ${compact ? "w-[210px] px-2.5 py-1.5" : "w-[230px] px-3 py-2.5"} ${
        over ? "border-brand ring-3 ring-brand/20" : focused ? "border-brand ring-3 ring-brand/25" : "border-line"
      } ${card.dragging?.id === u.id ? "opacity-40" : ""} ${draggable ? "cursor-grab active:cursor-grabbing" : ""} shadow-[0_1px_2px_rgba(16,24,40,0.04)]`}
    >
      <div className="flex items-center gap-2.5">
        <span className={`grid shrink-0 place-items-center rounded-full bg-brand-soft font-bold text-brand ${compact ? "h-7 w-7 text-[10.5px]" : "h-9 w-9 text-[12px]"}`}>{initials(u)}</span>
        <span className="min-w-0 flex-1">
          <Link href={`/azienda/utenti/${u.id}`} draggable={false} className="block truncate text-[12.5px] font-semibold hover:text-brand hover:underline">
            {fullName(u)}
          </Link>
          <span className="block truncate text-[11.5px] text-muted">{u.role || "—"}</span>
          {!compact && (u.team || bu) && <span className="block truncate text-[11px] text-faint">{[u.team, bu].filter(Boolean).join(" · ")}</span>}
        </span>
      </div>
      {onToggle && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="absolute -bottom-2.5 left-1/2 inline-flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-line bg-white px-1.5 py-px text-[10.5px] font-bold tabular-nums text-muted hover:border-brand hover:text-brand"
        >
          <Tooltip label={open ? tr("Comprimi") : tr("{0} riporti diretti · {1} in totale", [reports, size])}>
            <span className="inline-flex items-center gap-0.5">
              {reports}
              {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </span>
          </Tooltip>
        </button>
      )}
    </div>
  );
}

function DropZone({ active, onDrop, children }: { active: boolean; onDrop: () => void; children: React.ReactNode }) {
  const [over, setOver] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={ref}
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
      <X className="h-3.5 w-3.5" /> {children}
    </div>
  );
}
