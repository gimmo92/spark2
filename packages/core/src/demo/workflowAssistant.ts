import type { SparkModule } from "../config";
import { allSteps, validate, wfId, type WfField, type WfStep } from "../workflow/model";
import { WF_TEMPLATES, type WfTemplate } from "../workflow/templates";
import type { ChatMessage, WfContent, WorkflowChat } from "../workflow/assistant";
import type { DemoAnswer, DemoRequest } from "./demo";

/**
 * The workflow assistant in demo mode: no AI call. It answers simple requests in the browser:
 * a process like one of the templates → that template; "crea un workflow di/per …" → a request with
 * form, approvals, letter and notification as asked; on an existing workflow it adds an approval,
 * a notification, a letter or a wait, or lists what is missing. Chats live until the page reloads.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const STOP = new Set(["workflow", "processo", "richiesta", "della", "delle", "degli", "dello", "con", "per", "una", "uno", "che", "del", "dei", "alla", "alle", "sulla", "sui", "dal", "dalla", "nuovo", "nuova"]);
const words = (s: string) => norm(s).split(/[^a-z0-9%]+/).filter((w) => w.length >= 4 && !STOP.has(w));
/** Same word, or the same stem (ferie / feriale, formazione / formativo). */
const near = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5));

/** The template the text describes best (name counts more than description), if any. */
export function matchTemplate(text: string, templates: WfTemplate[]): WfTemplate | undefined {
  const asked = words(text);
  if (!asked.length) return undefined;
  let best: { t: WfTemplate; score: number } | undefined;
  for (const t of templates) {
    const name = words(t.name);
    const desc = words(t.description);
    const score = asked.reduce((s, w) => s + (name.some((n) => near(n, w)) ? 3 : desc.some((d) => near(d, w)) ? 1 : 0), 0);
    const covered = name.filter((n) => asked.some((w) => near(n, w))).length;
    // at least one word of the name, or a strong match on the description
    if ((covered > 0 || score >= 3) && (!best || score > best.score)) best = { t, score };
  }
  return best?.t;
}

const field = (label: string, type: WfField["type"], required = true, options?: string[]): WfField => ({ id: wfId("f"), label, type, required, ...(options && { options }) });

