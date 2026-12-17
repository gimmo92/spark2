import { describe, expect, it } from "vitest";
import { WF_TEMPLATES } from "../workflow/templates";
import type { WfContent } from "../workflow/assistant";
import { demoAssistantReply, matchTemplate, thresholdFrom } from "./workflowAssistant";

const empty: WfContent = { name: "Nuovo workflow", description: "", aboutPerson: false, starters: ["dipendente"], steps: [], triggers: [] };

describe("demo workflow assistant", () => {
  it("matches a process to its template", () => {
    expect(matchTemplate("Crea un onboarding con modulo, approvazione HR e lettera di benvenuto", WF_TEMPLATES)?.name).toMatch(/Onboarding/);
    expect(matchTemplate("salary review annuale", WF_TEMPLATES)?.id).toBe("salary-review");
  });

  it("builds a request from the words when no template fits", () => {
    const r = demoAssistantReply("Crea un workflow di richiesta ferie con approvazione del responsabile", empty, WF_TEMPLATES);
    expect(r.proposal?.name).toBe("Richiesta ferie");
    const kinds = r.proposal!.steps.map((s) => s.kind);
    expect(kinds).toEqual(["modulo", "approvazione", "notifica"]);
  });

  it("adds a conditional approval on an amount", () => {
    const base = demoAssistantReply("Crea un workflow di rimborso spese", empty, WF_TEMPLATES).proposal!;
    const r = demoAssistantReply("Aggiungi un'approvazione HR quando l'importo supera 5.000 €", base, WF_TEMPLATES);
    const cond = r.proposal!.steps.find((s) => s.kind === "condizione");
    expect(cond && cond.kind === "condizione" && cond.value).toBe("5000");
    expect(r.proposal!.steps.at(-1)!.kind).toBe("notifica");
  });

  it("answers what is missing without a proposal", () => {
    const r = demoAssistantReply("Cosa manca per mandarlo in approvazione?", empty, WF_TEMPLATES);
    expect(r.proposal).toBeUndefined();
    expect(r.text).toMatch(/blocco/);
  });

  it("reads thresholds written in many ways", () => {
    expect(thresholdFrom("quando gli aumenti superano 10k")).toBe(10000);
    expect(thresholdFrom("oltre 10.000 €")).toBe(10000);
    expect(thresholdFrom("sopra i 5 mila euro")).toBe(5000);
    expect(thresholdFrom("aggiungi una notifica")).toBeUndefined();
  });

  it("adds the CFO's approval on the raise amount before payroll and letter", () => {
    const base = WF_TEMPLATES.find((x) => x.id === "salary-review")!.build();
    const users = [
      { id: "u1", firstName: "Laura", lastName: "Neri", role: "Responsabile amministrativo" },
      { id: "u2", firstName: "Marco", lastName: "Bianchi", role: "Operaio" },
    ];
    const r = demoAssistantReply("aggiungi step di approvazione da parte del cfo quando gli aumenti superano 10k", base, WF_TEMPLATES, false, users);
    const steps = r.proposal!.steps;
    const kinds = steps.map((s) => s.kind);
    expect(kinds.indexOf("condizione", 2)).toBeLessThan(kinds.indexOf("gestionale"));
    const gate = steps[2]!;
    expect(gate.kind === "condizione" && gate.value).toBe("10000");
    const approval = gate.kind === "condizione" ? gate.yes[0] : undefined;
    expect(approval && approval.kind === "approvazione" && approval.role).toBe("utente");
    expect(approval && "userId" in approval && approval.userId).toBe("u1");
    const form = steps[0]!;
    expect(form.kind === "modulo" && form.fields.some((f) => f.label === "Importo aumento" && f.type === "calcolato")).toBe(true);
    expect(r.text).toMatch(/Laura Neri/);
  });
});
