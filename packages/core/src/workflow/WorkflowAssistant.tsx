"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, FileText, Flag, Image as ImageIcon, Loader2, Paperclip, PencilRuler, RotateCcw, Sparkles, TriangleAlert, X } from "lucide-react";
import { tr } from "../i18n/i18n";
import { Modal, PrimaryButton, Tooltip } from "../ui/ui";
import { useCore } from "../shell/SparkProvider";
import { OPS, STARTERS, allFields, allSteps, kindInfo, validate, type WfStep, type WorkflowDef } from "./model";
import { CHAT_FILE_MAX, CHAT_FILE_TYPES, CHAT_FILES_PER_CHAT, changes, type ChatFileMeta, type ChatMessage, type WfContent, type WorkflowChat } from "./assistant";
import { useWorkflows } from "./store";
import { DefStatusPill, KindIcon, stepSubtitle } from "./ui";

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

/** Workflow → a workflow → Assistente: full screen, the chat on the left and the flow on the right. */
export function WorkflowAssistant({ id }: { id: string | null }) {
  const { defs, saveDef, canManage, hydrated, nameOf } = useWorkflows();
  const { notify } = useCore();
  const def = defs.find((d) => d.id === id);
  const [chat, setChat] = useState<WorkflowChat | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [aiOn, setAiOn] = useState(true);
  const [sending, setSending] = useState<ChatMessage | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [reading, setReading] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!id) return;
    let live = true;
    void fetch(`/api/workflow/assistant?workflowId=${encodeURIComponent(id)}`)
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
  }, [id]);

  const messages = useMemo(() => [...(chat?.messages ?? []), ...(sending ? [sending] : [])], [chat, sending]);
  const pending = [...(chat?.messages ?? [])].reverse().find((m) => m.proposal && !m.outcome);
  const shownMsg = messages.find((m) => m.id === (shown ?? pending?.id)) ?? undefined;
  const proposal = shownMsg?.proposal;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, sending]);

  if (!hydrated) return null;
  if (!def || !canManage)
    return (
      <div className="card p-6 text-center text-[13px] text-muted">
        {tr("Workflow non trovato")} ·{" "}
        <Link href="/workflow/configura" className="font-semibold text-brand">
          {tr("Torna ai workflow")}
        </Link>
      </div>
    );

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

  const send = async (raw = text) => {
    const msg = raw.trim();
    if ((!msg && !uploads.length) || sending) return;
    setError("");
    const files = uploads;
    setSending({ id: "sending", role: "user", text: msg, at: new Date().toISOString(), files: files.map((f, i) => ({ id: String(i), name: f.name, kind: f.kind, size: f.size })) });
    setText("");
    setUploads([]);
    const next = await post({ message: { workflowId: def.id, text: msg, files, current: content(def) } });
    setSending(null);
    if (next === undefined) {
      setText(msg);
      setUploads(files);
      return;
    }
    setChat(next);
    setShown(null);
  };

  const mark = async (m: ChatMessage, outcome: "applicata" | "scartata") => {
    if (outcome === "applicata" && m.proposal) {
      const p = m.proposal;
      // a published workflow stays published only while it can be published
      const status: WorkflowDef["status"] = def.status === "pubblicato" && validate(p).length ? "bozza" : def.status;
      saveDef({ ...def, ...p, status, updatedAt: new Date().toISOString() });
      notify(status !== def.status ? tr("Modifiche applicate: il workflow torna in bozza finché non è completo.") : tr("Modifiche applicate al workflow."));
    }
    setChat((c) => (c ? { ...c, messages: c.messages.map((x) => (x.id === m.id ? { ...x, outcome } : x)) } : c));
    setShown(null);
    const next = await post({ outcome: { workflowId: def.id, messageId: m.id, outcome } });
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
    const next = await post({ clear: { workflowId: def.id } });
    if (next !== undefined) {
      setChat(null);
      setShown(null);
    }
  };

  const suggestions = def.steps.length
    ? ["Aggiungi un'approvazione HR quando l'importo supera 5.000 €", "Manda una notifica alla persona quando il workflow è approvato", "Cosa manca per poterlo pubblicare?"]
    : ["Crea il workflow dalla procedura che ti allego", "Crea un workflow di richiesta ferie con approvazione del responsabile", "Crea un onboarding con modulo, approvazione HR e lettera di benvenuto"];

  return (
    <div className="flex h-[calc(100vh-40px)] min-h-[560px] flex-col gap-3">
      {/* top bar */}
      <div className="flex flex-wrap items-center gap-2">
        <Tooltip label="Torna ai workflow">
          <Link href="/workflow/configura" aria-label={tr("Torna ai workflow")} className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-white text-muted hover:border-brand hover:text-brand">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Tooltip>
        <Sparkles className="h-4 w-4 text-brand" />
        <h1 className="text-[14px] font-semibold">{tr("Assistente workflow")}</h1>
        <span className="text-muted">·</span>
        <span className="max-w-[320px] truncate text-[13px] font-semibold">{def.name || tr("Senza nome")}</span>
        <DefStatusPill status={def.status} />
        <div className="ml-auto flex items-center gap-2">
          {!!chat?.messages.length && (
            <button type="button" onClick={() => setClearing(true)} className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand">
              <RotateCcw className="h-3.5 w-3.5" /> {tr("Nuova conversazione")}
            </button>
          )}
          <Link href={`/workflow/modifica?id=${encodeURIComponent(def.id)}`} className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-brand hover:text-brand">
            <PencilRuler className="h-3.5 w-3.5" /> {tr("Apri nell'editor")}
          </Link>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(380px,460px)_1fr]">
        {/* chat */}
        <section className="card flex min-h-0 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            {!loaded ? (
              <p className="flex items-center gap-2 text-[12.5px] text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> {tr("Caricamento…")}
              </p>
            ) : !messages.length ? (
              <div className="space-y-3 py-6">
                <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-brand-soft text-brand">
                  <Sparkles className="h-5 w-5" />
                </div>
                <p className="text-center text-[13px] font-semibold">{def.steps.length ? tr("Cosa vuoi cambiare in questo workflow?") : tr("Descrivi il processo da costruire")}</p>
                <div className="space-y-1.5">
                  {suggestions.map((s) => (
                    <button key={s} type="button" onClick={() => setText(tr(s))} className="block w-full rounded-lg border border-line bg-white px-3 py-2 text-left text-[12.5px] hover:border-brand hover:text-brand">
                      {tr(s)}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <Message
                  key={m.id}
                  m={m}
                  before={def}
                  active={shownMsg?.id === m.id}
                  onShow={() => setShown(m.id)}
                  onApply={() => void mark(m, "applicata")}
                  onDiscard={() => void mark(m, "scartata")}
                />
              ))
            )}
            {sending && (
              <p className="flex items-center gap-2 text-[12.5px] text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> {tr("Sto lavorando al workflow…")}
              </p>
            )}
            <div ref={endRef} />
          </div>

          {/* composer */}
          <div className="border-t border-line p-3">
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
        </section>

        {/* flow */}
        <FlowPanel def={def} proposal={proposal} pendingId={pending?.id} shownId={shownMsg?.id} nameOf={nameOf} onCurrent={() => setShown("attuale")} onApply={() => shownMsg && void mark(shownMsg, "applicata")} />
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
    </div>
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