/** "Crea un workflow di richiesta ferie con approvazione…" → "Richiesta ferie". */
function nameFrom(text: string): string {
  const m = /(?:workflow|processo|flusso)\s+(?:di|per|del|della|dello|dei|delle|sul|sulla)?\s*(.+?)(?:\s+con\s+|\s+che\s+|\s+dove\s+|\s+in cui\s+|[,.;:]|$)/i.exec(text);
  const raw = (m?.[1] ?? text).trim().replace(/^(?:la|il|lo|le|i|gli|l'|un|una|uno)\s+/i, "");
  const name = raw.slice(0, 60).trim();
  return name ? name[0]!.toUpperCase() + name.slice(1) : "Nuovo workflow";
}

const has = (t: string, ...keys: string[]) => keys.some((k) => t.includes(k));

/** A new workflow built from the words of the request. */
function buildFromText(text: string): WfContent {
  const t = norm(text);
  const name = nameFrom(text);
  const fields: WfField[] = [];
  if (has(t, "ferie", "permess", "assenz", "congedo", "trasfert")) fields.push(field("Dal", "data"), field("Al", "data"));
  if (has(t, "rimbors", "spes", "import", "costo", "budget", "acquist")) fields.push(field("Importo", "importo"));
  if (has(t, "allegat", "document", "ricevut", "giustificativ")) fields.push(field("Allegato", "allegato", false));
  fields.push(field("Motivazione", "testo_lungo"));
  const about = has(t, "onboarding", "assunz", "uscita", "offboarding", "dipendente", "collaborator", "promozion", "aument", "valutazion");
  const steps: WfStep[] = [{ id: wfId(), kind: "modulo", title: "Richiesta", role: "richiedente", fields }];
  const mgr = has(t, "responsabil", "manager", "capo");
  const hr = /\bhr\b/.test(t) || has(t, "risorse umane", "personale");
  if (mgr || (!hr && has(t, "approva"))) steps.push({ id: wfId(), kind: "approvazione", title: "Approvazione del responsabile", role: "responsabile", onReject: "fine", dueDays: 5 });
  if (hr) steps.push({ id: wfId(), kind: "approvazione", title: "Approvazione HR", role: "hr", onReject: "fine", dueDays: 5 });
  if (!mgr && !hr && !has(t, "approva")) steps.push({ id: wfId(), kind: "approvazione", title: "Approvazione del responsabile", role: "responsabile", onReject: "fine", dueDays: 5 });
  if (has(t, "gestional", "paghe", "payroll")) steps.push({ id: wfId(), kind: "gestionale", title: "Aggiorna gestionale", role: "hr", description: "" });
  if (has(t, "lettera")) steps.push({ id: wfId(), kind: "lettera", title: has(t, "benvenut") ? "Lettera di benvenuto" : "Lettera al dipendente", role: "hr" });
  steps.push({ id: wfId(), kind: "notifica", title: "Comunica l'esito", to: [about ? "persona" : "richiedente"], subject: "{workflow}: completato", text: "Ciao, la richiesta {workflow} è stata completata." });
  return { name, description: "", aboutPerson: about, starters: about ? ["hr", "responsabile"] : ["dipendente"], steps, triggers: [] };
}

/** Changes to the workflow open in the editor; undefined = nothing understood. */
function modify(text: string, current: WfContent): { proposal: WfContent; said: string } | undefined {
  const t = norm(text);
  const add: WfStep[] = [];
  const said: string[] = [];
  if (has(t, "approva")) {
    const hr = /\bhr\b/.test(t) || has(t, "risorse umane");
    const amount = /(\d[\d.]*)\s*(?:€|euro)/.exec(t)?.[1]?.replace(/\./g, "");
    const money = allSteps(current.steps).flatMap((s) => (s.kind === "modulo" ? s.fields : [])).find((f) => f.type === "importo");
    const approval: WfStep = { id: wfId(), kind: "approvazione", title: hr ? "Approvazione HR" : "Approvazione del responsabile", role: hr ? "hr" : "responsabile", onReject: "fine", dueDays: 5 };
    if (amount && money) {
      add.push({ id: wfId(), kind: "condizione", title: `${money.label} oltre ${Number(amount).toLocaleString("it-IT")} €?`, field: money.id, op: "gt", value: amount, yes: [approval], no: [] });
      said.push(`una condizione su «${money.label}» oltre ${Number(amount).toLocaleString("it-IT")} € con ${approval.title.toLowerCase()}`);
    } else {
      add.push(approval);
      said.push(`un blocco di ${approval.title.toLowerCase()}`);
    }
  }
  if (has(t, "notific", "avvis", "email", "mail")) {
    const toPerson = current.aboutPerson && !has(t, "richiedente", "chi avvia");
    add.push({ id: wfId(), kind: "notifica", title: "Comunica l'esito", to: [toPerson ? "persona" : "richiedente"], subject: "{workflow}: completato", text: "Ciao, {workflow} è stato completato." });
    said.push(`una notifica ${toPerson ? "alla persona" : "a chi avvia"}`);
  }
  if (has(t, "lettera")) {
    add.push({ id: wfId(), kind: "lettera", title: "Lettera al dipendente", role: "hr" });
    said.push("un blocco lettera (scegli il modello di Gestione Lettere)");
  }
  const days = /(\d+)\s*giorn/.exec(t)?.[1];
  if (has(t, "attend", "aspett", "scadenz") && days) {
    add.push({ id: wfId(), kind: "scadenza", title: `Attesa di ${days} giorni`, mode: "giorni", days: Number(days) });
    said.push(`un'attesa di ${days} giorni`);
  }
  if (has(t, "gestional", "paghe", "payroll")) {
    add.push({ id: wfId(), kind: "gestionale", title: "Aggiorna gestionale", role: "hr", description: "" });
    said.push("l'aggiornamento del gestionale");
  }
  if (!add.length) return undefined;
  // new tasks go before the final notifications
  const steps = [...current.steps];
  let at = steps.length;
  while (at > 0 && steps[at - 1]!.kind === "notifica" && add.some((s) => s.kind !== "notifica")) at--;
  const tasks = add.filter((s) => s.kind !== "notifica");
  const notes = add.filter((s) => s.kind === "notifica");
  steps.splice(at, 0, ...tasks);
  steps.push(...notes);
  return { proposal: { ...current, steps }, said: `Ho aggiunto ${said.join(", ")}.` };
}

/** The demo assistant's answer to one message. */
export function demoAssistantReply(text: string, current: WfContent, templates: WfTemplate[], withFiles = false): { text: string; proposal?: WfContent } {
  const t = norm(text);
  const files = withFiles ? " Nella demo non leggo i documenti allegati: parto dalla tua descrizione." : "";
  if (has(t, "cosa manca", "manca", "e pronto", "posso mandar", "verifica", "controlla")) {
    const issues = validate({ ...current, triggers: current.triggers ?? [] });
    return { text: issues.length ? `Prima di mandarlo in approvazione: ${issues.map((i) => i.message.toLowerCase()).join("; ")}.` : "Non manca nulla: puoi mandarlo in approvazione." };
  }
  const creating = !current.steps.length || has(t, "crea", "nuovo workflow", "costruisci", "rifai");
  if (creating) {
    const tpl = matchTemplate(text, templates);
    if (tpl) {
      const proposal = tpl.build();
      return { text: `Ho preparato «${proposal.name}» con ${allSteps(proposal.steps).length} blocchi: ${tpl.description.charAt(0).toLowerCase()}${tpl.description.slice(1)}. Applicalo nell'editor e adattalo.${files}`, proposal };
    }
    if (words(text).length) {
      const proposal = buildFromText(text);
      const kinds = proposal.steps.map((s) => s.title.toLowerCase()).join(", ");
      return { text: `Ho preparato «${proposal.name}»: ${kinds}. Applicalo nell'editor e adatta campi e ruoli.${files}`, proposal };
    }
  }
  const change = current.steps.length ? modify(text, current) : undefined;
  if (change) return { text: `${change.said} Applica la proposta per vederla nell'editor.${files}`, proposal: change.proposal };
  return {
    text: "Nella demo capisco richieste semplici: descrivi un processo (es. «crea un workflow di richiesta ferie con approvazione del responsabile») oppure chiedi di aggiungere un'approvazione, una notifica, una lettera o un'attesa. Con Spark attivo l'assistente costruisce qualsiasi processo, anche dalla procedura che alleghi.",
  };
}

const chats = new Map<string, WorkflowChat>();

/** /api/workflow/assistant in demo mode. */
export function demoWorkflowAssistant(r: DemoRequest, modules: SparkModule[]): DemoAnswer {
  if (r.method === "GET") return { body: { chat: chats.get(r.params.get("workflowId") ?? "") ?? null, ai: true } };
  const body = r.body as {
    message?: { workflowId: string; text: string; files?: { name: string; kind: string; size: number }[]; current: WfContent };
    outcome?: { workflowId: string; messageId: string; outcome: "applicata" | "scartata" };
    clear?: { workflowId: string };
  };
  if (body.clear) {
    chats.delete(body.clear.workflowId);
    return { body: { chat: null } };
  }
  if (body.outcome) {
    const chat = chats.get(body.outcome.workflowId);
    if (!chat) return { body: { chat: null } };
    const next = { ...chat, messages: chat.messages.map((m) => (m.id === body.outcome!.messageId ? { ...m, outcome: body.outcome!.outcome } : m)) };
    chats.set(chat.id, next);
    return { body: { chat: next } };
  }
  const m = body.message;
  if (!m) return { status: 400, body: { error: "input" } };
  const templates = [...WF_TEMPLATES, ...modules.flatMap((x) => x.workflow?.templates ?? [])];
  const at = new Date().toISOString();
  const files = (m.files ?? []).map((f, i) => ({ id: wfId("file") + i, name: f.name, kind: f.kind, size: f.size }));
  const reply = demoAssistantReply(m.text, m.current, templates, files.length > 0);
  const chat = chats.get(m.workflowId) ?? { id: m.workflowId, workflowId: m.workflowId, messages: [], files: [], updatedAt: "" };
  const user: ChatMessage = { id: wfId("m"), role: "user", text: m.text, at, ...(files.length && { files }) };
  const answer: ChatMessage = { id: wfId("m"), role: "assistant", text: reply.text, at, ...(reply.proposal && { proposal: reply.proposal }) };
  const next: WorkflowChat = { ...chat, messages: [...chat.messages, user, answer], files: [...chat.files, ...files], updatedAt: at };
  chats.set(next.id, next);
  return { body: { chat: next } };
}
