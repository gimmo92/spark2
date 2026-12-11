"use client";

import { useEffect, useState } from "react";
import { Check, Globe, Loader2, Plus } from "lucide-react";
import { useAccess } from "../access/useAccess";
import { useCore, useOrg } from "../shell/SparkProvider";
import { Field, GhostButton, Modal, PrimaryButton, inputCls } from "../ui/ui";
import { tr } from "../i18n/i18n";
import { COMMON_CCNL, COMPANY_SIZES, REGIONS, SECTORS, sizeOf, type CompanyProfileData } from "./companyProfileData";

const selectCls = `${inputCls} bg-white`;

type Draft = { sector: string } & CompanyProfileData;

/** Sector and what the company does. */
function ActivityFields({ d, set, disabled }: { d: Draft; set: (p: Partial<Draft>) => void; disabled?: boolean }) {
  const other = !!d.sector && !SECTORS.includes(d.sector);
  const [custom, setCustom] = useState(other);
  return (
    <div className="space-y-3">
      <Field label="Settore">
        <select
          disabled={disabled}
          className={selectCls}
          value={custom ? "__altro" : d.sector}
          onChange={(e) => {
            const v = e.target.value;
            setCustom(v === "__altro");
            set({ sector: v === "__altro" ? (other ? d.sector : "") : v });
          }}
        >
          <option value="">{tr("Scegli il settore")}</option>
          {SECTORS.map((s) => (
            <option key={s} value={s}>
              {tr(s)}
            </option>
          ))}
          <option value="__altro">{tr("Altro…")}</option>
        </select>
      </Field>
      {custom && (
        <Field label="Il tuo settore">
          <input disabled={disabled} className={inputCls} value={d.sector} onChange={(e) => set({ sector: e.target.value })} placeholder={tr("es. Manifatturiero")} />
        </Field>
      )}
      <Field label="Di cosa si occupa l'azienda">
        <textarea
          disabled={disabled}
          rows={3}
          maxLength={400}
          className={`${inputCls} resize-none`}
          value={d.activity ?? ""}
          onChange={(e) => set({ activity: e.target.value })}
          placeholder={tr("es. Progettiamo e produciamo componenti per macchine industriali, con stabilimenti in Italia e clienti in Europa")}
        />
      </Field>
    </div>
  );
}

