import { describe, expect, it } from "vitest";
import { aggregateMarket, cleanLevel, estimateLevel, marketWithFallback, orgContext, reliabilityOf, type MarketRow } from "./leveling";

const user = (id: string, role: string, managerId?: string) => ({ id, role, managerId, status: "attivo" as const });

describe("leveling", () => {
  it("validates family, level and confidence", () => {
    expect(cleanLevel({ family: "engineering", level: "p3", confidence: "alta" })).toEqual({ family: "Engineering", level: "P3", confidence: "alta" });
    expect(cleanLevel({ family: "Engineering", level: "P9" })).toBeUndefined();
    expect(cleanLevel({ family: "Astronauti", level: "P2" })).toBeUndefined();
  });

  it("estimates a level from qualification, title and reports", () => {
    expect(estimateLevel({ role: "Operatore macchine CNC", qualification: "Operaio" })).toMatchObject({ family: "Produzione", level: "S2" });
    expect(estimateLevel({ role: "Direttore commerciale", qualification: "Dirigente" })).toMatchObject({ family: "Sales", level: "E1" });
    expect(estimateLevel({ role: "Responsabile ufficio acquisti", qualification: "Quadro", directReports: 4, indirectReports: 0 })).toMatchObject({ family: "Acquisti", level: "M2" });
    expect(estimateLevel({ role: "Software developer junior", qualification: "Impiegato" })).toMatchObject({ family: "IT", level: "P1" });
  });

  it("reads reports, manager and depth from the org chart", () => {
    const users = [user("ceo", "CEO"), user("a", "Responsabile produzione", "ceo"), user("b", "Capoturno", "a"), user("c", "Operaio", "b"), user("d", "Operaio", "b")];
    expect(orgContext("Responsabile Produzione", users)).toEqual({ directReports: 1, indirectReports: 2, managerRole: "CEO", orgDepth: 2 });
    expect(orgContext("Buyer", users)).toEqual({});
  });

  it("aggregates customers' pays only with enough companies", () => {
    const rows: MarketRow[] = [];
    for (let c = 0; c < 5; c++) for (let i = 0; i < 4; i++) rows.push({ company: `t${c}`, title: "Progettista meccanico", family: "Engineering", level: "P3", size: "media", pay: 35000 + c * 1000 + i * 500 });
    const r = aggregateMarket(rows, { mode: "livello", family: "Engineering", level: "P3" });
    expect(r).toMatchObject({ companies: 5, pays: 20, reliability: "alta" });
    expect(r.stats!.median).toBe(37800);
    expect(aggregateMarket(rows.slice(0, 8), { mode: "livello", family: "Engineering", level: "P3" })).toMatchObject({ companies: 2, stats: null });
    expect(aggregateMarket(rows, { mode: "titolo", titles: ["progettista meccanico senior"] }).companies).toBe(5);
    expect(reliabilityOf(3, 12)).toBe("media");
    expect(reliabilityOf(4, 6)).toBe("bassa");
  });

  it("falls back to the nearest size band with data", () => {
    const rows: MarketRow[] = [0, 1, 2].map((c) => ({ company: `t${c}`, title: "Buyer", family: "Acquisti", level: "P2", size: "media", pay: 32000 }));
    expect(marketWithFallback(rows, { mode: "livello", family: "Acquisti", level: "P2", size: "grande" })).toMatchObject({ size: "media", sizeAsked: "grande", companies: 3 });
    expect(marketWithFallback(rows, { mode: "livello", family: "Acquisti", level: "P2", size: "media" }).size).toBeUndefined();
  });
});
