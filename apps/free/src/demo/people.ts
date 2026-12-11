// Demo of the locked modules: the invented company (Valmec S.p.A.), its people and their pay.
import { slugEmail, type User } from "@spark/core";
import type { DemoRole, TeaSalaryInput } from "@spark/transparency";

export const EMAIL_DOMAIN = "tryspark.co";
export const COMPANY = "Valmec S.p.A.";
export const SERVICE = "Valmec Service S.r.l.";
export const SECTOR = "Metalmeccanico";

export const BUSINESS_UNITS = [{ name: "Corporate", company: COMPANY }, { name: "Operations", company: COMPANY }, { name: "Commercial" }];
export const TEAMS = [
  { name: "Direzione", company: COMPANY, bu: "Corporate" },
  { name: "Risorse umane", company: COMPANY, bu: "Corporate" },
  { name: "Amministrazione", company: COMPANY, bu: "Corporate" },
  { name: "Produzione", company: COMPANY, bu: "Operations" },
  { name: "Logistica", company: COMPANY, bu: "Operations" },
  { name: "Qualità", company: COMPANY, bu: "Operations" },
  { name: "Ricerca e sviluppo", company: COMPANY, bu: "Operations" },
  { name: "Commerciale", company: SERVICE, bu: "Commercial" },
];

/** The visitor of the demo is the HR manager. */
export const ME = "d2";

interface Post extends DemoRole {
  team: string;
  level: string;
  qualification: string;
  ral: number;
  n: number;
  /** Share of women. */
  women: number;
  /** Who they report to: the general manager ("dg"), the team's head ("capo"), a department head of the team ("reparto"). */
  to?: "dg" | "capo" | "reparto";
}

const p = (
  role: string,
  team: string,
  level: string,
  qualification: string,
  [ral, market]: [number, number],
  n: number,
  women: number,
  to: Post["to"],
  synonyms: string[],
  description: string,
  skills: string[],
): Post => ({ role, team, level, qualification, ral, market, n, women, to, synonyms, description, skills });

