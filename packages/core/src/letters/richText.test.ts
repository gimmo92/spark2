// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { LetterVariable } from "./data";
import { bodyToHtml, htmlToBody } from "./richText";
import { runsOf } from "./pdf";

const vars = [
  { key: "nome_completo", label: "Nome completo", group: "Persona" },
  { key: "obiettivi", label: "Tabella obiettivi", group: "MBO", table: true },
] as LetterVariable[];

const roundTrip = (body: string) => {
  const el = document.createElement("div");
  el.innerHTML = bodyToHtml(body, vars);
  return htmlToBody(el);
};

describe("letter body <-> editor", () => {
  it("keeps text, paragraphs, styles, bullets and variables", () => {
    const body = ["{{data}}", "", "Gentile **{{nome_completo}}**,", "", "con *piacere* le ***comunichiamo***:", "- primo punto", "- secondo **punto**", "", "{{obiettivi}}", "", "Cordiali saluti"].join("\n");
    expect(roundTrip(body)).toBe(body);
  });

  it("reads what the browser writes (divs, br, b / i, lists)", () => {
    const el = document.createElement("div");
    el.innerHTML = 'Ciao <b>Mario</b><div><br></div><div>riga <i>due</i><br>riga tre</div><ul><li>uno</li><li><strong>due</strong></li></ul><div contenteditable="false" data-var="obiettivi">Tabella</div>';
    expect(htmlToBody(el)).toBe(["Ciao **Mario**", "", "riga *due*", "riga tre", "- uno", "- **due**", "{{obiettivi}}"].join("\n"));
  });

  it("keeps spaces outside the markers", () => {
    const el = document.createElement("div");
    el.innerHTML = "<div>a<b> grassetto </b>b</div>";
    expect(htmlToBody(el)).toBe("a **grassetto** b");
  });
});

describe("PDF runs", () => {
  it("bold, italic, both", () => {
    expect(runsOf("a **b** *c* ***d***")).toEqual([
      { text: "a ", bold: false, italic: false },
      { text: "b", bold: true, italic: false },
      { text: " ", bold: false, italic: false },
      { text: "c", bold: false, italic: true },
      { text: " ", bold: false, italic: false },
      { text: "d", bold: true, italic: true },
    ]);
  });
});
