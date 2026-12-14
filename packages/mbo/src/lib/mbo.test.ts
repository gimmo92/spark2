import { describe, expect, it } from "vitest";
import { hasOwnLevels, itemDef, linkCopy, payoutFor, withoutOwnLevels, type ObjectiveDef, type SchedaItem } from "./mbo";

const sales: ObjectiveDef = {
  id: "ob1",
  name: "Sales",
  type: "quantitativo",
  unit: "€",
  calc: "scaglioni",
  levels: [
    { target: 100, payout: 50 },
    { target: 200, payout: 100 },
  ],
};
const project: ObjectiveDef = {
  id: "ob2",
  name: "Project",
  type: "progetto",
  unit: "%",
  calc: "scaglioni",
  activityLevels: true,
  activities: [
    { id: "a1", title: "One", kind: "pct", levels: [{ target: 100, payout: 100 }] },
    { id: "a2", title: "Two", kind: "pct", levels: [{ target: 100, payout: 100 }] },
  ],
  levels: [{ target: 100, payout: 100 }],
};
const catalog = [sales, project];

describe("levels of the scheda ↔ objective link", () => {
  it("uses the objective's defaults, or the scheda's own levels and calc", () => {
    const plain: SchedaItem = { id: "i1", objectiveId: "ob1", weight: 50 };
    expect(itemDef(catalog, plain)!.levels).toEqual(sales.levels);
    expect(hasOwnLevels(plain)).toBe(false);
    const own: SchedaItem = { ...plain, levels: [{ target: 300, payout: 100 }], calc: "lineare" };
    expect(hasOwnLevels(own)).toBe(true);
    expect(itemDef(catalog, own)!.levels).toEqual([{ target: 300, payout: 100 }]);
    expect(itemDef(catalog, own)!.calc).toBe("lineare");
    expect(withoutOwnLevels(own)).toEqual(plain);
  });

  it("applies the scheda's levels per activity", () => {
    const it: SchedaItem = { id: "i2", objectiveId: "ob2", weight: 50, activityLevels: { a2: [{ target: 50, payout: 80 }] } };
    const def = itemDef(catalog, it)!;
    expect(def.activities![0].levels).toEqual([{ target: 100, payout: 100 }]);
    expect(def.activities![1].levels).toEqual([{ target: 50, payout: 80 }]);
  });

  it("turns an old personalized copy into a link with its levels", () => {
    const copy: SchedaItem = {
      id: "i3",
      weight: 40,
      actual: 150,
      custom: { ...sales, id: "cu1", originId: "ob1", levels: [{ target: 120, payout: 100 }] },
    };
    const linked = linkCopy(catalog, copy)!;
    expect(linked.custom).toBeUndefined();
    expect(linked.objectiveId).toBe("ob1");
    expect(linked.levels).toEqual([{ target: 120, payout: 100 }]);
    expect(linked.calc).toBeUndefined();
    expect(linked.actual).toBe(150);
    expect(payoutFor(itemDef(catalog, linked)!, 150)).toBe(100);
    // same levels as the objective: nothing of its own
    const same = linkCopy(catalog, { ...copy, custom: { ...sales, id: "cu2", originId: "ob1" } })!;
    expect(hasOwnLevels(same)).toBe(false);
  });

  it("keeps changed activity levels and refuses copies of another shape", () => {
    const acts = project.activities!.map((a) => (a.id === "a1" ? { ...a, levels: [{ target: 60, payout: 100 }] } : a));
    const linked = linkCopy(catalog, { id: "i4", weight: 10, custom: { ...project, id: "cu3", originId: "ob2", activities: acts } })!;
    expect(linked.activityLevels).toEqual({ a1: [{ target: 60, payout: 100 }] });
    expect(linked.levels).toBeUndefined();
    expect(linkCopy(catalog, { id: "i5", weight: 10, custom: { ...sales, id: "cu4", originId: "ob1", type: "onoff" } })).toBeUndefined();
    expect(linkCopy(catalog, { id: "i6", weight: 10, custom: { ...project, id: "cu5", originId: "ob2", activities: acts.slice(0, 1) } })).toBeUndefined();
  });
});
