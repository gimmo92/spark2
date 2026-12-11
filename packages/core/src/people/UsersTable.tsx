"use client";

import { useOrg } from "../shell/SparkProvider";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Diamond,
  Eye,
  RotateCcw,
  Search,
  Settings,
  Trash2,
  UserCheck,
  UserPen,
  UserRound,
  UserX,
  Users,
} from "lucide-react";
import { useAccess } from "../access/useAccess";
import { fullName, type User } from "./data"
import { useCore } from "../shell/SparkProvider";
import { Badge, FilterMenu, GhostButton, Modal, Popover, PrimaryButton, Tooltip } from "../ui/ui";
import { DeleteUserModal } from "./DeleteUserModal";
import { UserFormModal } from "./UserForm";
import { InviteIconButton } from "./InviteAction";
import { tr } from "../i18n/i18n";

type SortKey = "name" | "level" | "email" | "team" | "role";
type ColKey = SortKey | "company" | "status";

const COLS: { key: ColKey; label: string; sortable: boolean }[] = [
  { key: "name", label: "Nome", sortable: true },
  { key: "level", label: "Livello", sortable: true },
  { key: "email", label: "Email", sortable: true },
  { key: "team", label: "Team", sortable: true },
  { key: "role", label: "Ruolo", sortable: true },
  { key: "company", label: "Società", sortable: false },
];

const PAGE = 25;
const collator = new Intl.Collator("it", { sensitivity: "base" });

const sortValue = (u: User, k: SortKey, levelOrder: string[]) =>
  k === "name" ? `${u.lastName} ${u.firstName}` : k === "level" ? String(levelOrder.indexOf(u.level)).padStart(3, "0") : u[k];

