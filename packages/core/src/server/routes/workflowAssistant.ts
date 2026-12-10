import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaContentBlockParam, BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireCaller, type Caller, type CallerConfig } from "../caller";
import { getSupabaseAdmin } from "../../supabase/admin";
import { AI_MODEL, Anthropic, aiConfigured, claude, throttled } from "../ai";
import { logActivity } from "../activity";
import type { LetterTemplate } from "../../letters/data";
import type { SparkConfig } from "../../config";
import { FIELD_TYPES, OPS, PERSON_ATTRS, ROLES, STARTERS, STEP_KINDS, allSteps, validate, wfId } from "../../workflow/model";
import {
  CHAT_FILE_MAX,
  CHAT_FILES_PER_CHAT,
  FIELD_VALUES,
  KIND_VALUES,
  OP_VALUES,
  ROLE_VALUES,
  STARTER_VALUES,
  WF_CHATS,
  WF_CHAT_FILES,
  fromFlat,
  toFlat,
  type ChatFile,
  type ChatFileMeta,
  type ChatMessage,
  type WfContent,
  type WorkflowChat,
} from "../../workflow/assistant";

type Db = ReturnType<typeof getSupabaseAdmin>;
const tenantCol = (tenant?: string) => (tenant === undefined ? {} : { tenant });
const conflict = (tenant?: string) => (tenant === undefined ? "collection,id" : "tenant,collection,id");

function rows(db: Db, caller: Caller, collection: string) {
  let q = db.from("app_data").select("id, data").eq("collection", collection);
  if (caller.tenant !== undefined) q = q.eq("tenant", caller.tenant);
  return q;
}

async function readChat(db: Db, caller: Caller, workflowId: string): Promise<WorkflowChat | null> {
  const { data, error } = await rows(db, caller, WF_CHATS).eq("id", workflowId).limit(1);
  if (error) throw new Error(error.message);
  return (data?.[0]?.data as WorkflowChat | undefined) ?? null;
}

async function write(db: Db, caller: Caller, collection: string, docs: { id: string }[]) {
  if (!docs.length) return;
  const now = new Date().toISOString();
  const { error } = await db
    .from("app_data")
    .upsert(docs.map((d) => ({ collection, id: d.id, data: d, updated_at: now, updated_by: caller.email, ...tenantCol(caller.tenant) })), { onConflict: conflict(caller.tenant) });
  if (error) throw new Error(error.message);
}

// ----- the model's answer -----

const Field = z.object({
  id: z.string(),
  etichetta: z.string(),
  tipo: z.enum(FIELD_VALUES),
  obbligatorio: z.boolean(),
  opzioni: z.array(z.string()),
  opzioni_da: z.enum(["team", "societa"]).nullable(),
  precompila: z.string().nullable(),
  formula: z.string().nullable(),
  colonne: z.array(z.object({ etichetta: z.string(), tipo: z.enum(["testo", "numero", "importo", "percentuale", "data", "scelta"]), opzioni: z.array(z.string()) })),
  righe_da_riporti: z.boolean(),
  riservato: z.boolean(),
});

const Block = z.object({
  id: z.string(),
  tipo: z.enum(KIND_VALUES),
  titolo: z.string(),
  dentro: z.string().nullable(),
  ramo: z.enum(["si", "no"]).nullable(),
  ruolo: z.enum(ROLE_VALUES).nullable(),
  giorni_per_completare: z.number().nullable(),
  descrizione: z.string().nullable(),
  campi: z.array(Field),
  ruoli_aggiuntivi: z.array(z.enum(ROLE_VALUES)),
  consenso: z.enum(["uno", "tutti"]).nullable(),
  escalation_giorni: z.number().nullable(),
  escalation_verso: z.enum(["responsabile", "hr", "approva"]).nullable(),
  se_respinto: z.enum(["fine", "indietro", "passo"]).nullable(),
  torna_a: z.string().nullable(),
  campi_da_modificare: z.array(z.string()),
  condizione_campo: z.string().nullable(),
  condizione_operatore: z.enum(OP_VALUES).nullable(),
  condizione_valore: z.string().nullable(),
  condizioni_extra: z.array(z.object({ campo: z.string(), operatore: z.enum(OP_VALUES), valore: z.string() })),
  corrispondenza: z.enum(["tutte", "una"]).nullable(),
  attesa_modo: z.enum(["giorni", "data"]).nullable(),
  attesa_giorni: z.number().nullable(),
  attesa_campo: z.string().nullable(),
  destinatari: z.array(z.enum(ROLE_VALUES)),
  oggetto: z.string().nullable(),
  testo: z.string().nullable(),
  modello_lettera: z.string().nullable(),
  url: z.string().nullable(),
  azione: z.string().nullable(),
});

