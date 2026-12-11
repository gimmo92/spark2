"use client";

import { useEffect, useRef, useState } from "react";
import { FileUp, Loader2, TriangleAlert } from "lucide-react";
import { unmask } from "../ask/model";
import { localeTag, tr } from "../i18n/i18n";
import { fullName, type User } from "../people/data";
import { Modal } from "../ui/ui";
import type { LetterVariable } from "./data";
import { IMPORT_TYPES, maskLetter, readTemplate, type ImportedLetter } from "./importTemplate";

const ERRORS: Record<string, string> = {
  type: "File non leggibile: usa un documento Word (.docx), PDF, un'immagine o un file di testo.",
  size: "Il file è troppo grande (massimo 3 MB).",
  empty: "Nel file non ho trovato il testo di una lettera.",
  ai_config: "Servizio non configurato.",
  config: "Servizio non configurato.",
  rate: "Troppe richieste: riprova tra qualche minuto.",
  readonly: "Stai impersonando un utente: sola lettura.",
  forbidden: "Non hai il permesso di gestire le lettere.",
};

/** Popup: upload an existing letter, read by AI into a template (text + variables). */
export function ImportLetter({ users, variables, onImport, onClose }: { users: User[]; variables: LetterVariable[]; onImport: (letter: ImportedLetter) => void; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const abort = useRef<AbortController | null>(null);
  // closed while reading: the answer is dropped
  useEffect(() => () => abort.current?.abort(), []);

  const run = async (f?: File) => {
    if (!f || busy) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setBusy(f.name);
    setError("");
    try {
      const file = await readTemplate(f);
      const names: string[] = [];
      if (file.kind === "text") file.data = maskLetter(file.data, users.map(fullName), names);
      const res = await fetch("/api/letters/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        // the file's name is not sent: it often holds a person's name
        body: JSON.stringify({ file, lang: localeTag().slice(0, 2), variables: variables.map(({ key, label, group, table }) => ({ key, label, group, table })) }),
      });
      const out = (await res.json().catch(() => ({}))) as Partial<ImportedLetter> & { error?: string };
      if (ctrl.signal.aborted) return;
      if (!res.ok || !out.body) throw new Error(out.error ?? "ai");
      onImport({
        name: unmask(out.name ?? "", names) || f.name.replace(/\.[^.]+$/, ""),
        category: out.category ?? "Altro",
        body: unmask(out.body, names),
        notes: (out.notes ?? []).map((n) => unmask(n, names)),
      });
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setError(tr(ERRORS[e instanceof Error ? e.message : ""] ?? "Non sono riuscito a leggere il modello: riprova."));
      setBusy(null);
    }
  };

  return (
    <Modal title={tr("Carica un modello")} onClose={onClose}>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void run(e.dataTransfer.files[0]);
        }}
        className={`grid h-40 place-items-center rounded-xl border border-dashed px-4 text-center transition-colors focus-within:border-brand ${
          busy ? "border-line" : `cursor-pointer hover:border-brand hover:bg-brand-soft/40 ${over ? "border-brand bg-brand-soft/40" : "border-[#cfd6e1]"}`
        }`}
      >
        <input
          type="file"
          accept={IMPORT_TYPES}
          disabled={!!busy}
          className="sr-only"
          onChange={(e) => {
            void run(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {busy ? (
          <span role="status" className="min-w-0 max-w-full">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-brand" />
            <span className="mt-2 block text-[13px] font-semibold">{tr("Lettura del modello in corso…")}</span>
            <span className="block truncate text-[12px] text-muted">{busy}</span>
          </span>
        ) : (
          <span>
            <FileUp className="mx-auto h-5 w-5 text-brand" />
            <span className="mt-2 block text-[13px] font-semibold">{tr("Trascina qui la lettera o scegli un file")}</span>
            <span className="block text-[12px] text-muted">{tr("Word (.docx), PDF, immagine o testo · max 3 MB")}</span>
          </span>
        )}
      </label>
      {error && (
        <p role="alert" className="mt-2.5 flex items-center gap-1.5 text-[12px] font-semibold text-red-600">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" /> {error}
        </p>
      )}
      <p className="mt-2.5 flex items-start gap-1.5 text-[12px] text-amber-700">
        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {tr("Il file viene letto dall'AI: usa una lettera senza dati personali reali.")}
      </p>
    </Modal>
  );
}