function downloadCsv(rows: User[], levelName: (id: string) => string) {
  const header = ["Nome", "Cognome", "Email", "Livello di accesso", "Team", "Società", "Ruolo", "Stato", "Data creazione"].map((h) => tr(h));
  const esc = (v: string) => (/[";\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = rows.map((u) =>
    [u.firstName, u.lastName, u.email, levelName(u.level), u.team, u.company, u.role, u.status, u.createdAt].map(esc).join(";"),
  );
  const blob = new Blob(["﻿" + [header.join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `utenti-spark-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function UsersTable() {
  const { teamNames: TEAMS, companies: COMPANIES } = useOrg();
  const { users, updateUser, notify, resetData, invites, invitesStatus, hydrated } = useCore();
  const { levels, levelName, allowed, canEditUser, canDeleteUser } = useAccess();
  const canCreate = allowed("people.create");
  const levelOrder = useMemo(() => levels.map((l) => l.id), [levels]);

  // users saved with an empty company by the old user form: with a single company there is no doubt which one
  useEffect(() => {
    if (!hydrated || COMPANIES.length !== 1) return;
    for (const u of users) if (!u.company && canEditUser(u)) updateUser(u.id, { company: COMPANIES[0] });
  }, [hydrated, COMPANIES, users, canEditUser, updateUser]);

  const [quick, setQuick] = useState("");
  const [status, setStatus] = useState("attivo");
  const [level, setLevel] = useState("");
  const [team, setTeam] = useState("");
  const [company, setCompany] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [visible, setVisible] = useState(PAGE);
  const [hidden, setHidden] = useState<Set<ColKey>>(new Set(["company", "status"]));
  const [editing, setEditing] = useState<User | "new" | null>(null);
  const [confirm, setConfirm] = useState<User | null>(null);
  const [deleting, setDeleting] = useState<User | null>(null);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const cutoff = new Date(Date.UTC(2026, 10, 20) - 90 * 864e5).toISOString().slice(0, 10);
    const out = users.filter(
      (u) =>
        (!status || u.status === status) &&
        (!level || u.level === level) &&
        (!team || u.team === team) &&
        (!company || u.company === company) &&
        (quick !== "noteam" || !u.team) &&
        (quick !== "recent" || u.createdAt >= cutoff) &&
        (!needle ||
          u.email.toLowerCase().includes(needle) ||
          fullName(u).toLowerCase().includes(needle) ||
          `${u.lastName} ${u.firstName}`.toLowerCase().includes(needle)),
    );
    return out.sort((a, b) => collator.compare(sortValue(a, sort.key, levelOrder), sortValue(b, sort.key, levelOrder)) * sort.dir);
  }, [users, status, level, team, company, quick, q, sort, levelOrder]);

  // reset paging whenever the result set definition changes
  const filterKey = `${status}|${level}|${team}|${company}|${quick}|${q}|${sort.key}|${sort.dir}`;
  const [lastKey, setLastKey] = useState(filterKey);
  if (lastKey !== filterKey) {
    setLastKey(filterKey);
    setVisible(PAGE);
  }

  const rows = filtered.slice(0, visible);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => entries[0].isIntersecting && setVisible((v) => Math.min(v + PAGE, filtered.length)),
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [filtered.length]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));

  const cols = COLS.filter((c) => !hidden.has(c.key));
  const showStatus = !hidden.has("status");
  // registered = completed the registration (password set) from an invite
  const registered = filtered.filter((u) => invites[u.email.toLowerCase()]?.registered_at).length;
  const anyFilter = quick || status !== "attivo" || level || team || company || q;

  return (
    <div className="space-y-3.5">
      {/* actions */}
      <div className="flex items-center gap-3 sm:gap-4">
        {canCreate && (
          <button type="button" onClick={() => setEditing("new")} className="btn-gradient rounded-lg px-4 py-2.5 text-[11.5px] sm:px-5 font-extrabold uppercase tracking-[-0.02em] text-white">{tr("Nuovo utente")}</button>
        )}
        <button
          type="button"
          onClick={() => {
            downloadCsv(filtered, levelName);
            notify(tr("Esportati {0} utenti", [filtered.length]));
          }}
          className="btn-gradient rounded-lg px-4 py-2.5 text-[11.5px] sm:px-5 font-extrabold uppercase tracking-[-0.02em] text-white"
        >{tr("Esporta utenti")}</button>
        <div className="ml-auto flex items-center gap-2">
          <Tooltip label={tr("Utenti che hanno completato la registrazione impostando la password, sul totale in elenco")}>
            <h1 className="card flex h-9 items-center gap-1.5 !rounded-xl px-3 text-[12px] font-semibold text-muted">
              {tr("Utenti registrati")}
              <span className="tabular-nums text-ink">{invitesStatus === "ready" ? `${registered}/${filtered.length}` : `–/${filtered.length}`}</span>
            </h1>
          </Tooltip>
          <Popover
            trigger={(toggle, open) => (
              <button
                type="button"
                onClick={toggle}
                aria-label={tr("Impostazioni tabella")}
                aria-expanded={open}
                className="card grid h-9 w-9 place-items-center !rounded-xl text-brand transition-transform active:scale-95"
              >
                <Settings className="h-4 w-4 fill-brand/15" strokeWidth={2.4} />
              </button>
            )}
          >
            <p className="px-2 pb-1.5 pt-1 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Colonne visibili")}</p>
            {[...COLS.slice(1), { key: "status" as ColKey, label: "Stato" }].map((c) => (
              <label key={c.key} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[12.5px] hover:bg-canvas">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand"
                  checked={!hidden.has(c.key)}
                  onChange={() =>
                    setHidden((h) => {
                      const n = new Set(h);
                      if (n.has(c.key)) n.delete(c.key);
                      else n.add(c.key);
                      return n;
                    })
                  }
                />
                {tr(c.label)}
              </label>
            ))}
            <div className="my-1.5 border-t border-line" />
            <button
              type="button"
              onClick={() => {
                resetData();
                notify(tr("Dati demo ripristinati"));
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[12.5px] text-muted hover:bg-canvas hover:text-ink"
            >
              <RotateCcw className="h-4 w-4" />{" "}{tr("Ripristina dati demo")}</button>
          </Popover>
        </div>
      </div>

      {/* filters */}
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        <FilterMenu
          icon={<Users className="h-4 w-4 text-[#7d8698]" />}
          label={tr("Filtra utenti")}
          activeLabel={tr("Utenti")}
          value={quick}
          onChange={setQuick}
          options={[
            { value: "noteam", label: "Senza team" },
            { value: "recent", label: "Aggiunti negli ultimi 90 giorni" },
          ]}
        />
        <FilterMenu
          icon={<span className="h-1.5 w-1.5 rounded-full bg-faint" />}
          label={tr("Stato account")}
          value={status}
          onChange={setStatus}
          options={[
            { value: "attivo", label: "Attivo" },
            { value: "disattivato", label: "Disattivato" },
          ]}
        />
        <FilterMenu
          icon={<Diamond className="h-3 w-3 text-[#7d8698]" />}
          label={tr("Filtra per livello di accesso")}
          activeLabel={tr("Livello")}
          value={level}
          onChange={setLevel}
          options={levels.map((l) => ({ value: l.id, label: l.name }))}
        />
        <FilterMenu
          icon={<UserRound className="h-4 w-4 fill-[#7d8698] text-[#7d8698]" />}
          label={tr("Filtra per team")}
          activeLabel={tr("Team")}
          value={team}
          onChange={setTeam}
          options={TEAMS.map((t) => ({ value: t, label: t }))}
        />
        <FilterMenu
          icon={<Building2 className="h-4 w-4 text-[#7d8698]" />}
          label={tr("Filtra per società")}
          activeLabel={tr("Società")}
          value={company}
          onChange={setCompany}
          options={COMPANIES.map((c) => ({ value: c, label: c }))}
        />
        {anyFilter && (
          <button
            type="button"
            onClick={() => {
              setQuick("");
              setStatus("attivo");
              setLevel("");
              setTeam("");
              setCompany("");
              setQ("");
            }}
            className="px-2 py-2 text-[12.5px] font-semibold text-brand hover:underline"
          >{tr("Azzera")}</button>
        )}
        <div className="relative ml-auto w-full sm:w-[240px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tr("Cerca per email, nome o cognome...")}
            className="w-full rounded-lg border border-[#e3e7ee] bg-white py-1.5 pl-9 pr-3 text-[13px] outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-brand focus:ring-3 focus:ring-brand/15"
          />
        </div>
      </div>

      {/* table */}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line">
              {cols.map((c) => {
                const active = sort.key === c.key;
                return (
                  <th key={c.key} className="px-3 py-2.5 first:pl-4">
                    {c.sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(c.key as SortKey)}
                        className={`flex items-center gap-1.5 whitespace-nowrap text-[11px] font-bold uppercase tracking-[0.01em] transition-colors ${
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
                    ) : (
                      <span className="text-[11px] font-bold uppercase text-[#9aa2b1]">{tr(c.label)}</span>
                    )}
                  </th>
                );
              })}
              <th className="sticky right-0 w-[168px] border-l border-line bg-white px-3 py-2.5 text-[11px] font-bold uppercase text-[#9aa2b1]">{tr("Azioni")}</th>
              {showStatus && <th className="px-3 py-2.5 text-[11px] font-bold uppercase text-[#c3c8d1]">{tr("Stato")}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className="group border-b border-line last:border-0 hover:bg-[#f8fafd]">
                {cols.map((c) => (
                  <td key={c.key} className="px-3 py-[9px] first:pl-4">
                    {c.key === "name" && (
                      <Link
                        href={`/azienda/utenti/${u.id}`}
                        className="whitespace-nowrap text-[13.5px] font-semibold text-brand hover:text-brand-dark hover:underline"
                      >
                        {fullName(u)}
                      </Link>
                    )}
                    {c.key === "level" && <Badge tone={u.level === "ADMIN" ? "navy" : "blue"}>{levelName(u.level)}</Badge>}
                    {c.key === "email" && <span className="text-[13px] text-[#5b6476]">{u.email}</span>}
                    {c.key === "team" && (u.team ? <Badge>{u.team}</Badge> : <Badge tone="grey">{tr("Nessun team")}</Badge>)}
                    {c.key === "role" && <span title={u.role} className="block min-w-[170px] max-w-[280px] truncate text-[13px] text-[#5b6476]">{u.role}</span>}
                    {c.key === "company" && <span className="whitespace-nowrap text-[13px] text-[#5b6476]">{u.company}</span>}
                  </td>
                ))}
                <td className="sticky right-0 border-l border-line bg-white px-3 py-1 group-hover:bg-[#f8fafd]">
                  <div className="flex items-center gap-0.5">
                    <IconBtn label={tr("Visualizza")} href={`/azienda/utenti/${u.id}`}>
                      <Eye className="h-4 w-4 fill-current stroke-white" strokeWidth={2} />
                    </IconBtn>
                    {canEditUser(u) && (
                      <IconBtn label={tr("Modifica")} onClick={() => setEditing(u)}>
                        <UserPen className="h-4 w-4" strokeWidth={2.2} />
                      </IconBtn>
                    )}
                    {canCreate && <InviteIconButton user={u} />}
                    {!canEditUser(u) ? null : u.status === "attivo" ? (
                      <IconBtn label={tr("Disattiva account")} onClick={() => setConfirm(u)} danger>
                        <UserX className="h-4 w-4" strokeWidth={2.2} />
                      </IconBtn>
                    ) : (
                      <IconBtn
                        label={tr("Riattiva account")}
                        onClick={() => {
                          updateUser(u.id, { status: "attivo" });
                          notify(tr("{0} riattivato", [fullName(u)]));
                        }}
                      >
                        <UserCheck className="h-4 w-4" strokeWidth={2.2} />
                      </IconBtn>
                    )}
                    {canDeleteUser(u) && (
                      <IconBtn label={tr("Elimina utente")} onClick={() => setDeleting(u)} danger>
                        <Trash2 className="h-4 w-4" strokeWidth={2.2} />
                      </IconBtn>
                    )}
                  </div>
                </td>
                {showStatus && (
                  <td className="px-3">
                    <span
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-semibold ${
                        u.status === "attivo" ? "text-emerald-600" : "text-faint"
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${u.status === "attivo" ? "bg-emerald-500" : "bg-faint"}`} />
                      {u.status === "attivo" ? tr("Attivo") : tr("Disattivato")}
                    </span>
                  </td>
                )}
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={cols.length + 2} className="px-4 py-12 text-center">
                  <p className="text-[13px] font-semibold">{tr("Nessun utente trovato")}</p>
                  <p className="mt-1 text-[12.5px] text-muted">{tr("Prova a modificare i filtri o la ricerca.")}</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {rows.length < filtered.length && (
          <div ref={sentinel} className="py-5 text-center text-[12px] text-muted">{tr("Caricamento…")}</div>
        )}
      </div>

      {editing && <UserFormModal user={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}

      {deleting && <DeleteUserModal user={deleting} onClose={() => setDeleting(null)} />}

      {confirm && (
        <Modal
          title={tr("Disattivare l'account?")}
          onClose={() => setConfirm(null)}
          width="max-w-md"
          footer={
            <>
              <GhostButton onClick={() => setConfirm(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                className="!bg-none !bg-red-600 !shadow-none"
                onClick={() => {
                  updateUser(confirm.id, { status: "disattivato" });
                  notify(tr("{0} disattivato", [fullName(confirm)]));
                  setConfirm(null);
                }}
              >{tr("Disattiva")}</PrimaryButton>
            </>
          }
        >
          <p className="text-[13px] leading-relaxed text-muted">
            <span className="font-semibold text-ink">{fullName(confirm)}</span>{" "}{tr("non potrà più accedere alla piattaforma. Potrai riattivare l'account in qualsiasi momento dal filtro")}{" "}<em>{tr("Stato account: Disattivato")}</em>.
          </p>
        </Modal>
      )}
    </div>
  );
}

function IconBtn({
  label,
  children,
  onClick,
  href,
  danger,
}: {
  label: string;
  children: React.ReactNode;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
}) {
  const cls = `grid h-7 w-7 place-items-center rounded-md text-[#6c7486] transition-colors ${
    danger ? "hover:bg-red-50 hover:text-red-600" : "hover:bg-brand-soft hover:text-brand"
  }`;
  if (href)
    return (
      <Tooltip label={label}>
        {href.startsWith("/") ? (
      <Link href={href} aria-label={label} className={cls}>
        {children}
      </Link>
    ) : (
      <a href={href} aria-label={label} className={cls}>
        {children}
      </a>
        )}
      </Tooltip>
    );
  return (
    <Tooltip label={label}>
      <button type="button" onClick={onClick} aria-label={label} className={cls}>
        {children}
      </button>
    </Tooltip>
  );
}
