"use client";

import { useAccess, useOrg } from "@spark/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  CircleDot,
  Copy,
  Download,
  Eye,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  UserRound,
} from "lucide-react";
import { fullName, type User } from "@spark/core";
import {
  CYCLES,
  SCHEDA_STATUSES,
  YEARS,
  catalogById,
  cycleLabel,
  cycleYear,
  hasActuals,
  itemDef,
  payoutFor,
  schedaScore,
  statusLabel,
  thresholdMet,
  type ObjectiveDef,
  type Scheda,
  type SchedaItem,
  type SchedaStatus,
  formatValue,
  levelsText,
  typeLabel,
  typeOf,
} from "../lib/mbo";
import { useCatalogCustomObjectives, useMbo, useMboOptions } from "../store";
import { InviaWorkflowModal, WorkflowBadge } from "./InviaWorkflow";
import { downloadPayoutExcel } from "./payoutExcel";
import { Badge, Field, FilterMenu, GhostButton, Modal, MultiSelect, PrimaryButton, Switch, Tooltip, inputCls } from "@spark/core";
import { localeTag, tr } from "@spark/core";

const STATUS_STYLE: Record<SchedaStatus, string> = {
  bozza: "bg-[#eef1f5] text-[#5b6476]",
  in_approvazione: "bg-amber-50 text-amber-700",
  approvata: "bg-brand-soft text-brand",
  consuntivata: "bg-emerald-50 text-emerald-700",
  archiviata: "bg-[#f1f2f4] text-faint",
};

