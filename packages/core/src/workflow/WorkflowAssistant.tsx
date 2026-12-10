"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, FileText, Image as ImageIcon, Loader2, PanelLeftClose, Paperclip, RotateCcw, Sparkles, TriangleAlert, X } from "lucide-react";
import { tr } from "../i18n/i18n";
import { Modal, PrimaryButton, Tooltip } from "../ui/ui";
import { CHAT_FILE_MAX, CHAT_FILE_TYPES, CHAT_FILES_PER_CHAT, changes, type ChatFileMeta, type ChatMessage, type WfContent, type WorkflowChat } from "./assistant";

type Upload = { name: string; kind: string; data: string; size: number };

const ERRORS: Record<string, string> = {
  ai_config: "Servizio non configurato.",
  rate: "Troppe richieste: riprova tra qualche minuto.",
  files: "Puoi allegare al massimo {0} documenti per conversazione.",
  file: "File non supportato o troppo grande (massimo 3 MB).",
  readonly: "Stai impersonando un utente: sola lettura.",
  forbidden: "Non hai il permesso di configurare i workflow.",
};

const content = (d: WfContent): WfContent => ({ name: d.name, description: d.description, aboutPerson: d.aboutPerson, starters: d.starters, steps: d.steps });

function toBase64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** A file as the route takes it: PDF and images as base64, Word and text files as their text. */
async function readUpload(f: File): Promise<Upload> {
  if (f.size > CHAT_FILE_MAX) throw new Error("file");
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return { name: f.name, kind: "pdf", data: toBase64(await f.arrayBuffer()), size: f.size };
  const image = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" }[ext];
  if (image) return { name: f.name, kind: image, data: toBase64(await f.arrayBuffer()), size: f.size };
  if (ext === "docx") {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(await f.arrayBuffer());
    const xml = (await zip.file("word/document.xml")?.async("string")) ?? "";
    const text = xml
      .replace(/<\/w:p>/g, "\n")
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<w:br\/>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return { name: f.name, kind: "text", data: text.slice(0, CHAT_FILE_MAX), size: f.size };
  }
  if (["txt", "md", "csv"].includes(ext)) return { name: f.name, kind: "text", data: (await f.text()).slice(0, CHAT_FILE_MAX), size: f.size };
  throw new Error("file");
}

const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const time = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Assistant panel docked in the workflow editor: chat (history and documents kept per workflow) that
 * proposes versions of the workflow; "Applica" loads a proposal into the editor as unsaved changes.
 */
