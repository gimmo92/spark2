import { describe, expect, it } from "vitest";
import type { User } from "./data";
import { stateAt, userChanges, usersAt, type UserHistoryEntry } from "./history";

const user: User = {
  id: "u1",
  firstName: "Anna",
  lastName: "Rossi",
  email: "anna.rossi@example.com",
  level: "UTENTE",
  managerId: "m2",
  team: "Vendite",
  company: "X",
  role: "Area manager",
  status: "attivo",
  createdAt: "2026-01-01",
  extra: { bonus: 5000 },
};

describe("employee history", () => {
  it("records only what changed, client fields too", () => {
    expect(userChanges(user, { ...user })).toBeNull();
    expect(userChanges({ ...user, managerId: "m1", extra: {} }, user)).toEqual({ managerId: { from: "m1", to: "m2" }, "extra.bonus": { from: null, to: 5000 } });
    expect(userChanges(undefined, user)!.role).toEqual({ from: null, to: "Area manager" });
  });

  it("shows a person and the organisation as they were on a date", () => {
    const entries: UserHistoryEntry[] = [
      { id: "h1", userId: "u1", at: "2026-01-01T09:00:00Z", by: "hr", created: true, changes: userChanges(undefined, { ...user, role: "Venditore", team: "Retail", managerId: undefined, extra: {} })! },
      { id: "h2", userId: "u1", at: "2026-06-30T09:00:00Z", by: "hr", changes: { role: { from: "Venditore", to: "Area manager" }, managerId: { from: null, to: "m2" } } },
      { id: "h3", userId: "u1", at: "2026-09-01T09:00:00Z", by: "hr", changes: { team: { from: "Retail", to: "Vendite" }, "extra.bonus": { from: null, to: 5000 } } },
    ];
    const june = stateAt(user, entries, "2026-06-15")!;
    expect([june.role, june.team, june.managerId, june.extra?.bonus]).toEqual(["Venditore", "Retail", undefined, undefined]);
    const july = stateAt(user, entries, "2026-07-01")!;
    expect([july.role, july.team, july.managerId]).toEqual(["Area manager", "Retail", "m2"]);
    expect(stateAt(user, entries, "2025-12-31")).toBeUndefined();
    expect(usersAt([user], entries, "2025-12-31")).toEqual([]);
    expect(stateAt(user, entries, "2026-12-31")).toEqual(user);
  });
});