export function StatusPill({ status }: { status: SchedaStatus }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-[3px] text-[11px] font-bold ${STATUS_STYLE[status]}`}>{tr(statusLabel(status))}</span>
  );
}

type SortKey = "name" | "cycle" | "team" | "score" | "status" | "updatedAt";
const collator = new Intl.Collator("it", { sensitivity: "base" });

export function SchedeTable() {
  const { teamNames: TEAMS, companies: COMPANIES } = useOrg();
  const router = useRouter();
  const { schedaViewHref, bonusOf, bonusCurrencyOf } = useMboOptions();
  useCatalogCustomObjectives();
  const { schede, users, addScheda, addObjective, updateScheda, deleteSchede, notify, objectives, globalGate, canCreateScheda, canEditScheda } = useMbo();
  const canManageCatalog = useAccess().allowed("mbo.catalog.manage");
  const byId = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const [status, setStatus] = useState("");
  const [year, setYear] = useState("2026");
  const [team, setTeam] = useState("");
  const [company, setCompany] = useState("");
  const [showArchived, setShowArchived] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [viewing, setViewing] = useState<string | null>(null);
  const [archiving, setArchiving] = useState<Scheda | null>(null);
  const [deleting, setDeleting] = useState<Scheda[] | null>(null);
  const [duplicating, setDuplicating] = useState<Scheda[] | null>(null);
  const [sending, setSending] = useState<Scheda[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const first = (s: Scheda) => byId.get(s.assigneeIds[0]);
    const val = (s: Scheda, k: SortKey): string | number => {
      if (k === "name") {
        const u = first(s);
        return u ? `${u.lastName} ${u.firstName}` : s.name;
      }
      if (k === "team") return first(s)?.team ?? "";
      if (k === "score") return schedaScore(objectives, s, globalGate);
      if (k === "status") return SCHEDA_STATUSES.findIndex((x) => x.value === s.status);
      return s[k];
    };
    return schede
      .filter((s) => {
        const people = s.assigneeIds.map((id) => byId.get(id)).filter(Boolean) as User[];
        if (status ? s.status !== status : s.status === "archiviata" && !showArchived) return false;
        if (year && cycleYear(s.cycle) !== Number(year)) return false;
        if (team && !people.some((u) => u.team === team)) return false;
        if (company && !people.some((u) => u.company === company)) return false;
        if (needle && !`${people.map(fullName).join(" ")} ${s.name}`.toLowerCase().includes(needle)) return false;
        return true;
      })
      .sort((a, b) => {
        const x = val(a, sort.key);
        const y = val(b, sort.key);
        const c = typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
        return c * sort.dir;
      });
  }, [schede, byId, status, year, team, company, showArchived, q, sort, objectives, globalGate]);

  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  const anyFilter = status || year !== "2026" || team || company || showArchived || q;
  const viewed = viewing ? schede.find((s) => s.id === viewing) : undefined;

  const cols: { key: SortKey | "objectives"; label: string }[] = [
    { key: "name", label: "Scheda / Assegnatari" },
    { key: "cycle", label: "Ciclo" },
    { key: "team", label: "Team" },
    { key: "objectives", label: "Obiettivi" },
    { key: "score", label: "Payout" },
    { key: "status", label: "Stato" },
    { key: "updatedAt", label: "Aggiornata" },
  ];

  // multi-select: only rows the user may change, and only the ones currently listed
  const selectable = rows.filter((s) => canEditScheda(s));
  const picked = selectable.filter((s) => selected.has(s.id));
  const allOn = selectable.length > 0 && picked.length === selectable.length;

  /**
   * Copies schede as drafts: same objectives and weights, no results, not in any workflow. `cycle` empty =
   * the original's; `users` empty = the original's assignees, else one copy per user (`perUser`) or one
   * copy assigned to all of them.
   */
  const duplicate = (list: Scheda[], opt: DuplicateOptions) => {
    const stamp = Date.now().toString(36);
    let n = 0;
    for (const s of list) {
      const cycle = opt.cycle || s.cycle;
      const groups = !opt.users.length ? [s.assigneeIds] : opt.perUser ? opt.users.map((u) => [u]) : [opt.users];
      const origNames = s.assigneeIds.map((id) => byId.get(id)).filter((u): u is User => !!u).map(fullName);
      for (const assigneeIds of groups) {
        const same = cycle === s.cycle && assigneeIds.join() === s.assigneeIds.join();
        const names = assigneeIds.map((id) => byId.get(id)).filter((u): u is User => !!u).map(fullName);
        const items = s.items.map((it, i) => {
          const copy: SchedaItem = { ...it, id: `${it.id}-c${stamp}${n}${i}`, actual: undefined, done: undefined, values: undefined };
          if (opt.modes[itemKey(it)] !== "individuale") return copy;
          // individual objective: its own objective for this copy, named after its people
          const src = it.custom ?? catalogById(objectives, it.objectiveId);
          if (!src) return copy;
          const name = `${baseName(src.name, origNames)} · ${same ? "copia" : names.join(", ")}`;
          const def: ObjectiveDef = { ...src, name, cycle, lastYear: undefined, originId: undefined, archived: undefined };
          delete copy.base;
          if (canManageCatalog) {
            const obj = addObjective({ ...def, id: undefined } as Omit<ObjectiveDef, "id" | "updatedAt">);
            delete copy.custom;
            return { ...copy, objectiveId: obj.id };
          }
          delete copy.objectiveId;
          return { ...copy, custom: { ...def, id: `c${stamp}${n}${i}` } };
        });
        addScheda({
          name: same ? tr("{0} (copia)", [s.name]) : `${names.join(", ")} · ${tr(cycleLabel(cycle))}`,
          assigneeIds,
          cycle,
          status: "bozza",
          items,
          threshold: s.threshold ? { objectiveId: s.threshold.objectiveId } : undefined,
        });
        n++;
      }
    }
    notify(n === 1 ? tr("Scheda duplicata come bozza") : tr("{0} schede duplicate come bozza", [n]));
    setSelected(new Set());
    setDuplicating(null);
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-3 sm:gap-4">
        {canCreateScheda && (
          <Link
            href="/mbo/schede/nuova"
            className="btn-gradient flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-white sm:px-5"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={3} />{" "}{tr("Nuova scheda")}</Link>
        )}
        <button
          type="button"
          disabled={!rows.length}
          onClick={() =>
            void downloadPayoutExcel({ schede: rows, catalog: objectives, global: globalGate, byId, bonusOf, bonusCurrencyOf })
              .then(() => notify(tr("Esportate {0} schede", [rows.length])))
              .catch(() => notify(tr("Esportazione non riuscita")))
          }
          className="flex items-center gap-1.5 rounded-lg border border-[#dfe3ea] bg-white px-3.5 py-2.5 text-[12.5px] font-semibold text-ink hover:bg-canvas disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" /> {tr("Esporta payout (Excel)")}
        </button>
      </div>

      <div className="card overflow-hidden px-4 pb-3 pt-2.5">
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="text-[14px] font-semibold text-ink">{tr("Schede Obiettivo MBO")}</h1>
          <span className="text-[13px] font-semibold tabular-nums text-ink">{tr("{0} schede", [rows.length])}</span>
        </div>
        <div className="mt-2 flex h-1 overflow-hidden rounded-full bg-[#eef1f5]">
          {SCHEDA_STATUSES.filter((s) => s.value !== "archiviata").map((s) => {
            const n = rows.filter((r) => r.status === s.value).length;
            const color = { bozza: "#c3c8d1", in_approvazione: "#f59e0b", approvata: "#1673e6", consuntivata: "#10b981", archiviata: "" }[s.value];
            return <div key={s.value} title={`${tr(s.label)}: ${n}`} style={{ width: `${rows.length ? (n / rows.length) * 100 : 0}%`, background: color }} />;
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        <FilterMenu
          icon={<CalendarDays className="h-3.5 w-3.5 text-[#7d8698]" />}
          label={tr("Filtra per anno")}
          activeLabel={tr("Anno")}
          value={year}
          onChange={setYear}
          options={YEARS.map((y) => ({ value: String(y), label: String(y) }))}
        />
        <FilterMenu
          icon={<CircleDot className="h-3.5 w-3.5 text-[#7d8698]" />}
          label={tr("Stato scheda")}
          activeLabel={tr("Stato")}
          value={status}
          onChange={setStatus}
          options={SCHEDA_STATUSES}
        />
        <FilterMenu
          icon={<UserRound className="h-3.5 w-3.5 fill-[#7d8698] text-[#7d8698]" />}
          label={tr("Filtra per gruppo")}
          activeLabel={tr("Gruppo")}
          value={team}
          onChange={setTeam}
          options={TEAMS.map((t) => ({ value: t, label: t }))}
        />
        <FilterMenu
          icon={<Building2 className="h-3.5 w-3.5 text-[#7d8698]" />}
          label={tr("Filtra per società")}
          activeLabel={tr("Società")}
          value={company}
          onChange={setCompany}
          options={COMPANIES.map((c) => ({ value: c, label: c }))}
        />
        {!status && (
          <FilterMenu
            icon={<Archive className="h-3.5 w-3.5 text-[#7d8698]" />}
            label={tr("Archiviate")}
            value={showArchived}
            onChange={setShowArchived}
            options={[{ value: "si", label: "Mostra archiviate" }]}
          />
        )}
        {anyFilter && (
          <button
            type="button"
            onClick={() => {
              setStatus("");
              setYear("2026");
              setTeam("");
              setCompany("");
              setShowArchived("");
              setQ("");
            }}
            className="px-2 py-1.5 text-[12.5px] font-semibold text-brand hover:underline"
          >{tr("Azzera")}</button>
        )}
        <div className="relative ml-auto w-full sm:w-[240px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr("Cerca scheda o assegnatario...")}
            className="w-full rounded-lg border border-[#e3e7ee] bg-white py-1.5 pl-9 pr-3 text-[13px] outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-brand focus:ring-3 focus:ring-brand/15"
          />
        </div>
      </div>

      {picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-brand-soft px-3.5 py-2 text-[12.5px]">
          <span className="font-semibold text-brand">
            {picked.length} {picked.length === 1 ? tr("scheda selezionata") : tr("schede selezionate")}
          </span>
          <span className="ml-auto flex flex-wrap items-center gap-1.5">
            {canCreateScheda && (
              <BulkBtn onClick={() => setDuplicating(picked)}>
                <Copy className="h-3.5 w-3.5" />{" "}{tr("Duplica")}</BulkBtn>
            )}
            <BulkBtn onClick={() => setSending(picked.filter((s) => s.status !== "archiviata"))} disabled={picked.every((s) => s.status === "archiviata")}>
              <Send className="h-3.5 w-3.5" />{" "}{tr("Invia a workflow")}</BulkBtn>
            {picked.some((s) => s.status === "archiviata") && (
              <BulkBtn onClick={() => setDeleting(picked.filter((s) => s.status === "archiviata"))}>
                <Trash2 className="h-3.5 w-3.5" />{" "}{tr("Elimina archiviate")}</BulkBtn>
            )}
            <button type="button" onClick={() => setSelected(new Set())} className="px-2 py-1 font-semibold text-muted hover:text-ink">{tr("Deseleziona")}</button>
          </span>
        </div>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line">
              <th className="w-10 py-2.5 pl-4 pr-1">
                <SelectBox
                  label={tr("Seleziona tutte")}
                  checked={allOn}
                  indeterminate={!allOn && picked.length > 0}
                  disabled={!selectable.length}
                  onChange={() => setSelected(allOn ? new Set() : new Set(selectable.map((s) => s.id)))}
                />
              </th>
              {cols.map((c) => {
                const active = sort.key === c.key;
                return (
                  <th key={c.key} className="px-3 py-2.5">
                    {c.key === "objectives" ? (
                      <span className="text-[11px] font-bold uppercase text-[#9aa2b1]">{tr(c.label)}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleSort(c.key as SortKey)}
                        className={`flex items-center gap-1.5 whitespace-nowrap text-[11px] font-bold uppercase transition-colors ${
                          active ? "text-[#5c6577]" : "text-[#9aa2b1] hover:text-[#5c6577]"
                        }`}
                      >
                        {tr(c.label)}
                        {active ? (
                          sort.dir === 1 ? (
                            <ChevronUp className="h-3 w-3 fill-current" strokeWidth={3} />
                          ) : (
                            <ChevronDown className="h-3 w-3 fill-current" strokeWidth={3} />
                          )
                        ) : (
                          <ChevronsUpDown className="h-3 w-3" strokeWidth={2.5} />
                        )}
                      </button>
                    )}
                  </th>
                );
              })}
              <th className="sticky right-0 w-[170px] border-l border-line bg-white px-3 py-2.5 text-[11px] font-bold uppercase text-[#9aa2b1]">{tr("Azioni")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const people = s.assigneeIds.map((id) => byId.get(id)).filter(Boolean) as User[];
              const score = schedaScore(objectives, s, globalGate);
              const measured = hasActuals(s);
              return (
                <tr
                  key={s.id}
                  className={`group border-b border-line last:border-0 hover:bg-[#f8fafd] ${selected.has(s.id) ? "bg-brand-soft/40" : ""} ${s.status === "archiviata" ? "opacity-60" : ""}`}
                >
                  <td className="w-10 py-[9px] pl-4 pr-1">
                    {canEditScheda(s) && (
                      <SelectBox
                        label={tr("Seleziona {0}", [s.name])}
                        checked={selected.has(s.id)}
                        onChange={() =>
                          setSelected((prev) => {
                            const n = new Set(prev);
                            if (n.has(s.id)) n.delete(s.id);
                            else n.add(s.id);
                            return n;
                          })
                        }
                      />
                    )}
                  </td>
                  <td className="px-3 py-[9px]">
                    <button type="button" onClick={() => setViewing(s.id)} className="block text-left">
                      <span className="block max-w-[300px] truncate text-[13.5px] font-semibold text-brand hover:underline" title={s.name}>
                        {s.name}
                      </span>
                      <span className="block max-w-[300px] truncate text-[11.5px] text-muted">
                        {people.length ? fullName(people[0]) : tr("Nessun assegnatario")}
                        {people.length > 1 && <span className="font-semibold text-ink/70"> +{people.length - 1}</span>}
                      </span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-3 text-[12.5px] text-[#5b6476]">{tr(cycleLabel(s.cycle))}</td>
                  <td className="px-3">{people[0]?.team ? <Badge>{people[0].team}</Badge> : <Badge tone="grey">{tr("Nessun team")}</Badge>}</td>
                  <td className="px-3 text-[13px] tabular-nums text-[#5b6476]">
                    <span className="inline-flex items-center gap-1.5">{s.items.length}</span>
                  </td>
                  <td className="px-3">
                    {measured ? (
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#eef1f5]">
                          <div
                            className={`h-full rounded-full ${score >= 100 ? "bg-emerald-500" : score >= 50 ? "bg-brand" : "bg-amber-500"}`}
                            style={{ width: `${Math.min(score, 100)}%` }}
                          />
                        </div>
                        <span className="w-10 text-[12px] font-semibold tabular-nums text-[#5b6476]">{score}%</span>
                      </div>
                    ) : (
                      <span className="text-[12px] text-faint">{tr("Da consuntivare")}</span>
                    )}
                  </td>
                  <td className="px-3">
                    <StatusPill status={s.status} />
                    {s.workflow && (
                      <span className="mt-1 block max-w-[200px]">
                        <WorkflowBadge scheda={s} />
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 text-[12px] tabular-nums text-muted">
                    {new Date(s.updatedAt).toLocaleDateString(localeTag(), { day: "2-digit", month: "short", year: "numeric" })}
                  </td>
                  <td className="sticky right-0 border-l border-line bg-white px-3 py-1 group-hover:bg-[#f8fafd]">
                    <div className="flex items-center gap-0.5">
                      <IconBtn label={tr("Visualizza")} onClick={() => (schedaViewHref ? router.push(schedaViewHref(s.id)) : setViewing(s.id))}>
                        <Eye className="h-4 w-4" strokeWidth={2.2} />
                      </IconBtn>
                      {canEditScheda(s) && (
                        <IconBtn label={tr("Modifica")} onClick={() => router.push(`/mbo/schede/${s.id}`)} disabled={s.status === "archiviata"}>
                          <Pencil className="h-4 w-4" strokeWidth={2.2} />
                        </IconBtn>
                      )}
                      {canCreateScheda && canEditScheda(s) && (
                        <IconBtn label={tr("Duplica")} onClick={() => setDuplicating([s])}>
                          <Copy className="h-4 w-4" strokeWidth={2.2} />
                        </IconBtn>
                      )}
                      {canEditScheda(s) && (
                        <IconBtn label={tr("Invia a workflow")} onClick={() => setSending([s])} disabled={s.status === "archiviata"}>
                          <Send className="h-4 w-4" strokeWidth={2.2} />
                        </IconBtn>
                      )}
                      {!canEditScheda(s) ? null : s.status === "archiviata" ? (
                        <IconBtn
                          label={tr("Ripristina")}
                          onClick={() => {
                            updateScheda(s.id, { status: "consuntivata" });
                            notify(tr("Scheda ripristinata"));
                          }}
                        >
                          <ArchiveRestore className="h-4 w-4" strokeWidth={2.2} />
                        </IconBtn>
                      ) : null}
                      {!canEditScheda(s) ? null : s.status === "archiviata" ? (
                        <IconBtn label={tr("Elimina")} onClick={() => setDeleting([s])} danger>
                          <Trash2 className="h-4 w-4" strokeWidth={2.2} />
                        </IconBtn>
                      ) : (
                        <IconBtn label={tr("Archivia")} onClick={() => setArchiving(s)} danger>
                          <Archive className="h-4 w-4" strokeWidth={2.2} />
                        </IconBtn>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={cols.length + 2} className="px-4 py-12 text-center">
                  <p className="text-[14px] font-semibold">{tr("Nessuna scheda trovata")}</p>
                  <p className="mt-1 text-[12.5px] text-muted">{tr("Prova a modificare i filtri o la ricerca.")}</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {sending && (
        <InviaWorkflowModal
          schede={sending}
          onClose={(sent) => {
            setSending(null);
            if (sent && sending.length > 1) setSelected(new Set());
          }}
        />
      )}
      {viewed && (
        <SchedaView
          scheda={viewed}
          people={viewed.assigneeIds.map((id) => byId.get(id)).filter(Boolean) as User[]}
          onClose={() => setViewing(null)}
          onEdit={() => router.push(`/mbo/schede/${viewed.id}`)}
        />
      )}
      {duplicating && (
        <DuplicateModal
          schede={duplicating}
          users={users.filter((u) => u.status === "attivo")}
          objectives={objectives}
          onClose={() => setDuplicating(null)}
          onConfirm={(opt) => duplicate(duplicating, opt)}
        />
      )}
      {deleting && (
        <Modal
          title={deleting.length === 1 ? tr("Eliminare la scheda?") : tr("Eliminare {0} schede?", [deleting.length])}
          onClose={() => setDeleting(null)}
          width="max-w-md"
          footer={
            <>
              <GhostButton onClick={() => setDeleting(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                className="!bg-none !bg-red-600 !shadow-none"
                onClick={() => {
                  const ids = deleting.map((s) => s.id);
                  deleteSchede(ids);
                  setSelected((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
                  notify(ids.length === 1 ? tr("Scheda eliminata") : tr("{0} schede eliminate", [ids.length]));
                  setDeleting(null);
                }}
              >{tr("Elimina")}</PrimaryButton>
            </>
          }
        >
          <p className="text-[13px] leading-relaxed text-muted">
            {deleting.length === 1
              ? tr("La scheda {0} verrà eliminata definitivamente, con obiettivi e risultati.", [deleting[0].name])
              : tr("{0} schede archiviate verranno eliminate definitivamente, con obiettivi e risultati.", [deleting.length])}
          </p>
        </Modal>
      )}
      {archiving && (
        <Modal
          title={tr("Archiviare la scheda?")}
          onClose={() => setArchiving(null)}
          width="max-w-md"
          footer={
            <>
              <GhostButton onClick={() => setArchiving(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  updateScheda(archiving.id, { status: "archiviata" });
                  notify(tr("Scheda archiviata"));
                  setArchiving(null);
                }}
              >{tr("Archivia")}</PrimaryButton>
            </>
          }
        >
          <p className="text-[13px] leading-relaxed text-muted">{tr("La scheda")}{" "}<span className="font-semibold text-ink">{archiving.name}</span>{" "}{tr("non sarà più modificabile. Potrai ripristinarla dal filtro")}{" "}<em>{tr("Archiviate")}</em>.
          </p>
        </Modal>
      )}
    </div>
  );
}

type ObjectiveMode = "individuale" | "collettivo";
interface DuplicateOptions {
  cycle: string;
  users: string[];
  perUser: boolean;
  /** Per objective (`itemKey`): its own objective in every copy (individuale) or the same objective shared (collettivo). */
  modes: Record<string, ObjectiveMode>;
}

/** Identity of a scheda objective across schede: the catalog objective, else the one-off definition. */
const itemKey = (it: SchedaItem) => it.objectiveId ?? it.custom?.id ?? it.id;

/** The objective's name without the " · <person>" suffix an individual copy got from the original's people. */
function baseName(name: string, people: string[]) {
  const suffix = ` · ${people.join(", ")}`;
  return people.length && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name.replace(/ · copia$/, "");
}

/** Duplicate popup: the users to copy the scheda for, the cycle of the copies and, per objective, individual or collective. */
function DuplicateModal({
  schede,
  users,
  objectives,
  onClose,
  onConfirm,
}: {
  schede: Scheda[];
  users: User[];
  objectives: ObjectiveDef[];
  onClose: () => void;
  onConfirm: (opt: DuplicateOptions) => void;
}) {
  const one = schede.length === 1 ? schede[0] : undefined;
  // one scheda: its own cycle and assignees preselected; several: "as the original" (empty)
  const [cycle, setCycle] = useState(one?.cycle ?? "");
  const [picked, setPicked] = useState<string[]>(one?.assigneeIds ?? []);
  const [perUser, setPerUser] = useState(true);
  const sameUsers = !!one && picked.join() === one.assigneeIds.join();
  const per = sameUsers ? false : perUser;
  const copies = schede.length * (!picked.length || sameUsers || !per ? 1 : picked.length);
  const cycles = !one || CYCLES.some((c) => c.value === one.cycle) ? CYCLES : [{ value: one.cycle, label: cycleLabel(one.cycle) }, ...CYCLES];

  // the objectives of the schede, once each; default: level "Utente" (or none) = individual, higher levels = collective
  const list = useMemo(() => {
    const seen = new Map<string, { key: string; name: string; category?: string }>();
    for (const s of schede)
      for (const it of s.items) {
        const def = it.custom ?? catalogById(objectives, it.objectiveId);
        const key = itemKey(it);
        if (def && !seen.has(key)) seen.set(key, { key, name: def.name, category: def.category ?? catalogById(objectives, def.originId)?.category });
      }
    return [...seen.values()];
  }, [schede, objectives]);
  const [modes, setModes] = useState<Record<string, ObjectiveMode>>(() =>
    Object.fromEntries(list.map((o) => [o.key, !o.category || o.category === "Utente" ? "individuale" : "collettivo"])),
  );
  const setAll = (m: ObjectiveMode) => setModes(Object.fromEntries(list.map((o) => [o.key, m])));

  return (
    <Modal
      title={one ? tr("Duplica scheda") : tr("Duplica {0} schede", [schede.length])}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton disabled={!!one && !picked.length} onClick={() => onConfirm({ cycle, users: sameUsers ? [] : picked, perUser: per, modes })}>
            {copies === 1 ? tr("Crea 1 copia") : tr("Crea {0} copie", [copies])}
          </PrimaryButton>
        </>
      }
    >
      <div className="min-h-[380px] space-y-4">
        <Field label={tr("Ciclo")}>
          <select value={cycle} onChange={(e) => setCycle(e.target.value)} className={inputCls}>
            {!one && <option value="">{tr("Come l'originale")}</option>}
            {cycles.map((c) => (
              <option key={c.value} value={c.value}>
                {tr(c.label)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("Utenti")}>
          <MultiSelect
            options={users.map((u) => ({ value: u.id, label: fullName(u), hint: [u.role, u.team].filter(Boolean).join(" · ") }))}
            value={picked}
            onChange={setPicked}
            placeholder={one ? tr("Seleziona gli utenti") : tr("Stessi assegnatari dell'originale")}
          />
        </Field>
        {picked.length > 1 && !sameUsers && (
          <label className="flex items-center gap-2 text-[12.5px]">
            <Switch checked={perUser} onChange={setPerUser} label="Una scheda per ogni utente" />
            {tr("Una scheda per ogni utente")}
          </label>
        )}
        {list.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#9aa2b1]">{tr("Obiettivi")}</span>
              <span className="ml-auto flex gap-1 text-[11.5px]">
                <button type="button" className="font-semibold text-brand hover:underline" onClick={() => setAll("individuale")}>
                  {tr("Tutti individuali")}
                </button>
                <span className="text-faint">·</span>
                <button type="button" className="font-semibold text-brand hover:underline" onClick={() => setAll("collettivo")}>
                  {tr("Tutti collettivi")}
                </button>
              </span>
            </div>
            <div className="divide-y divide-line rounded-lg border border-line">
              {list.map((o) => (
                <div key={o.key} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{o.name}</span>
                    {o.category && <span className="block text-[11.5px] text-muted">{tr(o.category)}</span>}
                  </span>
                  <span className="flex shrink-0 rounded-lg bg-[#eef1f5] p-0.5 text-[12px]">
                    {(
                      [
                        ["individuale", "Individuale", "Un obiettivo per ogni scheda"],
                        ["collettivo", "Collettivo", "Unico obiettivo per tutte le schede"],
                      ] as const
                    ).map(([m, label, hint]) => (
                      <Tooltip key={m} label={hint}>
                        <button
                          type="button"
                          onClick={() => setModes((prev) => ({ ...prev, [o.key]: m }))}
                          className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                            modes[o.key] === m ? "bg-white text-brand shadow-sm" : "text-muted hover:text-ink"
                          }`}
                        >
                          {tr(label)}
                        </button>
                      </Tooltip>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function SchedaView({ scheda: s, people, onClose, onEdit }: { scheda: Scheda; people: User[]; onClose: () => void; onEdit: () => void }) {
  const { objectives, globalGate } = useMbo();
  const score = schedaScore(objectives, s, globalGate);
  const gate = s.threshold ? catalogById(objectives, s.threshold.objectiveId) : undefined;
  const measured = hasActuals(s);
  return (
    <Modal
      title={s.name}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Chiudi")}</GhostButton>
          {s.status !== "archiviata" && <PrimaryButton onClick={onEdit}>{tr("Modifica")}</PrimaryButton>}
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px]">
        <span className="text-muted">{tr(cycleLabel(s.cycle))}</span>
        <StatusPill status={s.status} />
        <span className="ml-auto font-bold tabular-nums">{measured ? tr("Payout {0}%", [score]) : tr("Da consuntivare")}</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {people.map((u) => (
          <Link
            key={u.id}
            href={`/azienda/utenti/${u.id}`}
            className="rounded-md bg-brand-soft px-2 py-0.5 text-[12px] font-semibold text-brand hover:underline"
          >
            {fullName(u)}
          </Link>
        ))}
      </div>

      {gate && (
        <div
          className={`mt-4 rounded-lg px-3 py-2 text-[12px] ${thresholdMet(objectives, s) ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}
        >
          <span className="font-bold">{tr("Obiettivo soglia:")}</span>{" "}{tr("{0} · almeno {1}", [gate.name, formatValue(gate, gate.levels[0].target)])}{s.threshold?.actual != null && (
            <>{" "}{tr("· consuntivo {0} — {1}", [formatValue(gate, s.threshold.actual), thresholdMet(objectives, s) ? tr("raggiunta") : tr("non raggiunta, payout azzerato")])}</>
          )}
        </div>
      )}

      <table className="mt-4 w-full text-left">
        <thead>
          <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
            <th className="py-2">{tr("Obiettivo")}</th>
            <th className="w-14 py-2 text-right">{tr("Peso")}</th>
            <th className="w-28 py-2 text-right">{tr("Consuntivo")}</th>
            <th className="w-20 py-2 text-right">{tr("Payout")}</th>
          </tr>
        </thead>
        <tbody>
          {s.items.map((it) => {
            const def = itemDef(objectives, it);
            if (!def) return null;
            return (
              <tr key={it.id} className="border-b border-line last:border-0">
                <td className="py-2.5">
                  <span className="block text-[13px] font-semibold">{def.name}</span>
                  <span className="block text-[11.5px] text-muted">
                    {tr(typeLabel(def))}
                    {typeOf(def) !== "onoff" && ` · ${def.calc === "lineare" ? tr("Lineare") : tr("A scaglioni")}`} · {levelsText(def)}
                  </span>
                </td>
                <td className="py-2.5 text-right text-[13px] tabular-nums text-muted">{it.weight}%</td>
                <td className="py-2.5 text-right text-[13px] tabular-nums">{it.actual != null ? formatValue(def, it.actual) : "—"}</td>
                <td className="py-2.5 text-right text-[13px] font-semibold tabular-nums">{it.actual != null ? `${payoutFor(def, it.actual)}%` : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Modal>
  );
}

function IconBtn({
  label,
  children,
  onClick,
  danger,
  disabled,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className={`grid h-7 w-7 place-items-center rounded-md text-[#6c7486] transition-colors disabled:pointer-events-none disabled:opacity-30 ${
          danger ? "hover:bg-red-50 hover:text-red-600" : "hover:bg-brand-soft hover:text-brand"
        }`}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** Checkbox of the multi-select (supports the "some selected" state for "seleziona tutte"). */
function SelectBox({
  label,
  checked,
  indeterminate,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      title={label}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      className="h-4 w-4 cursor-pointer accent-brand align-middle disabled:cursor-default disabled:opacity-30"
    />
  );
}

function BulkBtn({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-brand/25 bg-white px-2.5 font-semibold text-brand transition-colors hover:border-brand disabled:opacity-40"
    >
      {children}
    </button>
  );
}