const Answer = z.object({
  risposta: z.string(),
  workflow: z
    .object({
      nome: z.string(),
      descrizione: z.string(),
      riguarda_persona: z.boolean(),
      chi_avvia: z.array(z.enum(STARTER_VALUES)),
      avvii_automatici: z.array(z.object({ tipo: z.enum(["nuovo_utente", "annuale", "data"]), mese: z.number().nullable(), giorno: z.number().nullable(), data: z.string().nullable() })),
      blocchi: z.array(Block),
    })
    .nullable(),
});

const list = <T extends { label: string }>(items: T[], key: (x: T) => string) => items.map((x) => `${key(x)} (${x.label})`).join(", ");

const SYSTEM = `Sei l'assistente di Spark, software HR italiano, per costruire e modificare i workflow HR dell'azienda. L'utente è una persona HR: parla in italiano, in modo semplice e breve, senza termini tecnici (niente JSON, id o nomi di campi tecnici).

Un workflow è una sequenza verticale di blocchi. Tipi di blocco:
- modulo: una persona compila dei campi (tipi: ${list(FIELD_TYPES, (x) => x.value)}). "scelta" ha delle opzioni, oppure opzioni_da = "team" / "societa" (elenco dell'azienda). precompila = dato della persona con cui il campo parte già compilato (${list(PERSON_ATTRS, (x) => x.value)}, oppure "extra:<chiave>" per i campi aggiuntivi dell'utente). "calcolato": formula aritmetica (+ - * / parentesi) sugli altri campi indicati con la loro etichetta tra graffe, es. "{RAL} * (1 + {Aumento %} / 100)". "tabella": colonne (tipi testo, numero, importo, percentuale, data, scelta); righe_da_riporti = true crea una riga per ogni riporto diretto della persona (es. obiettivi assegnati a cascata dal responsabile ai suoi collaboratori). "persona": scelta di un collega. "allegato": un file. riservato = true nasconde il valore alla persona interessata e a chi avvia (es. l'importo di un aumento prima della lettera). campi_da_modificare = id di campi di moduli precedenti mostrati di nuovo e modificabili in questo modulo.
- approvazione: una persona approva o respinge; se_respinto = "fine" (il workflow termina), "indietro" (torna all'ultimo modulo, con i valori già inseriti) o "passo" (torna al blocco torna_a = id di un blocco svolto da una persona, precedente).
- Più persone sullo stesso compito: ruoli_aggiuntivi (oltre a ruolo); per le approvazioni consenso = "uno" (basta una) o "tutti" (devono approvare tutti). Escalation: escalation_giorni = dopo quanti giorni il compito ancora aperto passa anche al responsabile di chi lo deve fare ("responsabile"), a HR ("hr") o viene approvato in automatico ("approva", solo approvazioni).
- condizione: confronta un campo di un modulo PRECEDENTE (condizione_campo = id del campo) oppure un dato della persona interessata (condizione_campo = "p:<dato>", dati: ${list(PERSON_ATTRS, (x) => x.value)}, o "p:extra:<chiave>") con un valore (operatori: ${list(OPS, (x) => x.value)}; "si"/"no" per i campi sì/no, senza valore). condizioni_extra aggiunge altri confronti, combinati con corrispondenza = "tutte" (E) o "una" (O). I blocchi del ramo Sì e del ramo No hanno dentro = id della condizione e ramo = "si" / "no"; dopo i rami il flusso continua con i blocchi successivi. Per più di due strade metti una condizione nel ramo No di un'altra.
- scadenza: attesa di N giorni (attesa_modo "giorni") o fino alla data di un campo data di un modulo precedente (attesa_modo "data", attesa_campo); poi il flusso va avanti da solo.
- notifica: email automatica ai destinatari; nell'oggetto e nel testo puoi usare {persona} {richiedente} {workflow} {azienda} e {Etichetta del campo}.
- lettera: una persona genera una lettera da un modello di Gestione Lettere (modello_lettera = id del modello).
- gestionale: un compito HR "aggiorna il gestionale paghe" (le integrazioni con i gestionali si configurano per ogni cliente); descrizione = cosa aggiornare.
- webhook: invia automaticamente i dati del workflow a un sistema dell'azienda (url = indirizzo https indicato dall'utente; non inventarlo, chiedilo).
- azione: un'azione automatica di un modulo di Spark (azione = "<modulo>:<azione>", solo tra quelle disponibili elencate nella richiesta).

Ruoli di chi svolge un blocco (modulo, approvazione, lettera, gestionale) e destinatari delle notifiche: ${list(ROLES, (x) => x.value)}. "persona" vale solo se il workflow riguarda una persona (riguarda_persona = true). Non usare "utente" (una persona specifica scelta a mano) a meno che il blocco lo avesse già. giorni_per_completare = giorni per completare il compito (facoltativo).
Chi può avviare il workflow (chi_avvia): ${list(STARTERS, (x) => x.value)}. avvii_automatici: "nuovo_utente" (parte per ogni persona aggiunta in Spark, es. onboarding), "annuale" (ogni anno il giorno/mese indicato, per tutti), "data" (una volta, alla data AAAA-MM-GG); i filtri su società / team / ruolo si impostano nell'editor.

Come lavorare:
- Ricevi il workflow attuale e la richiesta, eventualmente con documenti (procedure, policy, moduli): usali per costruire o correggere il workflow.
- Se la richiesta cambia il workflow, restituisci in "workflow" la versione COMPLETA aggiornata (tutti i blocchi in ordine, anche quelli non toccati). Mantieni gli id dei blocchi e dei campi esistenti; per quelli nuovi usa id brevi nuovi (es. "b_approvazione_hr", "f_importo"). Ogni condizione deve venire dopo il modulo che contiene il suo campo.
- Se la richiesta è solo una domanda o non è chiara, rispondi in "risposta" e lascia "workflow" null; se mancano informazioni importanti chiedile (al massimo 2 domande), ma se puoi fare un'ipotesi ragionevole procedi e dillo.
- In "risposta" spiega in 1-4 frasi cosa hai cambiato e perché, o rispondi alla domanda. Le modifiche non sono salvate finché l'utente non le applica.
- Non inventare dati di persone; non mettere nomi di persone nei blocchi.
- Tipi di blocco ammessi: ${STEP_KINDS.map((k) => k.kind).join(", ")}.`;