// the first post of each team is its head, the second one overall is the visitor (ME)
const POSTS: Post[] = [
  p("Direttore generale", "Direzione", "Dirigente", "Dirigente", [135_000, 142_000], 1, 0, undefined, ["General manager", "Amministratore delegato"], "Guida l'azienda, definisce strategia e budget e risponde dei risultati al consiglio di amministrazione.", ["Leadership", "Strategia", "Controllo economico", "Gestione del cambiamento"]),
  p("Responsabile risorse umane", "Risorse umane", "A1", "Quadro", [63_000, 65_000], 1, 1, "dg", ["HR manager", "Responsabile del personale"], "Coordina selezione, sviluppo, amministrazione del personale e relazioni sindacali.", ["Leadership", "Diritto del lavoro", "Comunicazione efficace", "Gestione del team"]),
  p("Responsabile amministrativo", "Amministrazione", "A1", "Quadro", [66_000, 68_000], 1, 0, "dg", ["Responsabile amministrazione e finanza", "CFO"], "Guida contabilità, bilancio, tesoreria e controllo di gestione.", ["Bilancio", "Fiscalità", "Gestione del team", "Pianificazione"]),
  p("Responsabile produzione", "Produzione", "A1", "Quadro", [70_000, 69_000], 1, 0, "dg", ["Production manager", "Direttore di stabilimento"], "Pianifica e coordina la produzione dello stabilimento garantendo volumi, costi, qualità e sicurezza.", ["Lean manufacturing", "Gestione del team", "Sicurezza sul lavoro", "Pianificazione"]),
  p("Responsabile logistica", "Logistica", "B3", "Quadro", [49_000, 51_000], 1, 0, "dg", ["Logistics manager", "Responsabile magazzino"], "Organizza magazzino, spedizioni e scorte.", ["Gestione scorte", "Pianificazione", "Gestione del team", "Sistemi ERP"]),
  p("Responsabile qualità", "Qualità", "A1", "Quadro", [57_000, 60_000], 1, 1, "dg", ["Quality manager"], "Presidia il sistema qualità, gli audit e il miglioramento dei processi.", ["ISO 9001", "Audit", "Problem solving", "Gestione del team"]),
  p("Responsabile ricerca e sviluppo", "Ricerca e sviluppo", "A1", "Quadro", [69_000, 71_000], 1, 0, "dg", ["R&D manager", "Responsabile ufficio tecnico"], "Guida lo sviluppo dei nuovi prodotti dalla progettazione all'industrializzazione.", ["Project management", "Innovazione", "Gestione del team", "Progettazione meccanica"]),
  p("Responsabile commerciale", "Commerciale", "A1", "Quadro", [65_000, 70_000], 1, 1, "dg", ["Sales manager", "Direttore vendite"], "Definisce la politica commerciale, guida la rete vendita e segue i clienti chiave.", ["Negoziazione", "Gestione del team", "Inglese professionale", "Analisi di mercato"]),
  p("Capo reparto", "Produzione", "B3", "Quadro", [49_500, 48_000], 4, 0.25, "capo", ["Production supervisor", "Caporeparto"], "Coordina gli operai del reparto, assegna i turni e controlla avanzamento e qualità.", ["Gestione del team", "Sicurezza sul lavoro", "Lean manufacturing", "Problem solving"]),
  p("HR specialist", "Risorse umane", "B1", "Impiegato", [35_500, 36_000], 4, 0.75, "capo", ["HR generalist", "Specialista risorse umane"], "Segue selezione, formazione e amministrazione del personale.", ["Selezione", "Normativa del lavoro", "Comunicazione efficace", "Strumenti digitali"]),
  p("Controller", "Amministrazione", "B2", "Impiegato", [42_000, 45_000], 2, 0.5, "capo", ["Business controller", "Addetto controllo di gestione"], "Elabora budget, forecast e analisi degli scostamenti.", ["Controllo di gestione", "Excel avanzato", "Analisi dei dati", "Precisione"]),
  p("Impiegato amministrativo", "Amministrazione", "C3", "Impiegato", [30_000, 30_500], 6, 0.7, "capo", ["Addetto contabilità", "Contabile"], "Registra fatture, gestisce pagamenti e scadenze.", ["Contabilità", "Sistemi ERP", "Precisione", "Collaborazione"]),
  p("Operaio specializzato", "Produzione", "C3", "Operaio", [29_000, 29_500], 18, 0.2, "reparto", ["Operatore CNC", "Attrezzista"], "Attrezza e conduce le macchine utensili e controlla i pezzi prodotti.", ["Macchine CNC", "Disegno tecnico", "Sicurezza sul lavoro", "Controllo qualità"]),
  p("Operaio di produzione", "Produzione", "C1", "Operaio", [25_500, 26_000], 28, 0.3, "reparto", ["Addetto alla produzione", "Operatore di linea"], "Assembla e lavora i componenti secondo le istruzioni di reparto.", ["Manualità", "Sicurezza sul lavoro", "Collaborazione", "Attenzione ai dettagli"]),
  p("Manutentore meccanico", "Produzione", "C3", "Operaio", [31_500, 33_500], 7, 0.05, "capo", ["Tecnico di manutenzione"], "Esegue la manutenzione programmata e ripara i guasti degli impianti.", ["Manutenzione impianti", "Problem solving", "Idraulica e pneumatica", "Sicurezza sul lavoro"]),
  p("Magazziniere", "Logistica", "D2", "Operaio", [26_000, 26_500], 8, 0.2, "capo", ["Addetto magazzino", "Warehouse operator"], "Riceve, stocca e prepara la merce per la spedizione.", ["Uso del muletto", "Gestione scorte", "Sicurezza sul lavoro", "Collaborazione"]),
  p("Addetto controllo qualità", "Qualità", "C3", "Impiegato", [30_500, 31_500], 6, 0.5, "capo", ["Quality inspector", "Tecnico controllo qualità"], "Esegue misure e collaudi e segnala le non conformità.", ["Strumenti di misura", "Disegno tecnico", "Precisione", "ISO 9001"]),
  p("Progettista meccanico", "Ricerca e sviluppo", "B2", "Impiegato", [39_500, 41_500], 8, 0.3, "capo", ["Mechanical designer", "Disegnatore progettista"], "Progetta componenti e macchine in 3D fino alla messa in produzione.", ["CAD 3D", "Progettazione meccanica", "Problem solving", "Inglese professionale"]),
  p("Tecnico commerciale", "Commerciale", "B1", "Impiegato", [37_000, 39_500], 7, 0.35, "capo", ["Sales engineer", "Tecnico vendite"], "Segue i clienti dalla richiesta tecnica all'offerta.", ["Negoziazione", "Conoscenza del prodotto", "Inglese professionale", "Orientamento al cliente"]),
  p("Customer service specialist", "Commerciale", "C3", "Impiegato", [29_500, 30_000], 7, 0.8, "capo", ["Addetto customer service", "Addetto assistenza clienti"], "Gestisce ordini, consegne e reclami dei clienti.", ["Comunicazione efficace", "Orientamento al cliente", "Sistemi ERP", "Inglese professionale"]),
];

export const DEMO_ROLES: DemoRole[] = POSTS;

