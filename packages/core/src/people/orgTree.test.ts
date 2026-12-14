import { describe, expect, it } from "vitest";
import type { User } from "./data";
import { buildOrgTree, createsLoop, flatten, orgDepth, pathTo, spanOfControl } from "./orgTree";

const u = (id: string, managerId?: string, lastName = id): User => ({
  id,
  firstName: id.toUpperCase(),
  lastName,
  email: `${id}@x.it`,
  level: "UTENTE",
  managerId,
  team: "",
  company: "",
  role: "",
  status: "attivo",
  createdAt: "2026-01-01",
});

describe("buildOrgTree", () => {
  it("nests people under their manager, managers first", () => {
    const tree = buildOrgTree([u("ceo"), u("b", "ceo", "Bianchi"), u("a", "ceo", "Alberti"), u("c", "b")]);
    expect(tree).toHaveLength(1);
    expect(tree[0].size).toBe(3);
    expect(tree[0].children.map((n) => n.user.id)).toEqual(["b", "a"]);
    expect(tree[0].children[0].children[0].depth).toBe(2);
    expect(orgDepth(tree)).toBe(3);
  });

  it("puts people whose manager is missing at the top", () => {
    const tree = buildOrgTree([u("a", "gone"), u("b")]);
    expect(tree.map((n) => n.user.id).sort()).toEqual(["a", "b"]);
  });

  it("shows everybody once when reporting lines form a loop", () => {
    const tree = buildOrgTree([u("a", "b", "Alberti"), u("b", "a", "Bianchi"), u("c", "c")]);
    expect(flatten(tree).map((n) => n.user.id).sort()).toEqual(["a", "b", "c"]);
    expect(tree.find((n) => n.user.id === "a")?.children.map((n) => n.user.id)).toEqual(["b"]);
  });
});

describe("helpers", () => {
  const people = [u("ceo"), u("b", "ceo"), u("c", "b"), u("d", "b")];
  it("finds the path to a person", () => {
    expect(pathTo(buildOrgTree(people), "d")).toEqual(["ceo", "b", "d"]);
    expect(pathTo(buildOrgTree(people), "zzz")).toEqual([]);
  });
  it("detects loops before moving someone", () => {
    expect(createsLoop(people, "b", "c")).toBe(true);
    expect(createsLoop(people, "b", "b")).toBe(true);
    expect(createsLoop(people, "c", "d")).toBe(false);
  });
  it("computes the span of control", () => {
    expect(spanOfControl(buildOrgTree(people))).toEqual({ managers: 2, average: 1.5 });
  });
});
