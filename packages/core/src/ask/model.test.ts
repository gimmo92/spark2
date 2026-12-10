import { describe, expect, it } from "vitest";
import { checkQuery, maskNames, runQuery, tableShape, unmask, unmaskQuery, type AskQuery, type AskTable } from "./model";

const table: AskTable = {
  id: "retribuzioni",
  label: "Retribuzioni",
  columns: [
    { key: "persona", label: "Persona", type: "persona" },
    { key: "genere", label: "Genere", type: "categoria" },
    { key: "team", label: "Team", type: "categoria" },
    { key: "ral", label: "RAL", type: "importo" },
    { key: "inizio", label: "Inizio", type: "data" },
  ],
  rows: [
    { persona: "Mario Rossi", genere: "Uomo", team: "Vendite", ral: 40000, inizio: "2026-01-10" },
    { persona: "Anna Bianchi", genere: "Donna", team: "Vendite", ral: 36000, inizio: "2026-01-20" },
    { persona: "Luca Verdi", genere: "Uomo", team: "IT", ral: 50000, inizio: "2026-03-01" },
    { persona: "Sara Neri", genere: "Donna", team: "IT", ral: null, inizio: "2025-12-01" },
  ],
};
const q = (p: Partial<AskQuery>): AskQuery => ({ titolo: "t", tabella: "retribuzioni", filtri: [], gruppo: null, periodo: null, misure: [], colonne: [], ordina: null, verso: "desc", limite: null, vista: "tabella", ...p });
const m = (funzione: AskQuery["misure"][number]["funzione"], campo: string | null = null, filtri: AskQuery["filtri"] = []) => ({ etichetta: funzione, funzione, campo, filtri });

describe("ask my data", () => {
  it("computes one figure, ignoring empty values", () => {
    expect(runQuery(q({ misure: [m("media", "ral")] }), table)).toMatchObject({ view: "numero", rows: [[42000]] });
    expect(runQuery(q({ misure: [m("mediana", "ral")] }), table).rows[0][0]).toBe(40000);
    expect(runQuery(q({ misure: [m("quota", null, [{ campo: "ral", op: "maggiore", valori: ["38000"] }])] }), table).rows[0][0]).toBe(50);
  });

  it("groups, sorts and cuts; dates by month in order", () => {
    const g = runQuery(q({ gruppo: "team", misure: [m("media", "ral")], vista: "barre", limite: 1 }), table);
    expect([g.view, g.rows, g.total]).toEqual(["barre", [["IT", 50000]], 2]);
    const d = runQuery(q({ gruppo: "inizio", periodo: "mese", misure: [m("conta")], vista: "linea" }), table);
    expect([d.view, d.rows]).toEqual(["linea", [["2025-12", 1], ["2026-01", 2], ["2026-03", 1]]]);
  });

  it("gender gap: men's mean against women's, empty without both", () => {
    const r = runQuery(q({ gruppo: "team", misure: [m("divario_genere", "ral")] }), table);
    expect(r.rows).toEqual([["Vendite", 10], ["IT", null]]);
  });

  it("filters: people by any part of the name, accents and case ignored, Italian numbers", () => {
    const names = (filtri: AskQuery["filtri"]) => runQuery(q({ filtri, colonne: ["persona"] }), table).rows.map((r) => r[0]);
    expect(names([{ campo: "persona", op: "uguale", valori: ["rossi mario"] }])).toEqual(["Mario Rossi"]);
    expect(names([{ campo: "team", op: "uguale", valori: ["it"] }])).toEqual(["Luca Verdi", "Sara Neri"]);
    expect(names([{ campo: "ral", op: "maggiore_uguale", valori: ["40.000"] }])).toEqual(["Mario Rossi", "Luca Verdi"]);
    expect(names([{ campo: "inizio", op: "minore", valori: ["2026"] }])).toEqual(["Sara Neri"]);
    expect(names([{ campo: "ral", op: "vuoto", valori: [] }])).toEqual(["Sara Neri"]);
  });

  it("refuses queries on fields that don't exist or can't be computed", () => {
    expect(checkQuery(q({ misure: [m("media", "ral")] }), [table])).toBe(table);
    expect(checkQuery(q({ tabella: "altro" }), [table])).toBeNull();
    expect(checkQuery(q({ gruppo: "eta" }), [table])).toBeNull();
    expect(checkQuery(q({ misure: [m("somma", "persona")] }), [table])).toBeNull();
  });

  it("the model gets no name and no pay", () => {
    const shape = JSON.stringify(tableShape(table));
    expect(shape).toContain("Vendite");
    for (const s of ["Rossi", "Anna", "40000"]) expect(shape).not.toContain(s);
  });

  it("masks people's names in the question and puts them back", () => {
    const found: string[] = [];
    const masked = maskNames("Quanto guadagna Mario Rossi rispetto a bianchi? E quanto costa Rossi Mario?", ["Mario Rossi", "Anna Bianchi", "Ugo Costa"], found);
    expect(masked).toBe("Quanto guadagna [P1] rispetto a [P2]? E quanto costa [P3]?");
    expect(unmask(masked, found)).toContain("Mario Rossi");
    const query = unmaskQuery(q({ filtri: [{ campo: "persona", op: "uguale", valori: ["[P1]"] }] }), found);
    expect(query.filtri[0].valori).toEqual(["Mario Rossi"]);
  });
});
