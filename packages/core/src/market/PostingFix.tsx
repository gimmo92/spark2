"use client";

import { useState } from "react";
import { Flag, Pencil } from "lucide-react";
import { Field, GhostButton, Modal, PrimaryButton, Tooltip, inputCls } from "../ui/ui";
import { tr } from "../i18n/i18n";
import { useCore } from "../shell/SparkProvider";
import { callMarket, marketError, type Posting } from "./api";

const LEVELS = ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8", "L9", "L10"];

/** Correggi (role / level / RAL / excluded) and Segnala of one ad: saved as manual override, never overwritten by the jobs. */
export function PostingActions({ posting, roles, onDone }: { posting: Posting; roles: { id: string; name: string }[]; onDone: () => void }) {
  const [open, setOpen] = useState<"fix" | "flag" | null>(null);
  return (
    <span className="inline-flex items-center gap-0.5">
      <Tooltip label="Correggi">
        <button type="button" aria-label={tr("Correggi")} onClick={() => setOpen("fix")} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink">
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </Tooltip>
      <Tooltip label={posting.flagged ? "Togli la segnalazione" : "Segnala come errato"}>
        <button
          type="button"
          aria-label={tr(posting.flagged ? "Togli la segnalazione" : "Segnala come errato")}
          onClick={() => setOpen("flag")}
          className={`grid h-7 w-7 place-items-center rounded-md hover:bg-canvas ${posting.flagged ? "text-red-600" : "text-muted hover:text-ink"}`}
        >
          <Flag className="h-3.5 w-3.5" />
        </button>
      </Tooltip>
      {open === "fix" && <FixModal posting={posting} roles={roles} onClose={() => setOpen(null)} onDone={onDone} />}
      {open === "flag" && <FlagModal posting={posting} onClose={() => setOpen(null)} onDone={onDone} />}
    </span>
  );
}

function FixModal({ posting, roles, onClose, onDone }: { posting: Posting; roles: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const { notify } = useCore();
  const [roleId, setRoleId] = useState("");
  const [level, setLevel] = useState(posting.level ?? "");
  const [min, setMin] = useState(posting.ral_min == null ? "" : String(posting.ral_min));
  const [max, setMax] = useState(posting.ral_max == null ? "" : String(posting.ral_max));
  const [status, setStatus] = useState(posting.status);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const changes: Record<string, unknown> = {};
    if (roleId) changes.role_id = roleId;
    if (level && level !== posting.level) changes.level = level;
    if (min && (Number(min) !== posting.ral_min || Number(max || min) !== posting.ral_max)) Object.assign(changes, { ral_min: Number(min), ral_max: Number(max || min) });
    if (status !== posting.status) changes.status = status;
    setBusy(true);
    try {
      await callMarket("postings.override", { raw_id: posting.raw_id, changes });
      notify(tr("Correzione salvata: i job non la sovrascrivono."));
      onDone();
      onClose();
    } catch (e) {
      notify(marketError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Correggi annuncio"
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={() => void save()} disabled={busy}>
            {tr("Salva")}
          </PrimaryButton>
        </>
      }
    >
      <p className="mb-3 text-[13px] font-semibold">{posting.title}</p>
      {posting.level_reason && <p className="mb-3 text-[12px] text-muted">{posting.level_reason}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Ruolo">
          <select className={inputCls} value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">{tr("Invariato")}</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Livello">
          <select className={inputCls} value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">{tr("Invariato")}</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="RAL minima">
          <input className={inputCls} type="number" value={min} onChange={(e) => setMin(e.target.value)} />
        </Field>
        <Field label="RAL massima">
          <input className={inputCls} type="number" value={max} onChange={(e) => setMax(e.target.value)} />
        </Field>
        <Field label="Stato">
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as Posting["status"])}>
            <option value="ok">{tr("Valido")}</option>
            <option value="excluded">{tr("Escluso")}</option>
          </select>
        </Field>
      </div>
    </Modal>
  );
}

function FlagModal({ posting, onClose, onDone }: { posting: Posting; onClose: () => void; onDone: () => void }) {
  const { notify } = useCore();
  const [note, setNote] = useState(posting.flag_note ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await callMarket("postings.flag", { raw_id: posting.raw_id, flagged: !posting.flagged, note });
      onDone();
      onClose();
    } catch (e) {
      notify(marketError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={posting.flagged ? "Togli la segnalazione" : "Segnala come errato"}
      onClose={onClose}
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={() => void save()} disabled={busy}>
            {tr(posting.flagged ? "Togli la segnalazione" : "Segnala")}
          </PrimaryButton>
        </>
      }
    >
      <p className="mb-3 text-[13px] font-semibold">{posting.title}</p>
      {!posting.flagged && (
        <Field label="Nota">
          <textarea className={`${inputCls} h-20`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr("Cosa non va (resta come esempio per le prossime letture)")} />
        </Field>
      )}
    </Modal>
  );
}
