"use client";

import { useCore } from "../shell/SparkProvider";
import { GhostButton, Modal, PrimaryButton } from "../ui/ui";
import { tr } from "../i18n/i18n";
import { fullName, type User } from "./data";

/** Confirms the permanent deletion of a deactivated user (admins only: see `canDeleteUser`). */
export function DeleteUserModal({ user, onClose, onDeleted }: { user: User; onClose: () => void; onDeleted?: () => void }) {
  const { users, deleteUser, notify } = useCore();
  const reports = users.filter((u) => u.managerId === user.id && u.status === "attivo").length;
  return (
    <Modal
      title={tr("Eliminare l'utente?")}
      onClose={onClose}
      width="max-w-md"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton
            className="!bg-none !bg-red-600 !shadow-none"
            onClick={() => {
              deleteUser(user.id);
              notify(tr("{0} eliminato", [fullName(user)]));
              onClose();
              onDeleted?.();
            }}
          >
            {tr("Elimina")}
          </PrimaryButton>
        </>
      }
    >
      <p className="text-[13px] leading-relaxed text-muted">
        <span className="font-semibold text-ink">{fullName(user)}</span>{" "}
        {tr("verrà eliminato in modo definitivo. Schede, valutazioni e altri dati collegati restano, ma senza il nome.")}
      </p>
      {reports > 0 && <p className="mt-2 text-[13px] font-semibold text-amber-700">{tr("Persone che resteranno senza responsabile: {0}", [reports])}</p>}
    </Modal>
  );
}
