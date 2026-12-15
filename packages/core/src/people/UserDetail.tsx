"use client";

import Link from "next/link";
import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Briefcase, Building2, Calendar, Layers, Mail, Shield, Tag, UserRound, Users, VenetianMask } from "lucide-react";
import { useAccess } from "../access/useAccess";
import { fullName } from "./data";
import { useCore, useOrg, useSparkConfig } from "../shell/SparkProvider";
import { Badge, PrimaryButton } from "../ui/ui";
import { DeleteUserModal } from "./DeleteUserModal";
import { UserFormModal } from "./UserForm";
import { RegistrationCard } from "./InviteAction";
import { UserHistory } from "./UserHistory";
import { PersonSections } from "./PersonSections";
import { localeTag, tr } from "../i18n/i18n";
import { impersonate } from "../spark/impersonate";

export function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const { users, updateUser, notify, viewer } = useCore();
  const { levelName, allowed, canEditUser, canDeleteUser } = useAccess();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();
  const { teams } = useOrg();
  const userFields = useSparkConfig().userFields ?? [];
  const u = users.find((x) => x.id === id);

  if (!u)
    return (
      <div className="card p-10 text-center">
        <p className="text-[14px] font-semibold">{tr("Utente non trovato")}</p>
        <Link href="/azienda/utenti" className="mt-3 inline-block font-semibold text-brand hover:underline">{tr("Torna alla lista utenti")}</Link>
      </div>
    );

  const teammates = users.filter((x) => x.team && x.team === u.team && x.id !== u.id && x.status === "attivo").slice(0, 8);
  const manager = u.managerId ? users.find((x) => x.id === u.managerId) : undefined;
  const reports = users.filter((x) => x.managerId === u.id && x.status === "attivo");
  const initials = (u.firstName[0] + (u.lastName[0] ?? "")).toUpperCase();
  const bu = teams.find((t) => t.name === u.team)?.bu;

  return (
    <div className="space-y-4">
      <Link href="/azienda/utenti" className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" />{" "}{tr("Lista Utenti")}</Link>

      <div className="card flex flex-wrap items-center gap-4 p-5">
        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[#22c3f5] to-[#2a7ef5] text-[17px] font-extrabold text-white">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-[19px] font-bold leading-tight">{fullName(u)}</h1>
          <p className="mt-0.5 text-[13px] text-muted">{u.role}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge tone={u.level === "ADMIN" ? "navy" : "blue"}>{levelName(u.level)}</Badge>
            {u.team ? <Badge>{u.team}</Badge> : <Badge tone="grey">{tr("Nessun team")}</Badge>}
          </div>
        </div>
        {(viewer?.staff || allowed("people.impersonate")) && !viewer?.impersonating && u.email && u.status === "attivo" && u.id !== viewer?.userId && (viewer?.isAdmin || u.level !== "ADMIN") && (
          <button
            type="button"
            onClick={() => void impersonate(u.id).then((ok) => ok || notify(tr("Impossibile impersonare questo utente")))}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold text-brand transition-colors hover:bg-brand-soft"
          >
            <VenetianMask className="h-4 w-4" /> {tr("Impersona")}
          </button>
        )}
        {canEditUser(u) && (
        <div className="flex gap-2">
          {canDeleteUser(u) && (
            <button type="button" onClick={() => setDeleting(true)} className="rounded-lg px-4 py-2 text-[12.5px] font-semibold text-red-600 transition-colors hover:bg-red-50">
              {tr("Elimina")}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const next = u.status === "attivo" ? "disattivato" : "attivo";
              updateUser(u.id, { status: next });
              notify(tr(next === "attivo" ? "Account riattivato" : "Account disattivato"));
            }}
            className="rounded-lg px-4 py-2 text-[12.5px] font-semibold text-muted transition-colors hover:bg-canvas hover:text-ink"
          >
            {u.status === "attivo" ? tr("Disattiva") : tr("Riattiva")}
          </button>
          <PrimaryButton onClick={() => setEditing(true)}>{tr("Modifica")}</PrimaryButton>
        </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h2 className="mb-4 text-[12px] font-bold uppercase tracking-wide text-muted">{tr("Anagrafica")}</h2>
          <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            <Info icon={<Briefcase className="h-4 w-4" />} label={tr("Ruolo")}>
              {u.role || "—"}
            </Info>
            <Info icon={<Mail className="h-4 w-4" />} label={tr("Email")}>
              <a href={`mailto:${u.email}`} className="text-brand hover:underline">
                {u.email}
              </a>
            </Info>
            <Info icon={<Shield className="h-4 w-4" />} label={tr("Livello di accesso")}>
              {levelName(u.level)}
            </Info>
            <Info icon={<Building2 className="h-4 w-4" />} label={tr("Società")}>
              {u.company}
            </Info>
            <Info icon={<Users className="h-4 w-4" />} label={tr("Team")}>
              {u.team || "—"}
            </Info>
            {bu && (
              <Info icon={<Layers className="h-4 w-4" />} label={tr("Business Unit")}>
                {bu}
              </Info>
            )}
            <Info icon={<UserRound className="h-4 w-4" />} label={tr("Responsabile")}>
              {manager ? (
                <Link href={`/azienda/utenti/${manager.id}`} className="text-brand hover:underline">
                  {fullName(manager)}
                </Link>
              ) : (
                "—"
              )}
            </Info>
            <Info icon={<Users className="h-4 w-4" />} label={tr("Riporti diretti")}>
              {reports.length ? (
                <>
                  {reports.length} {reports.length === 1 ? tr("persona") : tr("persone")}
                  <span className="mt-0.5 block text-[12px] font-normal text-muted">
                    {reports.slice(0, 6).map((r, i) => (
                      <span key={r.id}>
                        {i > 0 && ", "}
                        <Link href={`/azienda/utenti/${r.id}`} className="hover:text-brand">
                          {fullName(r)}
                        </Link>
                      </span>
                    ))}
                    {reports.length > 6 && ` +${reports.length - 6}`}
                  </span>
                </>
              ) : (
                "—"
              )}
            </Info>
            <Info icon={<Calendar className="h-4 w-4" />} label={tr("Registrato il")}>
              {new Date(u.createdAt).toLocaleDateString(localeTag(), { day: "numeric", month: "long", year: "numeric" })}
            </Info>
            <Info icon={<span className={`h-2 w-2 rounded-full ${u.status === "attivo" ? "bg-emerald-500" : "bg-faint"}`} />} label={tr("Stato")}>
              {u.status === "attivo" ? tr("Attivo") : tr("Disattivato")}
            </Info>
            {userFields.map((f) => {
              const v = u.extra?.[f.key];
              if (v === undefined || v === null || v === "") return null;
              return (
                <Info key={f.key} icon={<Tag className="h-4 w-4" />} label={tr(f.label)}>
                  {typeof v === "number" ? v.toLocaleString(localeTag()) : String(v)}
                  {f.suffix ? ` ${f.suffix}` : ""}
                </Info>
              );
            })}
          </dl>
        </div>

        <div className="space-y-4">
          {allowed("people.create") && <RegistrationCard user={u} />}
          <div className="card p-5">
            <h2 className="mb-4 text-[12px] font-bold uppercase tracking-wide text-muted">{tr("Colleghi nel team")}</h2>
            {teammates.length === 0 && <p className="text-[12.5px] text-muted">{tr("Nessun collega nel team.")}</p>}
            <ul className="space-y-1">
              {teammates.map((t) => (
                <li key={t.id}>
                  <Link href={`/azienda/utenti/${t.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-canvas">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-[11px] font-bold text-brand">
                      {(t.firstName[0] + (t.lastName[0] ?? "")).toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] font-semibold">{fullName(t)}</span>
                      <span className="block truncate text-[11px] text-muted">{t.role}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <PersonSections user={u} />

      {allowed("people.profile.history", u) && <UserHistory user={u} />}

      {deleting && <DeleteUserModal user={u} onClose={() => setDeleting(false)} onDeleted={() => router.push("/azienda/utenti")} />}
      {editing && <UserFormModal user={u} onClose={() => setEditing(false)} />}
    </div>
  );
}

function Info({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="flex items-center gap-2 text-[11px] font-semibold text-faint">
        <span className="grid w-4 place-items-center">{icon}</span>
        {label}
      </dt>
      <dd className="mt-1 pl-6 text-[13px] font-semibold">{children}</dd>
    </div>
  );
}
