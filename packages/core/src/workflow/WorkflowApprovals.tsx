"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Undo2 } from "lucide-react";
import { tr } from "../i18n/i18n";
import { Modal, GhostButton, PrimaryButton, inputCls } from "../ui/ui";
import { useCore } from "../shell/SparkProvider";
import { approve, contentOf, sendBack, workingDef } from "./approval";
import { canon, changes } from "./assistant";
import { validate, type WorkflowDef } from "./model";
import { useWorkflows } from "./store";
import { fmtDate } from "./ui";

/** Approve / send back a workflow waiting for approval (only with "workflow.approve"). */
export function ReviewActions({ def }: { def: WorkflowDef }) {
  const { saveDef, canApprove, me } = useWorkflows();
  const { notify } = useCore();
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState("");
  if (!canApprove || !def.review) return null;
  return (
    <div className="flex items-center gap-2">
      <GhostButton onClick={() => setReturning(true)} className="flex items-center gap-1.5">
        <Undo2 className="h-3.5 w-3.5" /> {tr("Rimanda in bozza")}
      </GhostButton>
      <PrimaryButton
        onClick={() => {
          if (validate(workingDef(def)).length) return notify(tr("Il workflow non è completo: aprilo per vedere cosa manca."));
          saveDef(approve(def, me?.id, new Date().toISOString()));
          notify(tr("Workflow approvato: ora è attivo."));
        }}
        className="flex items-center gap-1.5"
      >
        <Check className="h-3.5 w-3.5" /> {tr("Approva")}
      </PrimaryButton>
      {returning && (
        <Modal
          title="Rimanda in bozza"
          onClose={() => setReturning(false)}
          width="max-w-md"
          footer={
            <>
              <GhostButton onClick={() => setReturning(false)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  saveDef(sendBack(def, me?.id, note, new Date().toISOString()));
                  setReturning(false);
                }}
              >
                {tr("Rimanda in bozza")}
              </PrimaryButton>
            </>
          }
        >
          <textarea autoFocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr("Cosa va cambiato (facoltativo)")} className={inputCls} />
        </Modal>
      )}
    </div>
  );
}

/** What an approval would change, in a few words. */
function summary(def: WorkflowDef) {
  if (def.status !== "pubblicato" || !def.draft) return tr("Nuovo workflow");
  const c = changes(def, def.draft);
  const rest = (d: WorkflowDef) => JSON.stringify(canon({ ...contentOf(d), steps: undefined }));
  return [
    c.added && tr("blocchi nuovi: {0}", [c.added]),
    c.changed && tr("blocchi modificati: {0}", [c.changed]),
    c.removed && tr("blocchi tolti: {0}", [c.removed]),
    rest(def) !== rest(workingDef(def)) && tr("impostazioni modificate"),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Configura → Da approvare. */
export function ApprovalsTab() {
  const { pending, nameOf } = useWorkflows();
  if (!pending.length) return <div className="card px-5 py-10 text-center text-[12.5px] text-muted">{tr("Nessun workflow da approvare")}</div>;
  return (
    <ul className="card">
      {pending.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5 last:border-0">
          <div className="min-w-0 flex-1">
            <Link href={`/workflow/modifica?id=${encodeURIComponent(d.id)}`} className="text-[13px] font-semibold hover:text-brand">
              {workingDef(d).name || tr("Senza nome")}
            </Link>
            <p className="text-[12px] text-muted">
              {[summary(d) || tr("Modifiche a un workflow attivo"), d.review?.by && tr("Inviato da {0}", [nameOf(d.review.by)]), fmtDate(d.review?.at)].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Link href={`/workflow/modifica?id=${encodeURIComponent(d.id)}`} className="text-[12.5px] font-semibold text-brand hover:underline">
            {tr("Visualizza")}
          </Link>
          <ReviewActions def={d} />
        </li>
      ))}
    </ul>
  );
}