const FIRST_M = ["Marco", "Luca", "Andrea", "Matteo", "Davide", "Simone", "Alessandro", "Paolo", "Stefano", "Riccardo", "Federico", "Giorgio", "Nicola", "Fabio", "Lorenzo", "Tommaso", "Corrado", "Ettore"];
const FIRST_F = ["Giulia", "Chiara", "Francesca", "Sara", "Valentina", "Elena", "Martina", "Silvia", "Laura", "Alessia", "Federica", "Elisa", "Paola", "Anna", "Marta", "Ludovica", "Noemi", "Irene"];
const LAST = ["Bianchi", "Colombo", "Ferrari", "Galli", "Conti", "Marino", "Greco", "Bruno", "Fontana", "Moretti", "Barbieri", "Lombardi", "Rinaldi", "Caruso", "Ferri", "Testa", "Villa", "Gatti", "Pellegrini", "Albertazzi", "Ardenghi", "Alboreto", "Sartori", "Monti", "Neri"];

/** Small deterministic pseudo-random generator (mulberry32): the same people every time. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function buildPeople(): { users: User[]; payroll: TeaSalaryInput[] } {
  const rand = rng(20261211);
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)]!;
  const thisYear = new Date().getFullYear();
  const users: User[] = [];
  const payroll: TeaSalaryInput[] = [];
  const taken = new Set<string>();
  const heads = new Map<string, string>();
  let turn = 0;
  for (const post of POSTS) {
    for (let i = 0; i < post.n; i++) {
      const female = rand() < post.women;
      let firstName = "";
      let lastName = "";
      do {
        firstName = pick(female ? FIRST_F : FIRST_M);
        lastName = pick(LAST);
      } while (taken.has(`${firstName} ${lastName}`));
      taken.add(`${firstName} ${lastName}`);
      const id = `d${users.length + 1}`;
      if (!heads.has(post.team)) heads.set(post.team, id);
      const departments = users.filter((u) => u.role === "Capo reparto");
      const manager = post.to === "dg" ? users[0]?.id : post.to === "reparto" ? departments[turn++ % departments.length]?.id : post.to === "capo" ? heads.get(post.team) : undefined;
      const company = TEAMS.find((t) => t.name === post.team)!.company;
      const hired = new Date(Date.UTC(thisYear - Math.floor(rand() * 18) - (i % 9 === 8 ? 0 : 1), Math.floor(rand() * 11), 1 + Math.floor(rand() * 27)));
      const years = thisYear - hired.getUTCFullYear();
      const manages = post.qualification === "Dirigente" || post.qualification === "Quadro";
      users.push({
        id,
        firstName,
        lastName,
        email: slugEmail(firstName, lastName, EMAIL_DOMAIN),
        level: id === ME ? "ADMIN" : manages ? "MANAGER" : "UTENTE",
        ...(manager && { managerId: manager }),
        team: post.team,
        company,
        role: post.role,
        status: "attivo",
        createdAt: iso(hired),
      });
      // seniority adds a few points; women are paid a little less, more so in production and sales, so the gaps have something to show
      const gap = female ? (post.team === "Produzione" || post.team === "Commerciale" ? 0.92 : 0.96) : 1;
      const base = Math.round((post.ral * (1 + years * 0.006) * (0.94 + rand() * 0.12) * gap) / 10) * 10;
      const partTime = female && rand() < 0.18 ? 75 : 100;
      const mboPct = post.qualification === "Dirigente" ? 0.25 : post.qualification === "Quadro" ? 0.08 + rand() * 0.07 : post.qualification === "Impiegato" && rand() < 0.4 ? 0.04 : 0;
      const mbo = Math.round(base * mboPct);
      const worker = post.qualification === "Operaio";
      payroll.push({
        index: payroll.length + 1,
        gender: female ? "F" : "M",
        employeeId: `V${String(payroll.length + 1).padStart(4, "0")}`,
        firstName,
        lastName,
        company,
        qualification: post.qualification,
        role: post.role,
        level: post.level,
        hireDate: iso(hired),
        ccnl: post.qualification === "Dirigente" ? "Dirigenti industria" : "Metalmeccanico",
        partTimePct: partTime,
        weeklyFullTimeHours: 40,
        performanceScore: Math.round(58 + rand() * 40),
        baseSalary: Math.round((base * partTime) / 100),
        mboBase100: mbo,
        bonusMbo: Math.round(mbo * (0.6 + rand() * 0.5)),
        resultBonus: worker ? 1_200 : 0,
        resultBonusPaid: worker ? Math.round(900 + rand() * 600) : 0,
        companyWelfare: 500,
        mealTicketAnnual: 1_760,
        costCenterCode: post.team.slice(0, 3).toUpperCase(),
        costCenterDescription: post.team,
      });
    }
  }
  return { users, payroll };
}
