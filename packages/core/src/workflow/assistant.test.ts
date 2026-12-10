import { describe, expect, it } from "vitest";
import { changes, fromFlat, toFlat, type FlatBlock, type FlatWorkflow } from "./assistant";
import { allSteps, validate } from "./model";
import { WF_TEMPLATES } from "./templates";

const block = (p: Partial<FlatBlock> & Pick<FlatBlock, "id" | "tipo">): FlatBlock => ({
  titolo: p.tipo,
  dentro: null,
  ramo: null,
  ruolo: null,
  giorni_per_completare: null,
  descrizione: null,
  campi: [],
  se_respinto: null,
  condizione_campo: null,
  condizione_operatore: null,
  condizione_valore: null,
  attesa_modo: null,
  attesa_giorni: null,
  attesa_campo: null,
  destinatari: [],
  oggetto: null,
  testo: null,
  modello_lettera: null,
  ...p,
});

describe("workflow assistant: flat shape", () => {
  it("round-trips every template unchanged", () => {
    for (const t of WF_TEMPLATES) {
      const w = t.build();
      const back = fromFlat(toFlat(w), w);
      const c = changes(w, back);
      expect([c.marks.size, c.removed, back.steps.length]).toEqual([0, 0, w.steps.length]);
    }
  });

  it("builds branches, keeps field references and fills missing ids", () => {
    const flat: FlatWorkflow = {
      nome: "Richiesta",
      descrizione: "",
      riguarda_persona: true,
      chi_avvia: ["dipendente"],
      blocchi: [
        block({ id: "m", tipo: "modulo", ruolo: "richiedente", campi: [{ id: "f_importo", etichetta: "Importo", tipo: "importo", obbligatorio: true, opzioni: [] }] }),
        block({ id: "c", tipo: "condizione", condizione_campo: "f_importo", condizione_operatore: "gt", condizione_valore: "5000" }),
        block({ id: "a", tipo: "approvazione", ruolo: "hr", dentro: "c", ramo: "si", se_respinto: "fine" }),
        block({ id: "", tipo: "notifica", destinatari: ["persona"], oggetto: "Esito", testo: "Ciao {persona}" }),
      ],
    };
    const w = fromFlat(flat);
    expect(w.steps.map((s) => s.kind)).toEqual(["modulo", "condizione", "notifica"]);
    const cond = w.steps[1];
    expect(cond.kind === "condizione" && cond.yes.map((s) => s.id)).toEqual(["a"]);
    expect(cond.kind === "condizione" && cond.field).toBe("f_importo");
    expect(w.steps[2].id).toBeTruthy();
    expect(validate(w)).toEqual([]);
  });

  it("keeps a person picked by hand only where it was, else gives the task to HR", () => {
    const before = { name: "x", aboutPerson: false, starters: ["hr" as const], steps: [{ id: "a", kind: "approvazione" as const, title: "A", role: "utente" as const, userId: "u1", onReject: "fine" as const }] };
    const w = fromFlat({ ...toFlat(before), blocchi: [...toFlat(before).blocchi, block({ id: "b", tipo: "approvazione", ruolo: "utente", se_respinto: "fine" })] }, before);
    const [a, b] = allSteps(w.steps);
    expect(a.kind === "approvazione" && a.userId).toBe("u1");
    expect(b.kind === "approvazione" && b.role).toBe("hr");
  });

  it("breaks a cycle of conditions instead of losing blocks", () => {
    const w = fromFlat({
      nome: "x",
      descrizione: "",
      riguarda_persona: false,
      chi_avvia: [],
      blocchi: [block({ id: "a", tipo: "condizione", dentro: "b", ramo: "si" }), block({ id: "b", tipo: "condizione", dentro: "a", ramo: "si" })],
    });
    expect(allSteps(w.steps).length).toBe(2);
    expect(w.starters).toEqual(["hr"]);
  });

  it("marks new, changed and removed blocks", () => {
    const w = WF_TEMPLATES[0].build();
    const flat = toFlat(w);
    flat.blocchi[0].titolo = "Altro titolo";
    flat.blocchi.splice(1, 1);
    flat.blocchi.push(block({ id: "nuovo", tipo: "gestionale", ruolo: "hr" }));
    const c = changes(w, fromFlat(flat, w));
    expect(c.marks.get(w.steps[0].id)).toBe("modificato");
    expect(c.marks.get("nuovo")).toBe("nuovo");
    expect(c.removed).toBeGreaterThan(0);
  });
});
