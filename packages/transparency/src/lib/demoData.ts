import { CompensationAnalysis } from "./analysis/CompensationAnalysis";
import { Employee } from "./models/Employee";

/**
 * Invented payroll of a fictitious company (≈130 people, CCNL Metalmeccanico), used by the demo view
 * of Trasparenza salariale when no data has been uploaded. Deterministic: same people every time.
 * Women are paid a few points less in some levels, so the gaps have something to show.
 */
export const DEMO_NAME = "Azienda demo";

const FIRST_M = ["Marco", "Luca", "Andrea", "Matteo", "Davide", "Simone", "Alessandro", "Paolo", "Stefano", "Riccardo", "Federico", "Giorgio", "Nicola", "Fabio", "Lorenzo"];
const FIRST_F = ["Giulia", "Chiara", "Francesca", "Sara", "Valentina", "Elena", "Martina", "Silvia", "Laura", "Alessia", "Federica", "Elisa", "Paola", "Anna", "Marta"];
const LAST = ["Rossi", "Bianchi", "Colombo", "Ferrari", "Galli", "Conti", "Marino", "Greco", "Bruno", "Fontana", "Moretti", "Barbieri", "Lombardi", "Rinaldi", "Caruso", "Ferri", "Testa", "Villa", "Gatti", "Pellegrini"];

/** role, level (Metalmeccanico), qualification, cost centre, RAL base, headcount, share of women. */
const ROLES: [string, string, string, string, number, number, number][] = [
  ["Operaio di produzione", "C1", "Operaio", "Produzione", 25_500, 28, 0.25],
  ["Operaio specializzato", "C3", "Operaio", "Produzione", 29_000, 18, 0.15],
  ["Manutentore meccanico", "C3", "Operaio", "Manutenzione", 31_000, 8, 0.05],
  ["Magazziniere", "D1", "Operaio", "Logistica", 26_500, 9, 0.2],
  ["Addetto controllo qualità", "C3", "Impiegato", "Qualità", 30_500, 7, 0.55],
  ["Impiegato amministrativo", "C3", "Impiegato", "Amministrazione", 30_000, 8, 0.7],
  ["Addetto acquisti", "B1", "Impiegato", "Acquisti", 34_000, 5, 0.6],
  ["Customer service specialist", "C3", "Impiegato", "Commerciale", 29_500, 9, 0.8],
  ["Tecnico commerciale", "B1", "Impiegato", "Commerciale", 37_000, 8, 0.35],
  ["Progettista meccanico", "B2", "Impiegato", "Ricerca e sviluppo", 40_000, 9, 0.3],
  ["HR specialist", "B1", "Impiegato", "Risorse umane", 35_500, 4, 0.75],
  ["Controller", "B2", "Impiegato", "Amministrazione", 42_000, 3, 0.5],
  ["Capo reparto", "B3", "Quadro", "Produzione", 50_000, 6, 0.15],
  ["Responsabile qualità", "A1", "Quadro", "Qualità", 58_000, 2, 0.3],
  ["Responsabile commerciale", "A1", "Quadro", "Commerciale", 64_000, 3, 0.35],
];

/** Small deterministic pseudo-random generator (mulberry32). */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let cached: CompensationAnalysis | null = null;

export function demoAnalysis(): CompensationAnalysis {
  if (cached) return cached;
  const rand = rng(20261130);
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)]!;
  const people: Employee[] = [];
  for (const [role, level, qualification, cdr, ral, n, women] of ROLES) {
    for (let i = 0; i < n; i++) {
      const female = rand() < women;
      const years = Math.floor(rand() * 22);
      // seniority adds up to ~18%, spread ±7%; women a little lower in production and sales
      const gapF = female ? (cdr === "Produzione" || cdr === "Commerciale" ? 0.9 : 0.95) : 1;
      const base = Math.round((ral * (1 + years * 0.008) * (0.93 + rand() * 0.14) * gapF) / 10) * 10;
      const partTime = female && rand() < 0.18 ? 75 : rand() < 0.03 ? 50 : 100;
      const mbo = qualification === "Quadro" ? Math.round(base * (0.08 + rand() * 0.07)) : qualification === "Impiegato" && rand() < 0.4 ? Math.round(base * 0.04) : 0;
      const hire = new Date(2026 - years, Math.floor(rand() * 12), 1 + Math.floor(rand() * 27));
      const index = people.length + 1;
      people.push(
        Employee.fromTeaRecord({
          index,
          gender: female ? "F" : "M",
          employeeId: `D${String(index).padStart(4, "0")}`,
          firstName: pick(female ? FIRST_F : FIRST_M),
          lastName: pick(LAST),
          company: DEMO_NAME,
          qualification,
          role,
          level,
          hireDate: hire.toISOString().slice(0, 10),
          ccnl: "Metalmeccanico",
          partTimePct: partTime,
          weeklyFullTimeHours: 40,
          baseSalary: Math.round((base * partTime) / 100),
          mboBase100: mbo,
          bonusMbo: Math.round(mbo * (0.6 + rand() * 0.5)),
          resultBonus: qualification === "Operaio" ? 1_200 : 0,
          resultBonusPaid: qualification === "Operaio" ? Math.round(900 + rand() * 600) : 0,
          companyWelfare: 500,
          mealTicketAnnual: 1_760,
          costCenterCode: cdr.slice(0, 3).toUpperCase(),
          costCenterDescription: cdr,
        }),
      );
    }
  }
  cached = new CompensationAnalysis(people);
  return cached;
}
