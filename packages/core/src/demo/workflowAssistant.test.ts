import { describe, expect, it } from "vitest";
import { WF_TEMPLATES } from "../workflow/templates";
import type { WfContent } from "../workflow/assistant";
import { demoAssistantReply, matchTemplate } from "./workflowAssistant";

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
});
