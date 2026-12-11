// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { cleanLetterBody, maskLetter, readTemplate, wordText } from "./importTemplate";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
const doc = (body: string) => `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`;
const r = (t: string, props = "") => `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${t}</w:t></w:r>`;

describe("import of a letter template", () => {
  it("reads Word text with bold, italic, bullets and tables", () => {
    const xml = doc(
      `<w:p>${r("Gentile ")}${r("«Nome» ", "<w:b/>")}${r("Rossi", "<w:b/>")}${r(",", '<w:b w:val="0"/>')}</w:p><w:p/>` +
        `<w:p><w:pPr><w:numPr/></w:pPr>${r("primo", "<w:b/><w:i/>")}</w:p>` +
        `<w:tbl><w:tr><w:tc><w:p>${r("RAL")}</w:p></w:tc><w:tc><w:p>${r("30.000 &amp; più")}</w:p></w:tc></w:tr></w:tbl>` +
        `<w:p><w:del><w:r><w:delText>via</w:delText></w:r></w:del><w:r><w:instrText>MERGEFIELD x</w:instrText></w:r>${r("fine", "<w:i/>")}</w:p>`,
    );
    expect(wordText(xml)).toBe("Gentile **«Nome» Rossi**,\n\n- ***primo***\nRAL | 30.000 & più\n*fine*");
  });

  it("reads a text box once", () => {
    const box = `<w:txbxContent><w:p>${r("Riquadro")}</w:p></w:txbxContent>`;
    expect(wordText(doc(`<w:p>${r("Sopra")}<w:r><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback>${box}</mc:Fallback></mc:AlternateContent></w:r></w:p>`))).toBe("Sopra\nRiquadro");
  });

  it("opens text files and refuses what it can't read", async () => {
    expect(await readTemplate(new File([" Ciao "], "a.txt"))).toEqual({ kind: "text", data: "Ciao" });
    await expect(readTemplate(new File(["x"], "a.doc"))).rejects.toThrow("type");
    await expect(readTemplate(new File(["x"], "a.docx"))).rejects.toThrow("type");
    await expect(readTemplate(new File([" "], "a.txt"))).rejects.toThrow("empty");
  });

  it("cleans the answer: unknown variables become visible, tables on their own line", () => {
    const { body, unknown } = cleanLetterBody("# Oggetto\n\n\n\nGentile {{ nome }}, {{importo}}\nEcco: {{obiettivi}}\nfine", [{ key: "nome" }, { key: "obiettivi", table: true }]);
    expect(body).toBe("Oggetto\n\nGentile {{nome}}, [importo]\nEcco:\n{{obiettivi}}\n\nfine");
    expect(unknown).toEqual(["importo"]);
  });

  it("masks names but not the greeting", () => {
    expect(maskLetter("Gentile Mario Rossi,\nsaluti", ["Mario Rossi", "Anna Gentile"], [])).toBe("Gentile [P1],\nsaluti");
  });
});