/** Size and headquarters. */
function SizeFields({ d, set, disabled }: { d: Draft; set: (p: Partial<Draft>) => void; disabled?: boolean }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Numero di dipendenti">
          <input
            disabled={disabled}
            inputMode="numeric"
            className={inputCls}
            value={d.employees ?? ""}
            onChange={(e) => {
              const n = Number(e.target.value.replace(/\D/g, ""));
              set({ employees: n || undefined, ...(n ? { size: sizeOf(n) } : {}) });
            }}
            placeholder={tr("es. 120")}
          />
        </Field>
        <Field label="Dimensione">
          <select disabled={disabled} className={selectCls} value={d.size ?? ""} onChange={(e) => set({ size: e.target.value as Draft["size"] })}>
            <option value="">{tr("Scegli")}</option>
            {COMPANY_SIZES.map((s) => (
              <option key={s.id} value={s.id}>
                {tr(s.label)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Regione della sede">
          <select disabled={disabled} className={selectCls} value={d.region ?? ""} onChange={(e) => set({ region: e.target.value || undefined })}>
            <option value="">{tr("Scegli")}</option>
            {REGIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Città">
          <input disabled={disabled} className={inputCls} value={d.city ?? ""} onChange={(e) => set({ city: e.target.value })} placeholder={tr("es. Milano")} />
        </Field>
      </div>
    </div>
  );
}

/** Collective agreements applied: common ones as chips, plus any typed. */
function CcnlFields({ d, set, disabled }: { d: Draft; set: (p: Partial<Draft>) => void; disabled?: boolean }) {
  const list = d.ccnl ?? [];
  const [typed, setTyped] = useState("");
  const toggle = (c: string) => set({ ccnl: list.includes(c) ? list.filter((x) => x !== c) : [...list, c] });
  const add = () => {
    const t = typed.trim().slice(0, 80);
    if (t && !list.some((x) => x.toLowerCase() === t.toLowerCase())) set({ ccnl: [...list, t] });
    setTyped("");
  };
  const chip = (on: boolean) =>
    `inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-semibold transition-colors ${
      on ? "border-brand bg-brand-soft text-brand" : "border-[#dfe3ea] bg-white text-muted hover:border-[#c6ccd6] hover:text-ink"
    }`;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {[...COMMON_CCNL, ...list.filter((c) => !COMMON_CCNL.includes(c))].map((c) => {
        const on = list.includes(c);
        return (
          <button key={c} type="button" disabled={disabled} aria-pressed={on} onClick={() => toggle(c)} className={chip(on)}>
            {on && <Check className="h-3 w-3" strokeWidth={3} />}
            {tr(c)}
          </button>
        );
      })}
      {!disabled && (
        <span className="inline-flex items-center gap-1">
          <input
            aria-label={tr("Aggiungi un contratto")}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            onBlur={add}
            placeholder={tr("+ Altro contratto")}
            className="w-40 rounded-full border border-dashed border-[#c6ccd6] bg-white px-2.5 py-1 text-[12px] outline-none placeholder:text-muted focus:border-brand"
          />
          {typed.trim() && (
            <button type="button" onClick={add} aria-label={tr("Aggiungi un contratto")} className="grid h-6 w-6 place-items-center rounded-full text-brand hover:bg-brand-soft">
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}
        </span>
      )}
    </div>
  );
}

const clean = (d: Draft): { sector: string; profile: CompanyProfileData } => {
  const { sector, ...p } = d;
  return {
    sector: sector.trim(),
    profile: {
      ...(p.activity?.trim() && { activity: p.activity.trim() }),
      ...(p.description?.trim() && { description: p.description.trim() }),
      ...(p.size && { size: p.size }),
      ...(p.employees && { employees: p.employees }),
      ...(p.region && { region: p.region }),
      ...(p.city?.trim() && { city: p.city.trim() }),
      ...(p.ccnl?.length && { ccnl: p.ccnl }),
      ...(p.completedAt && { completedAt: p.completedAt }),
    },
  };
};

/**
 * La mia azienda → Modifica azienda: the sector, plus the full company profile (activity, size,
 * headquarters, contracts) in apps with `SparkConfig.onboarding`.
 */
export function CompanyProfile() {
  const { sector, profile, setProfile } = useOrg();
  const { notify, config } = useCore();
  const full = !!config.onboarding;
  const { allowed } = useAccess();
  const canManage = allowed("companies.manage");
  const saved: Draft = { sector, ...profile };
  const [draft, setDraft] = useState<Draft | null>(null);
  const d = draft ?? saved;
  const set = (p: Partial<Draft>) => setDraft({ ...d, ...p });
  const changed = draft != null && JSON.stringify(clean(draft)) !== JSON.stringify(clean(saved));

  return (
    <div className="space-y-3.5">
      <h1 className="text-[14px] font-semibold">{tr("Modifica azienda")}</h1>
      <form
        className="card max-w-2xl space-y-4 px-4 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!changed || !draft) return;
          const c = clean(draft);
          setProfile(c.profile, c.sector);
          setDraft(null);
          notify(tr("Dati dell'azienda salvati"));
        }}
      >
        {full ? (
          <>
            <ActivityFields d={d} set={set} disabled={!canManage} />
            <Field label="Descrizione dell'azienda">
              <textarea
                disabled={!canManage}
                rows={5}
                maxLength={2000}
                className={inputCls}
                value={d.description ?? ""}
                onChange={(e) => set({ description: e.target.value })}
                placeholder={tr("es. storia, prodotti e servizi, mercati, valori, organizzazione")}
              />
            </Field>
            <SizeFields d={d} set={set} disabled={!canManage} />
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Contratti applicati")}</p>
              <CcnlFields d={d} set={set} disabled={!canManage} />
            </div>
          </>
        ) : (
          <Field label="Settore">
            <input disabled={!canManage} className={inputCls} value={d.sector} onChange={(e) => set({ sector: e.target.value })} placeholder={tr("es. Manifatturiero")} />
          </Field>
        )}
        {canManage && (
          <div className="flex justify-end">
            <PrimaryButton type="submit" disabled={!changed}>
              {tr("Salva")}
            </PrimaryButton>
          </div>
        )}
      </form>
    </div>
  );
}

const SKIP_KEY = "spark.onboarding.later";

/**
 * Welcome wizard (`SparkConfig.onboarding`): the first time an admin of the company opens the app it
 * asks sector, activity, size, headquarters and contracts, so AI analyses and benchmarks fit the
 * company. "Più tardi" hides it until the next session; editable in La mia azienda → Modifica azienda.
 */
export function CompanyOnboarding() {
  const { sector, profile, setProfile, companies } = useOrg();
  const { viewer, hydrated, notify } = useCore();
  const name = viewer?.tenantName || companies[0] || "";
  const { allowed } = useAccess();
  const [later, setLater] = useState(() => typeof window !== "undefined" && sessionStorage.getItem(SKIP_KEY) === "1");
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const show = hydrated && !!viewer && !viewer.staff && !viewer.impersonating && allowed("companies.manage") && !profile.completedAt && !later;
  // prefill from the company's website (domain of the admin's email), only what is still empty
  const [lookup, setLookup] = useState<{ status: "idle" | "loading" | "done"; domain?: string }>({ status: "idle" });
  // (the sector may already be there: staff can set it when they create the company)
  const empty = !profile.activity;
  useEffect(() => {
    if (!show || !empty || lookup.status !== "idle") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one lookup when the wizard opens
    setLookup({ status: "loading" });
    fetch("/api/company-lookup", { method: "POST" })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as { found?: boolean; domain?: string; sector?: string; profile?: CompanyProfileData };
        if (r.ok && body.found) {
          setDraft((prev) => {
            const cur = prev ?? { sector, ...profile };
            const p = body.profile ?? {};
            return {
              ...cur,
              sector: cur.sector || body.sector || "",
              activity: cur.activity || p.activity,
              employees: cur.employees ?? p.employees,
              size: cur.size || p.size,
              region: cur.region || p.region,
              city: cur.city || p.city,
            };
          });
          setLookup({ status: "done", domain: body.domain });
        } else setLookup({ status: "done" });
      })
      .catch(() => setLookup({ status: "done" }));
  }, [show, empty, lookup.status, sector, profile]);
  if (!show) return null;

  const d = draft ?? { sector, ...profile };
  const set = (p: Partial<Draft>) => setDraft({ ...d, ...p });
  const close = () => {
    sessionStorage.setItem(SKIP_KEY, "1");
    setLater(true);
  };
  const finish = () => {
    const c = clean({ ...d, completedAt: new Date().toISOString() });
    setProfile(c.profile, c.sector);
    notify(tr("Grazie! Analisi e benchmark ora tengono conto della tua azienda."));
  };
  const steps = [
    { title: "Di cosa si occupa la tua azienda?", body: <ActivityFields d={d} set={set} />, ok: !!d.sector.trim() },
    { title: "Quanto è grande e dove si trova?", body: <SizeFields d={d} set={set} />, ok: !!d.size && !!d.region },
    { title: "Quali contratti applicate?", body: <CcnlFields d={d} set={set} />, ok: true },
  ];
  const s = steps[step]!;
  const last = step === steps.length - 1;

  return (
    <Modal
      title={tr("Benvenuto in Spark{0}", [name ? `, ${name}` : ""])}
      onClose={close}
      width="max-w-xl"
      footer={
        <>
          <span className="mr-auto flex items-center gap-1.5" aria-label={tr("Passo {0} di {1}", [step + 1, steps.length])}>
            {steps.map((_, i) => (
              <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? "w-5 bg-brand" : i < step ? "w-1.5 bg-brand/50" : "w-1.5 bg-[#dfe3ea]"}`} />
            ))}
          </span>
          {step === 0 ? <GhostButton onClick={close}>{tr("Più tardi")}</GhostButton> : <GhostButton onClick={() => setStep(step - 1)}>{tr("Indietro")}</GhostButton>}
          <PrimaryButton disabled={!s.ok} onClick={() => (last ? finish() : setStep(step + 1))}>
            {last ? tr("Inizia") : tr("Avanti")}
          </PrimaryButton>
        </>
      }
    >
      <p className="mb-3 text-[13.5px] font-semibold">{tr(s.title)}</p>
      {lookup.status === "loading" && (
        <p className="mb-3 flex items-center gap-2 rounded-lg bg-canvas px-3 py-2 text-[12.5px] text-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> {tr("Cerco informazioni sulla tua azienda dal sito web…")}
        </p>
      )}
      {lookup.domain && step < 2 && (
        <p className="mb-3 flex items-center gap-2 rounded-lg bg-brand-soft px-3 py-2 text-[12.5px] text-brand">
          <Globe className="h-3.5 w-3.5 shrink-0" /> {tr("Precompilato da {0}: controlla e correggi se serve.", [lookup.domain])}
        </p>
      )}
      {s.body}
      {step === 0 && <p className="mt-3 text-[12px] text-muted">{tr("Servono a personalizzare le analisi AI e i benchmark di mercato. Puoi cambiarli quando vuoi in La mia azienda.")}</p>}
    </Modal>
  );
}