export function AssistantPanel({ workflowId, base, current, onApply, onClose }: { workflowId: string; base: WfContent; current: WfContent; onApply: (p: WfContent) => void; onClose: () => void }) {
  const [chat, setChat] = useState<WorkflowChat | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [aiOn, setAiOn] = useState(true);
  const [sending, setSending] = useState<ChatMessage | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [reading, setReading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void fetch(`/api/workflow/assistant?workflowId=${encodeURIComponent(workflowId)}`)
      .then((r) => r.json().catch(() => ({})))
      .then((res: { chat?: WorkflowChat | null; ai?: boolean; error?: string }) => {
        if (!live) return;
        setChat(res.chat ?? null);
        setAiOn(res.ai !== false);
        if (res.error) setError(tr(ERRORS[res.error] ?? "Non riesco a caricare la conversazione."));
        setLoaded(true);
      })
      .catch(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [workflowId]);

  const messages = useMemo(() => [...(chat?.messages ?? []), ...(sending ? [sending] : [])], [chat, sending]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, sending]);

  const post = async (body: unknown) => {
    const r = await fetch("/api/workflow/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const res = (await r?.json().catch(() => ({}))) as { chat?: WorkflowChat | null; error?: string };
    if (!r?.ok) {
      const e = res?.error ?? "";
      setError(tr(ERRORS[e] ?? "Non sono riuscito a rispondere: riprova.", [CHAT_FILES_PER_CHAT]));
      return undefined;
    }
    return res.chat ?? null;
  };

  const send = async () => {
    const msg = text.trim();
    if ((!msg && !uploads.length) || sending) return;
    setError("");
    const files = uploads;
    setSending({ id: "sending", role: "user", text: msg, at: new Date().toISOString(), files: files.map((f, i) => ({ id: String(i), name: f.name, kind: f.kind, size: f.size })) });
    setText("");
    setUploads([]);
    const next = await post({ message: { workflowId, text: msg, files, current: content(current) } });
    setSending(null);
    if (next === undefined) {
      setText(msg);
      setUploads(files);
      return;
    }
    setChat(next);
  };

  const mark = async (m: ChatMessage, outcome: "applicata" | "scartata") => {
    if (outcome === "applicata" && m.proposal) onApply(m.proposal);
    setChat((c) => (c ? { ...c, messages: c.messages.map((x) => (x.id === m.id ? { ...x, outcome } : x)) } : c));
    const next = await post({ outcome: { workflowId, messageId: m.id, outcome } });
    if (next) setChat(next);
  };

  const attach = async (list: FileList | null) => {
    if (!list?.length) return;
    setError("");
    setReading(true);
    const out: Upload[] = [];
    for (const f of Array.from(list)) {
      try {
        out.push(await readUpload(f));
      } catch {
        setError(`${f.name}: ${tr(ERRORS.file)}`);
      }
    }
    setReading(false);
    const room = CHAT_FILES_PER_CHAT - (chat?.files.length ?? 0) - uploads.length;
    if (out.length > room) setError(tr(ERRORS.files, [CHAT_FILES_PER_CHAT]));
    setUploads((u) => [...u, ...out.slice(0, Math.max(0, room))]);
    if (fileRef.current) fileRef.current.value = "";
  };

  const clear = async () => {
    setClearing(false);
    const next = await post({ clear: { workflowId } });
    if (next !== undefined) setChat(null);
  };

  const suggestions = current.steps.length
    ? ["Aggiungi un'approvazione HR quando l'importo supera 5.000 €", "Manda una notifica alla persona quando il workflow è approvato", "Cosa manca per poterlo pubblicare?"]
    : ["Crea il workflow dalla procedura che ti allego", "Crea un workflow di richiesta ferie con approvazione del responsabile", "Crea un onboarding con modulo, approvazione HR e lettera di benvenuto"];

  return (
    <section className="card flex min-h-0 flex-col overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Sparkles className="h-4 w-4 text-brand" />
        <p className="text-[13px] font-semibold">{tr("Assistente")}</p>
        <div className="ml-auto flex items-center gap-0.5">
          {!!chat?.messages.length && (
            <Tooltip label="Nuova conversazione">
              <button type="button" aria-label={tr("Nuova conversazione")} onClick={() => setClearing(true)} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-canvas hover:text-brand">
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
          <Tooltip label="Chiudi l'assistente">
            <button type="button" aria-label={tr("Chiudi l'assistente")} onClick={onClose} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-canvas hover:text-brand">
              <PanelLeftClose className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {!loaded ? (
          <p className="flex items-center gap-2 text-[12.5px] text-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {tr("Caricamento…")}
          </p>
        ) : !messages.length ? (
          <div className="space-y-3 py-4">
            <p className="text-center text-[13px] font-semibold">{current.steps.length ? tr("Cosa vuoi cambiare in questo workflow?") : tr("Descrivi il processo da costruire")}</p>
            <div className="space-y-1.5">
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => setText(tr(s))} className="block w-full rounded-lg border border-line bg-white px-3 py-2 text-left text-[12.5px] hover:border-brand hover:text-brand">
                  {tr(s)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => <Message key={m.id} m={m} before={base} onApply={() => void mark(m, "applicata")} onDiscard={() => void mark(m, "scartata")} />)
        )}
        {sending && (
          <p className="flex items-center gap-2 text-[12.5px] text-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {tr("Sto lavorando al workflow…")}
          </p>
        )}
        <div ref={endRef} />
      </div>

      {/* composer */}
      <div className="border-t border-line p-2.5">
        {error && (
          <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-red-600">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0" /> {error}
          </p>
        )}
        {!aiOn && <p className="mb-2 text-[12px] font-semibold text-amber-700">{tr(ERRORS.ai_config)}</p>}
        {(uploads.length > 0 || reading) && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {uploads.map((u, i) => (
              <FileChip key={i} f={u}>
                <Tooltip label="Rimuovi">
                  <button type="button" aria-label={tr("Rimuovi")} onClick={() => setUploads((x) => x.filter((_, n) => n !== i))} className="text-muted hover:text-red-600">
                    <X className="h-3 w-3" />
                  </button>
                </Tooltip>
              </FileChip>
            ))}
            {reading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted" />}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-line bg-white p-2 focus-within:border-brand">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={3}
            placeholder={tr("Scrivi cosa vuoi fare, ad esempio: aggiungi un'approvazione della direzione sopra i 10.000 €")}
            className="min-h-[60px] flex-1 resize-none bg-transparent text-[13px] outline-none"
          />
          <div className="flex flex-col gap-1.5">
            <Tooltip label="Allega documenti (PDF, Word, testo, immagini)">
              <button type="button" aria-label={tr("Allega documenti")} onClick={() => fileRef.current?.click()} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-brand">
                <Paperclip className="h-4 w-4" />
              </button>
            </Tooltip>
            <Tooltip label="Invia">
              <button
                type="button"
                aria-label={tr("Invia")}
                disabled={!!sending || reading || (!text.trim() && !uploads.length)}
                onClick={() => void send()}
                className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-white hover:bg-brand/90 disabled:opacity-40"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </Tooltip>
          </div>
          <input ref={fileRef} type="file" multiple accept={CHAT_FILE_TYPES} className="hidden" onChange={(e) => void attach(e.target.files)} />
        </div>
      </div>

      {clearing && (
        <Modal title={tr("Nuova conversazione")} onClose={() => setClearing(false)} width="max-w-md">
          <p className="text-[13px]">{tr("La conversazione e i documenti allegati verranno eliminati. Il workflow non cambia.")}</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setClearing(false)} className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand">
              {tr("Annulla")}
            </button>
            <PrimaryButton onClick={() => void clear()}>{tr("Elimina conversazione")}</PrimaryButton>
          </div>
        </Modal>
      )}
    </section>
  );
}

function FileChip({ f, children }: { f: Pick<ChatFileMeta, "name" | "kind" | "size">; children?: React.ReactNode }) {
  const Icon = f.kind.startsWith("image/") ? ImageIcon : FileText;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1 text-[11.5px]">
      <Icon className="h-3.5 w-3.5 shrink-0 text-muted" />
      <span className="truncate font-semibold">{f.name}</span>
      <span className="shrink-0 text-muted">{fmtSize(f.size)}</span>
      {children}
    </span>
  );
}

function Message({ m, before, onApply, onDiscard }: { m: ChatMessage; before: WfContent; onApply: () => void; onDiscard: () => void }) {
  if (m.role === "user")
    return (
      <div className="ml-8 space-y-1.5">
        {!!m.files?.length && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {m.files.map((f) => (
              <FileChip key={f.id} f={f} />
            ))}
          </div>
        )}
        {m.text && <p className="ml-auto w-fit whitespace-pre-wrap rounded-xl rounded-br-sm bg-brand px-3 py-2 text-[13px] text-white">{m.text}</p>}
        <p className="text-right text-[10.5px] text-faint">{time(m.at)}</p>
      </div>
    );
  const c = m.proposal && changes(before, m.proposal);
  return (
    <div className="mr-6 space-y-1.5">
      <div className="flex gap-2">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
          <Sparkles className="h-3.5 w-3.5" />
        </span>
        <p className="whitespace-pre-wrap rounded-xl rounded-tl-sm bg-canvas px-3 py-2 text-[13px]">{m.text}</p>
      </div>
      {m.proposal && c && (
        <div className="ml-8 rounded-xl border border-brand/40 bg-white px-3 py-2">
          <div>
            <span className="block text-[12px] font-semibold">{tr("Proposta di modifica")}</span>
            <span className="block text-[11.5px] text-muted">
              {[c.added && tr("{0} nuovi", [c.added]), c.changed && tr("{0} modificati", [c.changed]), c.removed && tr("{0} rimossi", [c.removed])].filter(Boolean).join(" · ") || tr("Nessun blocco cambiato")}
            </span>
          </div>
          {m.outcome ? (
            <p className={`mt-1.5 text-[11.5px] font-semibold ${m.outcome === "applicata" ? "text-emerald-700" : "text-muted"}`}>{m.outcome === "applicata" ? tr("Caricata nell'editor") : tr("Scartata")}</p>
          ) : (
            <div className="mt-2 flex gap-2">
              <PrimaryButton onClick={onApply} className="px-3 py-1.5">
                {tr("Applica nell'editor")}
              </PrimaryButton>
              <button type="button" onClick={onDiscard} className="rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand">
                {tr("Scarta")}
              </button>
            </div>
          )}
        </div>
      )}
      <p className="ml-8 text-[10.5px] text-faint">{time(m.at)}</p>
    </div>
  );
}