function Message({ m, before, active, onShow, onApply, onDiscard }: { m: ChatMessage; before: WfContent; active: boolean; onShow: () => void; onApply: () => void; onDiscard: () => void }) {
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
        <div className={`ml-8 rounded-xl border bg-white px-3 py-2 ${active ? "border-brand ring-3 ring-brand/15" : "border-line"}`}>
          <button type="button" onClick={onShow} className="block w-full text-left">
            <span className="block text-[12px] font-semibold">{tr("Proposta di modifica")}</span>
            <span className="block text-[11.5px] text-muted">
              {[c.added && tr("{0} nuovi", [c.added]), c.changed && tr("{0} modificati", [c.changed]), c.removed && tr("{0} rimossi", [c.removed])].filter(Boolean).join(" · ") || tr("Nessun blocco cambiato")}
            </span>
          </button>
          {m.outcome ? (
            <p className={`mt-1.5 text-[11.5px] font-semibold ${m.outcome === "applicata" ? "text-emerald-700" : "text-muted"}`}>{m.outcome === "applicata" ? tr("Applicata") : tr("Scartata")}</p>
          ) : (
            <div className="mt-2 flex gap-2">
              <PrimaryButton onClick={onApply} className="px-3 py-1.5">
                {tr("Applica")}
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

function FlowPanel({ def, proposal, pendingId, shownId, nameOf, onCurrent, onApply }: { def: WorkflowDef; proposal?: WfContent; pendingId?: string; shownId?: string; nameOf: (id?: string) => string; onCurrent: () => void; onApply: () => void }) {
  const view = proposal ?? def;
  const fields = allFields(view.steps);
  const fieldLabel = (fid?: string) => fields.find((f) => f.id === fid)?.label ?? "—";
  const marks = proposal ? changes(def, proposal).marks : new Map<string, "nuovo" | "modificato">();
  const issues = validate(view);
  const titles = new Map(allSteps(view.steps).map((s) => [s.id, s.title]));
  return (
    <section className="card flex min-h-0 flex-col overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <p className="text-[11px] font-bold uppercase tracking-wide text-muted">{proposal ? tr("Proposta") : tr("Workflow attuale")}</p>
        {proposal && (
          <button type="button" onClick={onCurrent} className="text-[12px] font-semibold text-brand hover:underline">
            {tr("Mostra l'attuale")}
          </button>
        )}
        {proposal && shownId === pendingId && (
          <PrimaryButton onClick={onApply} className="ml-auto px-3 py-1.5">
            {tr("Applica")}
          </PrimaryButton>
        )}
      </div>
      {issues.length > 0 && view.steps.length > 0 && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-[12px] text-amber-900">
          <p className="flex items-center gap-1.5 font-semibold">
            <TriangleAlert className="h-3.5 w-3.5" /> {tr("Prima di pubblicare")}
          </p>
          <ul className="list-disc pl-5">
            {issues.slice(0, 6).map((i, n) => (
              <li key={n}>{tr(i.message, [titles.get(i.stepId ?? "") ?? ""])}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto bg-[radial-gradient(#dfe3ea_1px,transparent_1px)] [background-size:16px_16px] px-6 py-6">
        <div className="mx-auto flex w-max min-w-full flex-col items-center">
          <Card icon={<KindIcon kind="avvio" />} title={view.name || tr("Senza nome")} subtitle={view.starters.map((s) => tr(STARTERS.find((x) => x.value === s)?.label ?? s)).join(" · ")} />
          <Line />
          <ReadFlow steps={view.steps} fieldLabel={fieldLabel} nameOf={nameOf} marks={marks} />
          <div className="flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1 text-[11.5px] font-semibold text-muted">
            <Flag className="h-3 w-3" /> {tr("Fine")}
          </div>
        </div>
      </div>
    </section>
  );
}

const Line = () => <div className="h-5 w-px bg-[#c9d0db]" />;

function Card({ icon, title, subtitle, detail, mark }: { icon: React.ReactNode; title: string; subtitle: string; detail?: string; mark?: "nuovo" | "modificato" }) {
  return (
    <div className={`relative flex w-[260px] items-start gap-2.5 rounded-xl border bg-white px-3 py-2.5 shadow-[0_1px_2px_rgb(16_24_40/0.05)] ${mark ? "border-brand" : "border-line"}`}>
      {icon}
      <span className="min-w-0">
        <span className="block truncate text-[12.5px] font-semibold">{title}</span>
        <span className="block truncate text-[11.5px] text-muted">{subtitle}</span>
        {detail && <span className="mt-0.5 block text-[11px] leading-snug text-muted">{detail}</span>}
      </span>
      {mark && <span className="absolute -right-2 -top-2 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold text-white">{mark === "nuovo" ? tr("Nuovo") : tr("Modificato")}</span>}
    </div>
  );
}

function ReadFlow({ steps, fieldLabel, nameOf, marks }: { steps: WfStep[]; fieldLabel: (id?: string) => string; nameOf: (id?: string) => string; marks: Map<string, "nuovo" | "modificato"> }) {
  return (
    <>
      {steps.map((s) => (
        <div key={s.id} className="flex flex-col items-center">
          <Card
            icon={<KindIcon kind={s.kind} />}
            title={s.title || tr(kindInfo(s.kind).label)}
            subtitle={
              s.kind === "condizione"
                ? `${fieldLabel(s.field)} ${tr(OPS.find((o) => o.value === s.op)?.label ?? "")}${s.op === "si" || s.op === "no" ? "" : ` ${s.value}`}`
                : stepSubtitle(s, fieldLabel, nameOf)
            }
            detail={s.kind === "modulo" ? s.fields.map((f) => f.label + (f.required ? " *" : "")).join(", ") : s.kind === "notifica" ? s.subject : undefined}
            mark={marks.get(s.id)}
          />
          {s.kind === "condizione" && (
            <>
              <div className="h-3 w-px bg-[#c9d0db]" />
              <div className="flex items-stretch">
                {(["yes", "no"] as const).map((b, i) => (
                  <div key={b} className="relative flex min-w-[280px] flex-col items-center px-3">
                    <span className={`absolute top-0 h-px w-1/2 bg-[#c9d0db] ${i === 0 ? "right-0" : "left-0"}`} />
                    <span className={`absolute bottom-0 h-px w-1/2 bg-[#c9d0db] ${i === 0 ? "right-0" : "left-0"}`} />
                    <div className="h-3 w-px bg-[#c9d0db]" />
                    <span className="rounded-full border border-line bg-white px-2 py-0.5 text-[10.5px] font-bold text-muted">{b === "yes" ? tr("Sì") : tr("No")}</span>
                    <Line />
                    {s[b].length ? <ReadFlow steps={s[b]} fieldLabel={fieldLabel} nameOf={nameOf} marks={marks} /> : <span className="mb-5 text-[11.5px] text-muted">{tr("Nessun blocco")}</span>}
                    <div className="w-px flex-1 bg-[#c9d0db]" />
                  </div>
                ))}
              </div>
            </>
          )}
          <Line />
        </div>
      ))}
    </>
  );
}
