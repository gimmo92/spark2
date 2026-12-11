import { canon } from "./assistant";
import { VERSIONS_KEPT, type WorkflowDef, type WfDraft, type WfVersion } from "./model";

/**
 * Draft → approval → active. Saving never touches what people can start: an active workflow keeps its
 * edits in `draft` until somebody with "workflow.approve" approves them.
 */

/** What an approval makes active. Every key is listed: an emptied one must overwrite the active value. */
export const contentOf = (d: WfDraft): WfDraft => ({ name: d.name, description: d.description, aboutPerson: d.aboutPerson, starters: d.starters, steps: d.steps, triggers: d.triggers });

const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

/** The workflow with its draft in place of the active content (what the editor shows). */
export const workingDef = (d: WorkflowDef): WorkflowDef => (d.draft ? { ...d, ...contentOf(d.draft) } : d);

/** Anything still to send to approval? */
export const hasDraft = (d: WorkflowDef) => d.status !== "pubblicato" || !!d.draft;

/** Saves edits as a draft; a pending approval is withdrawn. Edits equal to the active content leave no draft. */
export function saveDraft(d: WorkflowDef, content: WfDraft, now: string): WorkflowDef {
  const base = { ...d, updatedAt: now, review: undefined };
  if (d.status !== "pubblicato") return { ...base, ...contentOf(content), draft: undefined };
  return { ...base, draft: same(contentOf(d), contentOf(content)) ? undefined : contentOf(content) };
}

export const discardDraft = (d: WorkflowDef): WorkflowDef => ({ ...d, draft: undefined, review: undefined, returned: undefined });

/** "Manda in approvazione" (an archived workflow goes back to draft). */
export const sendForApproval = (d: WorkflowDef, by: string | undefined, now: string): WorkflowDef => ({
  ...d,
  ...(d.status === "archiviato" && { status: "bozza" as const }),
  review: { at: now, ...(by && { by }) },
  returned: undefined,
});

/** Sent back to who edited it, still a draft. */
export const sendBack = (d: WorkflowDef, by: string | undefined, note: string, now: string): WorkflowDef => ({
  ...d,
  review: undefined,
  returned: { at: now, ...(by && { by }), ...(note.trim() && { note: note.trim() }) },
});

/** Approved: the draft becomes the active workflow (and a version of it is kept). */
export function approve(d: WorkflowDef, by: string | undefined, now: string): WorkflowDef {
  const content = contentOf(workingDef(d));
  const author = d.review?.by ?? by;
  const version: WfVersion = {
    at: now,
    ...(author && { by: author }),
    ...(by && { approvedBy: by }),
    name: content.name,
    ...(content.description && { description: content.description }),
    aboutPerson: content.aboutPerson,
    starters: content.starters,
    steps: content.steps,
  };
  return { ...d, ...content, status: "pubblicato", draft: undefined, review: undefined, returned: undefined, updatedAt: now, publishedAt: now, versions: [version, ...(d.versions ?? [])].slice(0, VERSIONS_KEPT) };
}

/** Server rule: without "workflow.approve" a save can't make a workflow active nor change an active one. */
export function keepsActive(before: WorkflowDef | undefined, after: WorkflowDef | undefined) {
  if (!after || after.status !== "pubblicato") return true;
  if (before?.status !== "pubblicato") return false;
  return same(contentOf(before), contentOf(after)) && same(before.versions ?? [], after.versions ?? []);
}
