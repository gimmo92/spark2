"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Bold, Italic, List } from "lucide-react";
import { Tooltip } from "../ui/ui";
import { tr } from "../i18n/i18n";
import type { LetterVariable } from "./data";
import { bodyToHtml, chip, htmlToBody } from "./richText";

/** WYSIWYG editor of a letter body (format in `richText.ts`): variables as chips, written back on every edit. */
export type RichBodyHandle = { insertVariable: (v: LetterVariable) => void };

export const RichBody = forwardRef<RichBodyHandle, { value: string; variables: LetterVariable[]; onChange: (body: string) => void }>(function RichBody(
  { value, variables, onChange },
  ref,
) {
  const el = useRef<HTMLDivElement>(null);
  const range = useRef<Range | null>(null);
  const initial = useRef({ value, variables });

  // the DOM is the editor's state: filled once (the parent remounts it per template)
  useEffect(() => {
    if (el.current) el.current.innerHTML = bodyToHtml(initial.current.value, initial.current.variables);
  }, []);

  useEffect(() => {
    const keep = () => {
      const sel = document.getSelection();
      if (sel?.rangeCount && el.current?.contains(sel.anchorNode)) range.current = sel.getRangeAt(0).cloneRange();
    };
    document.addEventListener("selectionchange", keep);
    return () => document.removeEventListener("selectionchange", keep);
  }, []);

  const sync = () => {
    if (el.current) onChange(htmlToBody(el.current));
  };
  const exec = (cmd: string, arg?: string) => {
    el.current?.focus();
    const sel = document.getSelection();
    if (range.current && sel) {
      sel.removeAllRanges();
      sel.addRange(range.current);
    }
    document.execCommand(cmd, false, arg);
    sync();
  };

  useImperativeHandle(ref, () => ({
    insertVariable: (v) => {
      const labels = new Map(variables.map((x) => [x.key, x]));
      if (!range.current && el.current) {
        // no cursor yet: at the end
        const r = document.createRange();
        r.selectNodeContents(el.current);
        r.collapse(false);
        range.current = r;
      }
      exec("insertHTML", v.table ? `${chip(v.key, labels, true)}<div><br></div>` : `${chip(v.key, labels)}&nbsp;`);
    },
  }));

  const tools = [
    { label: "Grassetto", icon: Bold, cmd: "bold" },
    { label: "Corsivo", icon: Italic, cmd: "italic" },
    { label: "Elenco puntato", icon: List, cmd: "insertUnorderedList" },
  ];

  return (
    <div className="overflow-hidden rounded-lg border border-[#dfe3ea] bg-white focus-within:border-brand">
      <div className="flex items-center gap-0.5 border-b border-[#eef0f4] bg-canvas px-1.5 py-1">
        {tools.map((t) => (
          <Tooltip key={t.cmd} label={tr(t.label)}>
            <button
              type="button"
              aria-label={tr(t.label)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec(t.cmd)}
              className="grid h-7 w-7 place-items-center rounded-md text-[#3f4757] hover:bg-white hover:text-brand"
            >
              <t.icon className="h-3.5 w-3.5" strokeWidth={2.5} />
            </button>
          </Tooltip>
        ))}
      </div>
      <div
        ref={el}
        contentEditable
        suppressContentEditableWarning
        spellCheck
        role="textbox"
        aria-multiline="true"
        aria-label={tr("Testo della lettera")}
        onInput={sync}
        onPaste={(e) => {
          // plain text only: the letter has its own fonts
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        }}
        className="letter-body min-h-[360px] px-4 py-3 text-[13px] leading-relaxed text-ink outline-none [&_ul]:list-disc [&_ul]:pl-5"
        style={{ fontFamily: "Helvetica, Arial, sans-serif" }}
      />
    </div>
  );
});
