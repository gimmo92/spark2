import { tr } from "../i18n/i18n";
import type { LetterVariable } from "./data";

/**
 * Letter body text <-> WYSIWYG editor HTML. The template keeps its text format (what the PDF renderer
 * reads): one line per line, empty line = paragraph gap, `**bold**`, `*italic*`, `***both***`,
 * "- " = bullet, `{{key}}` variables (table variables on a line of their own).
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const VAR = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;
const CHIP = "mx-px inline-block rounded bg-brand-soft px-1 text-[12px] font-semibold text-brand align-baseline";
const CHIP_UNKNOWN = "mx-px inline-block rounded bg-amber-100 px-1 text-[12px] font-semibold text-amber-800 align-baseline";

export function chip(key: string, labels: Map<string, LetterVariable>, block = false) {
  const v = labels.get(key);
  const label = v ? tr(v.label) : `{{${key}}}`;
  const cls = v ? CHIP : CHIP_UNKNOWN;
  return block
    ? `<div contenteditable="false" data-var="${esc(key)}" class="my-1 rounded-md border border-dashed border-brand/40 bg-brand-soft/50 px-2 py-1.5 text-[12px] font-semibold text-brand">${esc(label)}</div>`
    : `<span contenteditable="false" data-var="${esc(key)}" class="${cls}">${esc(label)}</span>`;
}

function inlineHtml(text: string, labels: Map<string, LetterVariable>) {
  const withVars = (s: string) => {
    let out = "";
    let last = 0;
    for (const m of s.matchAll(VAR)) {
      out += esc(s.slice(last, m.index)) + chip(m[1], labels);
      last = (m.index ?? 0) + m[0].length;
    }
    return out + esc(s.slice(last));
  };
  return text
    .split(/(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g)
    .map((part) => {
      if (!part) return "";
      if (part.startsWith("***") && part.endsWith("***") && part.length > 6) return `<b><i>${withVars(part.slice(3, -3))}</i></b>`;
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return `<b>${withVars(part.slice(2, -2))}</b>`;
      if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return `<i>${withVars(part.slice(1, -1))}</i>`;
      return withVars(part);
    })
    .join("");
}

/** Template text → editor HTML. */
export function bodyToHtml(body: string, variables: LetterVariable[]) {
  const labels = new Map(variables.map((v) => [v.key, v]));
  const out: string[] = [];
  let list: string[] = [];
  const closeList = () => {
    if (list.length) out.push(`<ul>${list.join("")}</ul>`);
    list = [];
  };
  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const bullet = /^\s*[-•]\s+/.exec(line);
    if (bullet) {
      list.push(`<li>${inlineHtml(line.slice(bullet[0].length), labels) || "<br>"}</li>`);
      continue;
    }
    closeList();
    const only = line.trim().match(/^\{\{\s*([a-z0-9_]+)\s*\}\}$/i);
    if (only && labels.get(only[1])?.table) out.push(chip(only[1], labels, true));
    else out.push(`<div>${inlineHtml(line, labels) || "<br>"}</div>`);
  }
  closeList();
  return out.join("");
}

type Seg = { text: string; b: boolean; i: boolean };
const BLOCKS = new Set(["DIV", "P", "LI", "UL", "OL", "H1", "H2", "H3", "H4", "BLOCKQUOTE"]);

/** Editor DOM → template text. */
export function htmlToBody(root: HTMLElement) {
  const lines: string[] = [];
  let segs: Seg[] = [];
  let prefix = "";
  const emit = () => {
    // merge runs with the same style, then wrap them in markers (spaces stay outside)
    let out = "";
    const merged: Seg[] = [];
    for (const s of segs) {
      const last = merged[merged.length - 1];
      if (last && last.b === s.b && last.i === s.i) last.text += s.text;
      else merged.push({ ...s });
    }
    for (const s of merged) {
      const mark = s.b && s.i ? "***" : s.b ? "**" : s.i ? "*" : "";
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s.text.replace(/\*/g, "")) ?? ["", "", s.text, ""];
      out += mark && m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : s.text;
    }
    lines.push((prefix + out).replace(/ /g, " ").replace(/\s+$/, ""));
    segs = [];
    prefix = "";
  };
  const hasContent = () => segs.some((s) => s.text.length > 0) || prefix !== "";
  const walk = (node: Node, b: boolean, i: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = (node.textContent ?? "").replace(/\n/g, " ");
      if (t) segs.push({ text: t, b, i });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const key = node.dataset.var;
    if (key) {
      const block = node.tagName === "DIV";
      if (block && hasContent()) emit();
      segs.push({ text: `{{${key}}}`, b, i });
      if (block) emit();
      return;
    }
    if (node.tagName === "BR") {
      emit();
      return;
    }
    const block = BLOCKS.has(node.tagName);
    if (block && hasContent()) emit();
    if (node.tagName === "LI") prefix = "- ";
    const w = node.style.fontWeight;
    const nb = b || node.tagName === "B" || node.tagName === "STRONG" || w === "bold" || Number(w) >= 600;
    const ni = i || node.tagName === "I" || node.tagName === "EM" || node.style.fontStyle === "italic";
    node.childNodes.forEach((c) => walk(c, nb, ni));
    if (block && hasContent()) emit();
  };
  root.childNodes.forEach((c) => walk(c, false, false));
  if (hasContent()) emit();
  return lines.join("\n");
}

