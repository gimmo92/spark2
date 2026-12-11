"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, Building2, Check, ListChecks, Loader2, LogIn, Plus, Send, Users, VenetianMask } from "lucide-react";
import { SECTORS } from "./companyProfileData";
import { Badge, Field, GhostButton, Modal, PrimaryButton, Tooltip, inputCls } from "../ui/ui";
import { FeatureToggles, type Feature } from "../spark/FeatureToggles";
import { localeTag, tr } from "../i18n/i18n";
import { TENANT_ERRORS, type TenantDTO, type TenantUserDTO } from "./tenants";
import { impersonate } from "../spark/impersonate";

/** Work on another tenant (or go back to the list with ""): the whole app reloads on its data, on `next` (default home). */
export async function switchTenant(id: string, next = "/") {
  const r = await fetch("/api/tenants", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
  // full reload on purpose: data store and invites are loaded once per page load, for the new tenant
  if (r.ok) window.location.assign(next);
  return r.ok;
}

/**
 * Multi-tenant apps, staff who haven't picked a company and open a company page (e.g. Trasparenza):
 * pick the company, then stay on that page.
 */
export function TenantPicker({ path }: { path: string }) {
  const [tenants, setTenants] = useState<TenantDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/tenants", { cache: "no-store" })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as { tenants?: TenantDTO[]; error?: string };
        if (!alive) return;
        if (r.ok && body.tenants) setTenants(body.tenants);
        else setError(TENANT_ERRORS[body.error ?? "config"] ?? TENANT_ERRORS.config);
      })
      .catch(() => alive && setError(TENANT_ERRORS.config));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="card mx-auto mt-6 max-w-md p-6">
      <Building2 className="mx-auto h-6 w-6 text-brand" />
      <p className="mt-3 text-center text-[14px] font-semibold">{tr("Scegli l'azienda")}</p>
      <p className="mt-1 text-center text-[12.5px] text-muted">{tr("Questa pagina mostra i dati di un'azienda: entra in quella su cui vuoi lavorare.")}</p>
      {error && <p className="mt-3 text-center text-[12.5px] font-semibold text-amber-900">{tr(error)}</p>}
      {!tenants && !error && <p className="mt-3 text-center text-[12.5px] text-muted">{tr("Caricamento…")}</p>}
      {tenants && tenants.length === 0 && <p className="mt-3 text-center text-[12.5px] text-muted">{tr("Nessuna azienda: creane una dal Pannello Spark.")}</p>}
      {tenants && tenants.length > 0 && (
        <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
          {tenants.map((t) => (
            <li key={t.id} className="flex items-center gap-2 px-3 py-1.5">
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{t.name}</span>
              <button
                type="button"
                onClick={() => void switchTenant(t.id, path)}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] font-semibold text-brand transition-colors hover:bg-brand-soft"
              >
                <LogIn className="h-3.5 w-3.5" /> {tr("Entra")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-center">
        <Link href="/spark" className="text-[12.5px] font-semibold text-brand hover:underline">{tr("Vai al Pannello Spark")}</Link>
      </p>
    </div>
  );
}

/**
 * Multi-tenant apps, Spark staff only (inside the Spark panel): the companies using the app. Staff
 * create a company (with its first admin; the invite is sent by hand from the user list), choose its
 * modules and enter it to give support.
 */
export function TenantsPage({
  modules,
  modulesOf,
  onModules,
  features,
  hiddenOf,
  onHidden,
}: {
  /** Modules on in the installation, offered per company. */
  modules: { id: string; label: string }[];
  modulesOf: (tenant: string) => string[];
  onModules: (tenant: string, modules: string[]) => void;
  /** Menu entries of the installation's modules, switchable per company. */
  features: Feature[];
  hiddenOf: (tenant: string) => string[];
  onHidden: (tenant: string, hidden: string[]) => void;
}) {
  const [entries, setEntries] = useState<TenantDTO | null>(null);
  const [people, setPeople] = useState<TenantDTO | null>(null);
  const [tenants, setTenants] = useState<TenantDTO[] | null>(null);
  const [current, setCurrent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/tenants", { cache: "no-store" }).catch(() => null);
    const body = (await r?.json().catch(() => ({}))) as { tenants?: TenantDTO[]; current?: string; error?: string };
    if (r?.ok && body.tenants) {
      setTenants(body.tenants);
      setCurrent(body.current ?? "");
      setError(null);
    } else setError(TENANT_ERRORS[body?.error ?? "config"] ?? TENANT_ERRORS.config);
  }, []);
  const setPlan = async (t: TenantDTO, plan: string) => {
    setTenants((list) => list?.map((x) => (x.id === t.id ? { ...x, plan } : x)) ?? list);
    const r = await fetch("/api/tenants", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: t.id, plan }) }).catch(() => null);
    if (!r?.ok) {
      setTenants((list) => list?.map((x) => (x.id === t.id ? { ...x, plan: t.plan } : x)) ?? list);
      setError(TENANT_ERRORS.config);
    }
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load from the server
    void load();
  }, [load]);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-[14px] font-semibold">{tr("Aziende")}</h1>
          <p className="mt-0.5 text-[12.5px] text-muted">
            {tenants ? tr("{0} aziende · scegli quella su cui lavorare", [tenants.length]) : tr("Caricamento…")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="btn-gradient ml-auto flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-[11.5px] font-extrabold uppercase tracking-[-0.02em] text-white"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={3} /> {tr("Nuova azienda")}
        </button>
      </div>

      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12.5px] font-semibold text-emerald-900">{notice}</div>}
      {error && <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] font-semibold text-amber-900">{tr(error)}</div>}

      {tenants && tenants.length === 0 && (
        <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Nessuna azienda: creane una per attivare il primo account.")}</div>
      )}
      {tenants && tenants.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
                <th className="px-3 py-2.5 pl-4">{tr("Azienda")}</th>
                <th className="px-3 py-2.5">{tr("Piano")}</th>
                <th className="px-3 py-2.5">{tr("Moduli")}</th>
                <th className="px-3 py-2.5">{tr("Creata il")}</th>
                <th className="px-3 py-2.5 text-right">{tr("Utenti")}</th>
                <th className="w-[110px] px-3 py-2.5 pr-4" />
              </tr>
            </thead>
            <tbody>
              {tenants.map((t) => (
                <tr key={t.id} className="border-b border-line last:border-0 hover:bg-[#f8fafd]">
                  <td className="px-3 py-[9px] pl-4">
                    <span className="text-[13.5px] font-semibold">{t.name}</span>
                    {t.id === current && <span className="ml-2 text-[11.5px] text-brand">{tr("in uso")}</span>}
                    {t.interest?.map((i) => (
                      <Tooltip
                        key={i.id}
                        label={tr("Clic su \"{0}\" (smoke test): {1}", [
                          tr(i.label),
                          Object.entries(i.roles ?? {})
                            .sort((a, b) => b[1] - a[1])
                            .slice(0, 5)
                            .map(([role, n]) => `${role} (${n})`)
                            .join(", ") || "–",
                        ])}
                      >
                        <span className="ml-2 inline-flex items-center rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand tabular-nums">
                          {tr(i.label)} · {i.count}
                        </span>
                      </Tooltip>
                    ))}
                  </td>
                  <td className="px-3 py-[9px]">
                    <Tooltip label={t.plan === "test" ? tr("Azienda di test: esclusa dai dati aggregati. Clic per renderla reale") : tr("Segna come azienda di test")}>
                      <button
                        type="button"
                        aria-pressed={t.plan === "test"}
                        onClick={() => void setPlan(t, t.plan === "test" ? "free" : "test")}
                        className="rounded-full"
                      >
                        <Badge tone={t.plan === "test" ? "amber" : t.plan === "free" ? "grey" : "blue"}>{t.plan === "test" ? tr("Test") : t.plan === "free" ? "Free" : t.plan}</Badge>
                      </button>
                    </Tooltip>
                  </td>
                  <td className="px-3 py-[7px]">
                    <div className="flex flex-wrap gap-1">
                      {modules.map((m) => {
                        const own = modulesOf(t.id);
                        const on = own.includes(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            aria-pressed={on}
                            onClick={() => onModules(t.id, on ? own.filter((x) => x !== m.id) : [...own, m.id])}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] font-semibold transition-colors ${
                              on ? "border-brand bg-brand-soft text-brand" : "border-[#dfe3ea] text-faint hover:border-[#c6ccd6] hover:text-muted"
                            }`}
                          >
                            {on && <Check className="h-3 w-3" strokeWidth={3} />}
                            {tr(m.label)}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                  <td className="px-3 py-[9px] text-[12.5px] text-muted">{new Date(t.created_at).toLocaleDateString(localeTag())}</td>
                  <td className="px-3 py-[5px] text-right">
                    <Tooltip label={tr("Utenti di {0}", [t.name])}>
                      <button
                        type="button"
                        onClick={() => setPeople(t)}
                        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] font-semibold tabular-nums text-brand hover:bg-brand-soft"
                      >
                        <Users className="h-3.5 w-3.5" /> {t.users}
                      </button>
                    </Tooltip>
                  </td>
                  <td className="px-3 py-[5px] pr-4 text-right">
                    <Tooltip label={tr("Voci di menu")}>
                      <button
                        type="button"
                        aria-label={tr("Voci di menu di {0}", [t.name])}
                        onClick={() => setEntries(t)}
                        className="mr-1 inline-grid h-7 w-7 place-items-center rounded-md align-middle text-[#6c7486] hover:bg-brand-soft hover:text-brand"
                      >
                        <ListChecks className="h-4 w-4" />
                      </button>
                    </Tooltip>
                    <button
                      type="button"
                      onClick={() => void switchTenant(t.id)}
                      className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] font-semibold text-brand transition-colors hover:bg-brand-soft"
                    >
                      <LogIn className="h-3.5 w-3.5" /> {tr("Entra")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {entries && (
        <Modal title={tr("Voci di menu di {0}", [entries.name])} onClose={() => setEntries(null)} width="max-w-lg">
          <div className="space-y-3">
            {modules
              .filter((m) => modulesOf(entries.id).includes(m.id))
              .map((m) => {
                const own = features.filter((f) => f.module === m.id);
                return own.length ? (
                  <div key={m.id}>
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr(m.label)}</p>
                    <FeatureToggles features={own} hidden={hiddenOf(entries.id)} onChange={(hidden) => onHidden(entries.id, hidden)} />
                  </div>
                ) : null;
              })}
            {!modules.some((m) => modulesOf(entries.id).includes(m.id)) && <p className="text-[12.5px] text-muted">{tr("Nessun modulo attivo per questa azienda.")}</p>}
          </div>
        </Modal>
      )}
      {people && <TenantUsersModal tenant={people} onClose={() => setPeople(null)} />}
      {creating && (
        <NewTenantModal
          onClose={() => setCreating(false)}
          onCreated={(t, warning) => {
            setCreating(false);
            setNotice(warning ? tr(TENANT_ERRORS[warning] ?? TENANT_ERRORS.send) : tr("{0} creata. L'invito si invia a mano dall'elenco utenti dell'azienda.", [t.name]));
            void load();
          }}
        />
      )}
    </div>
  );
}

const ACCOUNT_TONE = { registrato: "green", invitato: "amber", "senza invito": "grey" } as const;

/** Users of one company (Spark panel): level, invite / registration state, terms accepted. */
function TenantUsersModal({ tenant, onClose }: { tenant: TenantDTO; onClose: () => void }) {
  const [users, setUsers] = useState<TenantUserDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/tenants?users=${encodeURIComponent(tenant.id)}`, { cache: "no-store" })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as { users?: TenantUserDTO[]; error?: string };
        if (!alive) return;
        if (r.ok && body.users) setUsers(body.users);
        else setError(TENANT_ERRORS[body.error ?? "config"] ?? TENANT_ERRORS.config);
      })
      .catch(() => alive && setError(TENANT_ERRORS.config));
    return () => {
      alive = false;
    };
  }, [tenant.id]);
  const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(localeTag()) : "");
  const [sending, setSending] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  /** Enter the company, then view the app as this user. */
  const viewAs = async (u: TenantUserDTO) => {
    setSending(u.email);
    const r = await fetch("/api/tenants", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: tenant.id }) });
    if (!r.ok || !(await impersonate(u.id))) {
      setSending(null);
      setError("Impossibile impersonare questo utente");
    }
  };

  const invite = async (u: TenantUserDTO) => {
    setSending(u.email);
    setSent(null);
    setError(null);
    const r = await fetch("/api/tenants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invite: { tenant: tenant.id, email: u.email } }),
    }).catch(() => null);
    const body = (await r?.json().catch(() => ({}))) as { sentAt?: string; error?: string };
    setSending(null);
    if (r?.ok && body.sentAt) {
      setUsers((list) => list?.map((x) => (x.email === u.email ? { ...x, account: "invitato", invitedAt: body.sentAt } : x)) ?? list);
      setSent(u.email);
    } else setError(TENANT_ERRORS[body?.error ?? "config"] ?? TENANT_ERRORS.config);
  };

  return (
    <Modal title={tr("Utenti di {0}", [tenant.name])} onClose={onClose} width="max-w-3xl">
      {error && <p className="text-[12.5px] font-semibold text-amber-900">{tr(error)}</p>}
      {!users && !error && <p className="text-[12.5px] text-muted">{tr("Caricamento…")}</p>}
      {users && users.length === 0 && <p className="text-[12.5px] text-muted">{tr("Nessun utente.")}</p>}
      {users && users.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line text-[11px] font-bold uppercase text-[#9aa2b1]">
                <th className="py-2 pr-3">{tr("Nome")}</th>
                <th className="px-3 py-2">{tr("Livello")}</th>
                <th className="px-3 py-2">{tr("Account")}</th>
                <th className="px-3 py-2">{tr("Termini")}</th>
                <th className="py-2 pl-3" />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.email} className="border-b border-line last:border-0">
                  <td className="py-2 pr-3">
                    <div className={`text-[13px] font-semibold ${u.active ? "" : "text-faint line-through"}`}>{u.name}</div>
                    <div className="text-[12px] text-muted">{u.email}</div>
                  </td>
                  <td className="px-3 py-2 text-[12.5px]">{tr(u.level)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={ACCOUNT_TONE[u.account]}>{tr(u.account === "registrato" ? "Registrato" : u.account === "invitato" ? "Invitato" : "Senza invito")}</Badge>
                    {(u.registeredAt || u.invitedAt) && (
                      <span className="ml-2 text-[12px] text-muted">{date(u.registeredAt ?? u.invitedAt)}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-[12.5px] text-muted">{u.terms ? tr("Accettati ({0})", [u.terms]) : "—"}</td>
                  <td className="whitespace-nowrap py-2 pl-3 text-right">
                    {u.active && (
                      <Tooltip label={tr("Vedi l'app come {0}", [u.name])}>
                        <button
                          type="button"
                          aria-label={tr("Impersona")}
                          disabled={sending !== null}
                          onClick={() => void viewAs(u)}
                          className="mr-1 inline-grid h-7 w-7 place-items-center rounded-md align-middle text-[#6c7486] hover:bg-brand-soft hover:text-brand disabled:opacity-50"
                        >
                          <VenetianMask className="h-4 w-4" />
                        </button>
                      </Tooltip>
                    )}
                    {u.account !== "registrato" && u.active && (
                      sent === u.email ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 text-[12px] font-semibold text-emerald-700">
                          <Check className="h-3.5 w-3.5" /> {tr("Inviato")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={sending !== null}
                          onClick={() => void invite(u)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-[12px] font-semibold text-brand hover:bg-brand-soft disabled:opacity-50"
                        >
                          {sending === u.email ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                          {tr(u.account === "invitato" ? "Reinvia invito" : "Invia invito")}
                        </button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

function NewTenantModal({ onClose, onCreated }: { onClose: () => void; onCreated: (t: TenantDTO, warning?: string) => void }) {
  const [form, setForm] = useState({ name: "", sector: "", firstName: "", lastName: "", email: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await fetch("/api/tenants", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) }).catch(() => null);
    const body = (await r?.json().catch(() => ({}))) as { tenant?: TenantDTO; warning?: string; error?: string };
    setBusy(false);
    if (r?.ok && body.tenant) onCreated(body.tenant, body.warning);
    else setError(TENANT_ERRORS[body?.error ?? "config"] ?? TENANT_ERRORS.config);
  };

  return (
    <Modal
      title="Nuova azienda"
      onClose={onClose}
      width="max-w-md"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton disabled={busy} onClick={() => void submit()}>
            {tr("Crea azienda")}
          </PrimaryButton>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-3"
      >
        <Field label="Nome azienda">
          <input autoFocus className={inputCls} value={form.name} onChange={set("name")} placeholder={tr("es. Rossi S.p.A.")} />
        </Field>
        <Field label="Settore">
          <select className={`${inputCls} bg-white`} value={form.sector} onChange={set("sector")}>
            <option value="">{tr("Lo indica l'azienda al primo accesso")}</option>
            {SECTORS.map((s) => (
              <option key={s} value={s}>
                {tr(s)}
              </option>
            ))}
          </select>
        </Field>
        <p className="flex items-center gap-1.5 pt-1 text-[11px] font-bold uppercase tracking-wide text-muted">
          <Building2 className="h-3.5 w-3.5" /> {tr("Primo amministratore")}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Nome">
            <input className={inputCls} value={form.firstName} onChange={set("firstName")} />
          </Field>
          <Field label="Cognome">
            <input className={inputCls} value={form.lastName} onChange={set("lastName")} />
          </Field>
        </div>
        <Field label="Email">
          <input type="email" className={inputCls} value={form.email} onChange={set("email")} />
        </Field>
        <p className="text-[12px] text-muted">{tr("Nessuna email parte ora: l'invito si invia dall'elenco utenti dell'azienda.")}</p>
        {error && <p className="text-[12px] font-semibold text-red-600">{tr(error)}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Shown to staff above every page of a multi-tenant app: which company they are working on. */
export function TenantBar({ name }: { name?: string }) {
  return (
    <div className="mb-3 flex items-center gap-2 rounded-xl border border-[#d8e6fb] bg-brand-soft/60 px-3 py-1.5 text-[12.5px] print:hidden">
      <Building2 className="h-4 w-4 shrink-0 text-brand" />
      <span className="min-w-0 flex-1 truncate">
        {tr("Stai lavorando su")} <span className="font-semibold">{name}</span>
      </span>
      <button
        type="button"
        onClick={() => void switchTenant("")}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-brand hover:bg-white"
      >
        <ArrowRightLeft className="h-3.5 w-3.5" /> {tr("Cambia azienda")}
      </button>
    </div>
  );
}
