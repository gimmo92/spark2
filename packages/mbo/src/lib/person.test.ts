import { describe, expect, it } from "vitest";
import type { User } from "@spark/core";
import { mboPerson } from "./person";
import type { ObjectiveDef, Scheda } from "./mbo";

const sales: ObjectiveDef = { id: "ob1", name: "Sales", type: "quantitativo", unit: "€", calc: "scaglioni", levels: [{ target: 100, payout: 50 }, { target: 200, payout: 100 }] };
const user = { id: "u1", firstName: "Anna", lastName: "Rossi", email: "a@example.com", level: "UTENTE", team: "", company: "X", role: "", status: "attivo", createdAt: "2026-01-01", extra: { bonus: 10000 } } as User;
const scheda = (id: string, cycle: string, actual?: number, status: Scheda["status"] = "approvata"): Scheda => ({
  id,
  name: `Scheda ${cycle}`,
  assigneeIds: ["u1"],
  cycle,
  status,
  items: [{ id: "i1", objectiveId: "ob1", weight: 100, actual }],
  updatedAt: "2026-01-01",
});

describe("person page: MBO", () => {
  it("lists the schede newest cycle first, with payout and bonus earned", () => {
    const data = { objectives: [sales], schede: [scheda("s1", "2025", 200), scheda("s2", "2026", 100), scheda("s3", "2024", 200, "archiviata")], settings: [] };
    const [schede, objectives] = mboPerson({ data, users: [user], today: "2026-12-15", user, options: { bonusOf: (u: User) => u.extra?.bonus as number } });
    expect(schede.items.map((i) => [i.label, i.value])).toEqual([
      ["Scheda 2026", "50%"],
      ["Scheda 2025", "100%"],
      ["Bonus target", expect.stringContaining("10")],
      ["Bonus maturato · 2026", expect.stringContaining("5")],
    ]);
    expect(objectives.items).toEqual([expect.objectContaining({ label: "Sales", value: "50%" })]);
  });

  it("shows nothing without schede", () => {
    expect(mboPerson({ data: { schede: [] }, users: [user], today: "2026-12-15", user })).toEqual([]);
  });
});