/** Content blocks of a stored file for the model. */
function fileBlock(f: ChatFile): BetaContentBlockParam | null {
  if (f.kind === "pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data }, title: f.name };
  if (f.kind === "text") return { type: "document", source: { type: "text", media_type: "text/plain", data: f.data || "(vuoto)" }, title: f.name };
  if (f.kind === "image/png" || f.kind === "image/jpeg" || f.kind === "image/webp") return { type: "image", source: { type: "base64", media_type: f.kind, data: f.data } };
  return null;
}

function cleanUpload(v: unknown): Omit<ChatFile, "chatId" | "id"> | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.trim().slice(0, 160) : "";
  const kind = typeof o.kind === "string" ? o.kind : "";
  const data = typeof o.data === "string" ? o.data : "";
  if (!name || !data || !["pdf", "text", "image/png", "image/jpeg", "image/webp"].includes(kind)) return null;
  const size = kind === "text" ? data.length : Math.floor((data.length * 3) / 4);
  if (size > CHAT_FILE_MAX) return null;
  return { name, kind, data, size };
}

/** The workflow the browser shows (context only: what the model proposes is cleaned again). */
function cleanContent(v: unknown): WfContent | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.steps) || !Array.isArray(o.starters)) return null;
  return {
    name: typeof o.name === "string" ? o.name : "",
    description: typeof o.description === "string" ? o.description : undefined,
    aboutPerson: !!o.aboutPerson,
    starters: o.starters as WfContent["starters"],
    steps: o.steps as WfContent["steps"],
  };
}

const assistantText = (m: ChatMessage) =>
  m.text + (m.proposal ? `\n\n[Ho proposto una nuova versione del workflow: ${m.outcome === "applicata" ? "l'utente l'ha applicata" : m.outcome === "scartata" ? "l'utente l'ha scartata" : "non ancora applicata"}.]` : "");

/**
 * /api/workflow/assistant (module "workflow", permission "workflow.manage"): the chat that edits a
 * workflow in natural language. History and documents are kept per workflow in server-only
 * collections; the model only proposes a version, the user applies it in the browser.
 * GET `?workflowId=` → `{ chat }`;
 * POST `{ message: { workflowId, text, files?, current } }` → `{ chat }` with the answer;
 * POST `{ outcome: { workflowId, messageId, outcome } }` / `{ clear: { workflowId } }`.
 */
