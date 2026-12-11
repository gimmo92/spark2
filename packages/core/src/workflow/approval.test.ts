import { describe, expect, it } from "vitest";
import { approve, hasDraft, keepsActive, saveDraft, sendBack, sendForApproval, workingDef } from "./approval";
import { newStep, type WorkflowDef } from "./model";

const active: WorkflowDef = { id: "w", name: "A", description: "x", status: "pubblicato", aboutPerson: true, starters: ["hr"], steps: [newStep("modulo")], createdAt: "2027-01-01" };
const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

describe("workflow approval", () => {
  it("keeps the active content until the draft is approved", () => {
    const saved = json(saveDraft(active, { ...active, name: "B", description: undefined }, "t1"));
    expect([saved.name, saved.status, hasDraft(saved)]).toEqual(["A", "pubblicato", true]);
    expect(workingDef(saved).name).toBe("B");
    const ok = json(approve(json(sendForApproval(saved, "u1", "t2")), "u2", "t3"));
    expect([ok.name, ok.description, ok.draft, ok.review]).toEqual(["B", undefined, undefined, undefined]);
    expect(ok.versions![0]).toMatchObject({ by: "u1", approvedBy: "u2", name: "B" });
  });
  it("withdraws the approval when edited, and drops a draft equal to the active one", () => {
    const sent = sendForApproval(saveDraft(active, { ...active, name: "B" }, "t1"), "u1", "t2");
    expect(saveDraft(sent, { ...active, name: "C" }, "t3").review).toBeUndefined();
    expect(saveDraft(sent, json(active), "t3").draft).toBeUndefined();
  });
  it("goes back to draft with the note", () => {
    const back = sendBack(sendForApproval({ ...active, status: "bozza" }, "u1", "t"), "u2", " manca HR ", "t2");
    expect([back.status, back.review, back.returned?.note]).toEqual(["bozza", undefined, "manca HR"]);
  });
  it("refuses active changes without the permission", () => {
    const draft = { ...active, status: "bozza" as const };
    expect(keepsActive(draft, active)).toBe(false);
    expect(keepsActive(undefined, active)).toBe(false);
    expect(keepsActive(active, { ...active, name: "B" })).toBe(false);
    expect(keepsActive(active, { ...active, triggers: [{ id: "t", kind: "nuovo_utente" }] })).toBe(false);
    expect(keepsActive(active, json(saveDraft(active, { ...active, name: "B" }, "t")))).toBe(true);
    expect(keepsActive(active, { ...active, status: "archiviato" })).toBe(true);
  });
});
