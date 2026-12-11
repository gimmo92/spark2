import { maskNames } from "../ask/model";
import { usedVariables, type LetterVariable } from "./data";

/** Reading an uploaded letter (Word, PDF, image, text) to turn it into a template: file side and cleaning of the model's answer. */

/** Vercel refuses bodies over 4.5 MB; base64 adds a third. */
export const IMPORT_MAX = 3 * 1024 * 1024;
export const IMPORT_TEXT_MAX = 60_000;
export const IMPORT_TYPES = ".docx,.pdf,.png,.jpg,.jpeg,.webp,.txt,.md";
export const IMPORT_KINDS = ["text", "pdf", "image/png", "image/jpeg", "image/webp"] as const;

export interface ImportFile {
  kind: (typeof IMPORT_KINDS)[number];
  /** Text, or base64 for PDF and images. */
  data: string;
}

export interface ImportedLetter {
  name: string;
  category: string;
  body: string;
  /** What HR should check. */
  notes: string[];
}

export function toBase64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const local = (n: Node) => n.nodeName.split(":").pop() ?? "";
const kid = (n: Node | undefined, name: string) => (n ? [...n.childNodes].find((c) => local(c) === name) : undefined);
/** A Word on/off property (`<w:b/>`, off with w:val="0"). */
const on = (props: Node | undefined, name: string) => {
  const p = kid(props, name) as Element | undefined;
  return !!p && !["0", "false", "off"].includes(p.getAttribute("w:val") ?? "");
};
/** Deleted text, and the old-format copy of a text box. */
const SKIP = new Set(["del", "moveFrom", "Fallback"]);

/** Text of a Word document (`word/document.xml`), with bold, italic and bullets in the letters' format; headers and footers are in other files. */
export function wordText(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const inline = (node: Node): { text: string; mark: string }[] => {
    const name = local(node);
    if (SKIP.has(name) || name === "p" || name === "tbl") return [];
    if (name === "r") {
      const props = kid(node, "rPr");
      const mark = on(props, "b") && on(props, "i") ? "***" : on(props, "b") ? "**" : on(props, "i") ? "*" : "";
      const text = [...node.childNodes].map((c) => (local(c) === "t" ? (c.textContent ?? "") : local(c) === "tab" ? "\t" : local(c) === "br" ? "\n" : "")).join("");
      return text ? [{ text, mark }] : [];
    }
    return [...node.childNodes].flatMap(inline);
  };
  const paragraph = (p: Node) => {
    const runs: { text: string; mark: string }[] = [];
    for (const r of [...p.childNodes].flatMap(inline)) {
      const last = runs.at(-1);
      if (last && last.mark === r.mark) last.text += r.text;
      else runs.push({ ...r });
    }
    const text = runs
      // one line at a time: the format has no styles across lines
      .map(({ text, mark }) => (mark ? text.replace(/[^\n]*\S[^\n]*/g, (l) => l.replace(/^(\s*)([\s\S]*?)(\s*)$/, `$1${mark}$2${mark}$3`)) : text))
      .join("");
    return (kid(kid(p, "pPr"), "numPr") && text.trim() ? "- " : "") + text;
  };
  const blocks = (node: Node): string[] => {
    const name = local(node);
    if (SKIP.has(name)) return [];
    if (name === "p") return [paragraph(node), ...[...node.childNodes].flatMap(nested)];
    if (name === "tr") return [[...node.childNodes].filter((c) => local(c) === "tc").map((c) => blocks(c).join(" ").trim()).join(" | ")];
    return [...node.childNodes].flatMap(blocks);
  };
  // text boxes sit inside a paragraph's runs
  const nested = (node: Node): string[] => {
    const name = local(node);
    if (SKIP.has(name)) return [];
    return name === "p" || name === "tbl" ? blocks(node) : [...node.childNodes].flatMap(nested);
  };
  return blocks(doc)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A file as the route takes it; throws an error code: "type", "size" or "empty". */
export async function readTemplate(f: File): Promise<ImportFile> {
  if (f.size > IMPORT_MAX) throw new Error("size");
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return { kind: "pdf", data: toBase64(await f.arrayBuffer()) };
  const images: Record<string, ImportFile["kind"]> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
  if (images[ext]) return { kind: images[ext], data: toBase64(await f.arrayBuffer()) };
  let text: string;
  if (ext === "docx") {
    const JSZip = (await import("jszip")).default;
    const xml = await JSZip.loadAsync(await f.arrayBuffer()).then(
      (zip) => zip.file("word/document.xml")?.async("string"),
      () => undefined,
    );
    if (!xml) throw new Error("type");
    text = wordText(xml);
  } else if (ext === "txt" || ext === "md") text = (await f.text()).trim();
  else throw new Error("type");
  if (!text) throw new Error("empty");
  if (text.length > IMPORT_TEXT_MAX) throw new Error("size");
  return { kind: "text", data: text };
}

/**
 * The model's text in the letters' format: no headings, at most one empty line between paragraphs,
 * table variables on a line of their own; variables nobody can fill become a visible `[key]`.
 */
export function cleanLetterBody(text: string, variables: Pick<LetterVariable, "key" | "table">[]): { body: string; unknown: string[] } {
  const known = new Map(variables.map((v) => [v.key, v]));
  const unknown = usedVariables(text).filter((k) => !known.has(k));
  const body = text
    .replace(/\r\n?/g, "\n")
    .replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_, k: string) => (!known.has(k) ? `[${k}]` : known.get(k)?.table ? `\n{{${k}}}\n` : `{{${k}}}`))
    .split("\n")
    .map((l) => l.replace(/^#{1,6}\s+/, "").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { body, unknown };
}

/** Masks people's names in a letter ([P1]…), leaving the greeting alone ("Gentile" is also a surname). */
export const maskLetter = (text: string, people: string[], found: string[]) =>
  text
    .split(/(\bGentile\b)/i)
    .map((part) => (/^gentile$/i.test(part) ? part : maskNames(part, people, found)))
    .join("");
