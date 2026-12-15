"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Loader2, Mail, MailCheck, Send } from "lucide-react";
import { fullName, type User } from "./data";
import type { InviteDTO } from "./invites";
import { useCore } from "../shell/SparkProvider";
import { GhostButton, Modal, PrimaryButton, Tooltip } from "../ui/ui";
import { localeTag, tr } from "../i18n/i18n";

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(localeTag(), { day: "2-digit", month: "short", year: "numeric" });

export function useInviteFor(user: User): InviteDTO | undefined {
  const { invites } = useCore();
  return invites[user.email.toLowerCase()];
}

/** Confirm + send (or re-send) the registration email. */
function InviteDialog({ user, invite, onClose }: { user: User; invite?: InviteDTO; onClose: () => void }) {
  const { sendInvite, notify } = useCore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await sendInvite(user.email, fullName(user));
    setBusy(false);
    if (!r.ok) return setError(tr(r.message ?? "Invio non riuscito."));
    notify(tr("Invito inviato a {0}", [user.email]));
    onClose();
  };

  return (
    <Modal
      title={invite?.sent_at ? tr("Reinviare l'invito?") : tr("Inviare l'invito di registrazione?")}
      onClose={onClose}
      width="max-w-md"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={send} disabled={busy} className="flex items-center gap-1.5">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {invite?.sent_at ? tr("Reinvia") : tr("Invia invito")}
          </PrimaryButton>
        </>
      }
    >
      <p className="text-[13px] leading-relaxed text-muted">
        <span className="font-semibold text-ink">{fullName(user)}</span>{" "}{tr("riceverà a")}{" "}<span className="font-semibold text-ink">{user.email}</span>{" "}{tr("un'email con il codice di registrazione e il link per scegliere la password.")}{invite && <>{" "}{invite.sent_at ? tr("Il codice resta lo stesso ({0}), già inviato il {1}.", [invite.code, fmtDate(invite.sent_at)]) : tr("Il codice resta lo stesso ({0}).", [invite.code])}</>}
      </p>
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-700">{tr(error)}</p>}
    </Modal>
  );
}

/** Row action: letter icon for users who haven't registered yet; disappears once they have. */
export function InviteIconButton({ user }: { user: User }) {
  const { invitesStatus, invitesMessage, notify } = useCore();
  const invite = useInviteFor(user);
  const [open, setOpen] = useState(false);

  if (invite?.registered_at) return <span className="h-7 w-7" aria-hidden />; // keep column alignment

  const sent = invite?.sent_at;
  const label = sent ? tr("Reinvia invito (inviato il {0})", [fmtDate(sent)]) : tr("Invia invito di registrazione");
  return (
    <>
      <Tooltip label={label}>
        <button
          type="button"
          aria-label={label}
          onClick={() => (invitesStatus === "unavailable" ? notify(tr(invitesMessage ?? "Inviti non disponibili")) : setOpen(true))}
          className={`relative grid h-7 w-7 place-items-center rounded-md transition-colors hover:bg-brand-soft hover:text-brand ${
            sent ? "text-brand" : "text-[#6c7486]"
          }`}
        >
          {sent ? <MailCheck className="h-4 w-4" strokeWidth={2.2} /> : <Mail className="h-4 w-4" strokeWidth={2.2} />}
        </button>
      </Tooltip>
      {open && <InviteDialog user={user} invite={invite} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Profile card: registration status, the code (kept after registration) and the send/resend action. */
export function RegistrationCard({ user }: { user: User }) {
  const { invitesStatus, invitesMessage, createInviteCode } = useCore();
  const invite = useInviteFor(user);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const asked = useRef("");

  // the code is shown at once, also before any invite is sent (created once, no email)
  useEffect(() => {
    if (invitesStatus !== "ready" || invite || !user.email || asked.current === user.email) return;
    asked.current = user.email;
    void createInviteCode(user.email, fullName(user)).then((r) => setCodeError(r.ok ? null : (r.message ?? null)));
  }, [invitesStatus, invite, user, createInviteCode]);

  const status = invite?.registered_at
    ? { label: "Registrato", cls: "bg-emerald-50 text-emerald-700", detail: tr("il {0}", [fmtDate(invite.registered_at)]) }
    : invite?.sent_at
      ? { label: "Invitato", cls: "bg-brand-soft text-brand", detail: tr("invito inviato il {0}", [fmtDate(invite.sent_at)]) }
      : { label: "Non invitato", cls: "bg-[#eef1f5] text-[#5b6476]", detail: "nessun invito inviato" };

  return (
    <div className="card p-5">
      <h2 className="mb-4 text-[12px] font-bold uppercase tracking-wide text-muted">{tr("Accesso alla piattaforma")}</h2>
      {invitesStatus === "loading" ? (
        <div className="h-20 animate-pulse rounded-lg bg-canvas" />
      ) : invitesStatus === "unavailable" ? (
        <p className="text-[12.5px] text-muted">{tr(invitesMessage)}</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2 py-[3px] text-[11px] font-bold ${status.cls}`}>{tr(status.label)}</span>
            <span className="text-[12px] text-muted">{tr(status.detail)}</span>
          </div>
          <div>
            <p className="text-[11px] font-semibold text-faint">{tr("Codice di registrazione")}</p>
            {invite ? (
              <div className="mt-1 flex items-center gap-2">
                <code className="rounded-md bg-canvas px-2.5 py-1 font-mono text-[15px] font-bold tracking-[0.15em]">{invite.code}</code>
                <Tooltip label={copied ? tr("Copiato") : tr("Copia codice")}>
                  <button
                    type="button"
                    aria-label={tr("Copia codice")}
                    onClick={() => {
                      navigator.clipboard?.writeText(invite.code).then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      });
                    }}
                    className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </Tooltip>
              </div>
            ) : codeError ? (
              <p className="mt-1 text-[12.5px] text-red-700">{codeError}</p>
            ) : (
              <div className="mt-1 h-7 w-28 animate-pulse rounded-md bg-canvas" />
            )}
          </div>
          {!invite?.registered_at && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-brand hover:underline"
            >
              <Mail className="h-3.5 w-3.5" /> {invite?.sent_at ? tr("Reinvia invito") : tr("Invia invito di registrazione")}
            </button>
          )}
        </div>
      )}
      {open && <InviteDialog user={user} invite={invite} onClose={() => setOpen(false)} />}
    </div>
  );
}