export function createWorkflowAssistantRoute(config: CallerConfig & Pick<SparkConfig, "userFields">) {
  async function guard() {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("workflow") || !caller.can(caller.person, "workflow.manage")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    return caller;
  }

  async function GET(request: NextRequest) {
    const caller = await guard();
    if (caller instanceof NextResponse) return caller;
    const workflowId = request.nextUrl.searchParams.get("workflowId") ?? "";
    if (!workflowId) return NextResponse.json({ error: "input" }, { status: 400 });
    try {
      return NextResponse.json({ chat: await readChat(getSupabaseAdmin(), caller, workflowId), ai: aiConfigured() });
    } catch (e) {
      console.error("workflow chat read", e);
      return NextResponse.json({ error: "db" }, { status: 500 });
    }
  }

  async function POST(request: NextRequest) {
    const caller = await guard();
    if (caller instanceof NextResponse) return caller;
    if (caller.impersonating) return NextResponse.json({ error: "readonly" }, { status: 403 });
    const body = (await request.json().catch(() => null)) as {
      message?: { workflowId?: string; text?: string; files?: unknown[]; current?: unknown };
      outcome?: { workflowId?: string; messageId?: string; outcome?: string };
      clear?: { workflowId?: string };
    } | null;
    const db = getSupabaseAdmin();

    try {
      if (body?.clear?.workflowId) {
        const id = body.clear.workflowId;
        for (const [collection, match] of [[WF_CHATS, id], [WF_CHAT_FILES, `${id}:%`]] as const) {
          let q = db.from("app_data").delete().eq("collection", collection).like("id", match);
          if (caller.tenant !== undefined) q = q.eq("tenant", caller.tenant);
          const { error } = await q;
          if (error) throw new Error(error.message);
        }
        return NextResponse.json({ chat: null });
      }

      if (body?.outcome?.workflowId && body.outcome.messageId) {
        const { workflowId, messageId, outcome } = body.outcome;
        const chat = await readChat(db, caller, workflowId);
        if (!chat) return NextResponse.json({ error: "not_found" }, { status: 404 });
        if (outcome !== "applicata" && outcome !== "scartata") return NextResponse.json({ error: "input" }, { status: 400 });
        const next: WorkflowChat = { ...chat, messages: chat.messages.map((m) => (m.id === messageId ? { ...m, outcome } : m)), updatedAt: new Date().toISOString() };
        await write(db, caller, WF_CHATS, [next]);
        return NextResponse.json({ chat: next });
      }

      const msg = body?.message;
      const workflowId = typeof msg?.workflowId === "string" ? msg.workflowId : "";
      const text = typeof msg?.text === "string" ? msg.text.trim().slice(0, 8000) : "";
      const current = cleanContent(msg?.current);
      const uploads = (Array.isArray(msg?.files) ? msg.files : []).map(cleanUpload);
      if (!workflowId || !current || (!text && !uploads.length)) return NextResponse.json({ error: "input" }, { status: 400 });
      if (uploads.some((u) => !u)) return NextResponse.json({ error: "file" }, { status: 400 });
      if (!aiConfigured()) return NextResponse.json({ error: "ai_config" }, { status: 503 });
      if (throttled(`wfchat:${caller.tenant ?? ""}`, 40)) return NextResponse.json({ error: "rate" }, { status: 429 });

      const chat: WorkflowChat = (await readChat(db, caller, workflowId)) ?? { id: workflowId, workflowId, messages: [], files: [], updatedAt: "" };
      if (chat.files.length + uploads.length > CHAT_FILES_PER_CHAT) return NextResponse.json({ error: "files" }, { status: 400 });

      // files of the conversation (earlier messages) + the new ones
      const ids = chat.files.map((f) => `${workflowId}:${f.id}`);
      const stored = new Map<string, ChatFile>();
      if (ids.length) {
        const { data, error } = await rows(db, caller, WF_CHAT_FILES).in("id", ids);
        if (error) throw new Error(error.message);
        for (const r of data ?? []) {
          const fileId = String(r.id).slice(workflowId.length + 1);
          stored.set(fileId, { ...(r.data as ChatFile), id: fileId });
        }
      }
      const added: ChatFile[] = uploads.map((u) => ({ ...u!, id: wfId("file"), chatId: workflowId }));
      for (const f of added) stored.set(f.id, f);

      const now = new Date().toISOString();
      const userMsg: ChatMessage = { id: wfId("m"), role: "user", text, at: now, by: caller.person?.id, ...(added.length && { files: added.map(({ id, name, kind, size }) => ({ id, name, kind, size })) }) };

      // letters the workflow may use (names only)
      const { data: letterRows } = await rows(db, caller, "letters").limit(200);
      const letters = (letterRows ?? []).map((r) => r.data as LetterTemplate).filter((l) => l?.id && l.name);

      const history = chat.messages.slice(-40);
      const toBlocks = (m: ChatMessage): BetaContentBlockParam[] => [
        ...(m.files ?? []).flatMap((f) => {
          const file = stored.get(f.id);
          const block = file && fileBlock(file);
          return block ? [{ type: "text" as const, text: `Documento allegato: ${f.name}` }, block] : [];
        }),
        { type: "text", text: m.role === "user" ? m.text || "(documenti allegati)" : assistantText(m) },
      ];
      const messages: BetaMessageParam[] = history.map((m) => ({ role: m.role, content: toBlocks(m) }));
      // cache the conversation so far (documents included)
      const last = messages.at(-1);
      if (last && Array.isArray(last.content) && last.content.length) {
        const b = last.content[last.content.length - 1] as BetaContentBlockParam & { cache_control?: { type: "ephemeral" } };
        b.cache_control = { type: "ephemeral" };
      }
      const actions = config.modules
        .filter((m) => caller.modules.includes(m.id))
        .flatMap((m) => (m.workflow?.actions ?? []).map((a) => ({ key: `${m.id}:${a.id}`, label: a.label, description: a.description })));
      const userFields = config.userFields ?? [];
      const titles = new Map(allSteps(current.steps).map((s) => [s.id, s.title]));
      const issues = validate(current).map((i) => i.message.replace("{0}", titles.get(i.stepId ?? "") ?? ""));
      messages.push({
        role: "user",
        content: [
          ...toBlocks({ ...userMsg, text: "" }).slice(0, -1),
          {
            type: "text",
            text: [
              `Workflow attuale:\n${JSON.stringify(toFlat(current))}`,
              `Modelli di lettera disponibili: ${letters.length ? letters.map((l) => `${l.id} = "${l.name}"`).join("; ") : "nessuno"}`,
              `Azioni dei moduli disponibili: ${actions.length ? actions.map((a) => `${a.key} = "${a.label}" (${a.description})`).join("; ") : "nessuna"}`,
              userFields.length ? `Campi aggiuntivi degli utenti (precompila / condizioni con extra:<chiave>): ${userFields.map((f) => `${f.key} = "${f.label}"`).join("; ")}` : "",
              issues.length ? `Problemi che oggi impediscono la pubblicazione: ${issues.join("; ")}` : "",
              `Richiesta dell'utente: ${text || "(vedi i documenti allegati)"}`,
            ]
              .filter(Boolean)
              .join("\n\n"),
          },
        ],
      });

      // streamed: a whole workflow can be a long answer (non-streamed calls are capped by the SDK)
      const message = await claude()
        .beta.messages.stream({
        model: AI_MODEL,
        max_tokens: 32000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: betaZodOutputFormat(Answer) },
        system: SYSTEM,
        messages,
        })
        .finalMessage();
      if (message.stop_reason === "refusal" || !message.parsed_output) throw new Error(`no_output:${message.stop_reason}`);
      const out = message.parsed_output;
      const proposal = out.workflow ? fromFlat(out.workflow, current, new Set(letters.map((l) => l.id)), new Set(actions.map((a) => a.key))) : undefined;
      const reply: ChatMessage = {
        id: wfId("m"),
        role: "assistant",
        text: out.risposta.trim().slice(0, 4000) || "Fatto.",
        at: new Date().toISOString(),
        ...(proposal && { proposal }),
      };
      const fileMetas: ChatFileMeta[] = added.map(({ id, name, kind, size }) => ({ id, name, kind, size }));
      const next: WorkflowChat = { ...chat, messages: [...chat.messages, userMsg, reply], files: [...chat.files, ...fileMetas], updatedAt: reply.at };
      await write(db, caller, WF_CHAT_FILES, added.map((f) => ({ ...f, id: `${workflowId}:${f.id}` })));
      await write(db, caller, WF_CHATS, [next]);
      logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "ai:workflow-assistant", detail: proposal ? "proposta" : "risposta" });
      return NextResponse.json({ chat: next });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "rate" }, { status: 429 });
      console.error("workflow assistant failed", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
      return NextResponse.json({ error: "ai" }, { status: 502 });
    }
  }

  return { GET, POST };
}
