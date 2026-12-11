import type { User } from "@spark/core";
import { currentCycle, cycleRange, okrProgress, today, type Confidence, type KeyResult, type KrKind, type Okr, type OkrLevel } from "./okr";

/** Stable 0..1 from a string. */
function rnd(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  // spread similar strings apart
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return (((h ^ (h >>> 16)) >>> 0) % 10000) / 10000;
}

type Kr = [title: string, kind: KrKind, start: number, target: number, done: number];

const COMPANY: [string, Kr[]][] = [
  ["Crescere nei mercati esteri", [["Fatturato export", "importo", 4_200_000, 5_000_000, 0.7], ["Nuovi distributori attivi", "numero", 0, 6, 0.83], ["Quota export sul fatturato", "percentuale", 31, 36, 0.6]]],
  ["Diventare un'azienda in cui si vuole restare", [["Turnover volontario", "percentuale", 9, 6, 0.67], ["Persone con un piano di sviluppo", "percentuale", 35, 80, 0.8]]],
  ["Consegnare sempre in tempo", [["Consegne puntuali", "percentuale", 86, 95, 0.45], ["Reclami per ritardo al mese", "numero", 14, 5, 0.33]]],
];
/** Team objectives: the teams they suit, the company objective they support, what they measure (the last one suits any team). */
const TEAM: [RegExp, number, string, Kr[]][] = [
  [/produz|operation/i, 2, "Ridurre gli scarti e i fermi", [["Scarti di lavorazione", "percentuale", 4.2, 2.5, 0.7], ["Ore di fermo impianto al mese", "numero", 38, 20, 0.6]]],
  [/commerc|vendit|sales/i, 0, "Aprire il mercato tedesco", [["Offerte inviate", "numero", 0, 40, 0.9], ["Primi ordini firmati", "numero", 0, 5, 0.8]]],
  [/logist|magazz/i, 2, "Spedire entro 24 ore", [["Ordini spediti in 24 ore", "percentuale", 62, 85, 0.45]]],
  [/risorse|hr|people/i, 1, "Far crescere le persone", [["Colloqui di sviluppo fatti", "percentuale", 0, 100, 0.85], ["Ore di formazione a persona", "numero", 4, 16, 0.75]]],
  [/ricerca|sviluppo|prodott/i, 0, "Portare a catalogo la nuova linea", [["Prototipi validati", "numero", 0, 3, 1], ["Certificazione CE ottenuta", "si_no", 0, 1, 1]]],
  [/qualit/i, 2, "Dimezzare le non conformità", [["Non conformità al mese", "numero", 24, 12, 0.6], ["Audit interni fatti", "numero", 0, 6, 0.83]]],
  [/amministr|finan|controll/i, 0, "Chiudere i conti in 5 giorni", [["Giorni per la chiusura mensile", "numero", 12, 5, 0.75], ["Fatture registrate in automatico", "percentuale", 20, 70, 0.8]]],
  [/./, 1, "Lavorare meglio insieme", [["Processi riscritti con gli altri team", "numero", 0, 4, 0.75], ["Giudizio medio interno", "numero", 3.4, 4.2, 0.6]]],
];
const PERSON: [string, Kr[]][] = [
  ["Semplificare un processo del team", [["Procedure riscritte", "numero", 0, 8, 0.75], ["Tempo medio di evasione (giorni)", "numero", 6, 3, 0.67]]],
  ["Imparare un nuovo strumento", [["Corso completato", "si_no", 0, 1, 1], ["Attività spostate sul nuovo strumento", "numero", 0, 10, 0.6]]],
  ["Rispondere prima ai colleghi", [["Richieste chiuse in giornata", "percentuale", 45, 75, 0.5]]],
  ["Affiancare chi è appena entrato", [["Persone affiancate", "numero", 0, 3, 1], ["Guide scritte", "numero", 0, 4, 0.75]]],
  ["Migliorare la qualità dei dati", [["Schede con dati completi", "percentuale", 60, 95, 0.8]]],
  ["Arrivare a un inglese B2", [["Moduli completati", "numero", 0, 12, 0.7], ["Esame superato", "si_no", 0, 1, 0]]],
  ["Proporre idee di miglioramento", [["Proposte presentate", "numero", 0, 5, 0.8], ["Proposte adottate", "numero", 0, 2, 0.5]]],
];

/** Example objectives on the given people: company → teams → people, with a few check-ins (current quarter). */
export function sampleOkrs(users: User[]): Okr[] {
  const active = users.filter((u) => u.status === "attivo");
  if (!active.length) return [];
  const cycle = currentCycle();
  const { start } = cycleRange(cycle);
  const now = today();
  const name = (u: User) => `${u.firstName} ${u.lastName}`;
  const gone = (n: number) => {
    const d = new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    return d < start ? start : d;
  };
  const notes: Record<Confidence, string> = { alta: "Procediamo come previsto.", media: "Serve una decisione sulle priorità.", bassa: "Siamo indietro: mancano persone e tempo." };

  const make = (id: string, title: string, level: OkrLevel, owner: User, krs: Kr[], more: Partial<Okr>): Okr => {
    const keyResults: KeyResult[] = krs.map(([t, kind, from, target, done], i) => {
      const v = from + (target - from) * Math.min(1, Math.max(0, done + (rnd(id + t) - 0.5) * 0.3));
      const current = kind === "si_no" ? (done >= 1 ? 1 : 0) : kind === "importo" ? Math.round(v / 1000) * 1000 : Number.isInteger(from) && Number.isInteger(target) ? Math.round(v) : Math.round(v * 10) / 10;
      return { id: `${id}-kr${i}`, title: t, kind, start: from, target, current, weight: i === 0 ? 2 : 1 };
    });
    const progress = Math.round(okrProgress({ keyResults }));
    const confidence: Confidence = progress > 70 ? "alta" : progress > 45 ? "media" : "bassa";
    // one objective in six hasn't been updated for a while
    const late = rnd(`late${id}`) < 0.17 ? 22 : 2 + Math.floor(rnd(`d${id}`) * 8);
    const checkIns = [3, 2, 1, 0].map((k) => ({ id: `${id}-c${k}`, at: gone(late + k * 16), by: name(owner), confidence, ...(k === 0 && { note: notes[confidence] }), progress: Math.round(progress * [1, 0.72, 0.45, 0.2][k]!) }));
    return { id, title, level, cycle, ownerId: owner.id, ownerName: name(owner), keyResults, checkIns, createdAt: start, updatedAt: checkIns.at(-1)!.at < now ? checkIns.at(-1)!.at : now, ...more };
  };

  const managers = active.filter((u) => active.some((r) => r.managerId === u.id));
  const top = active.find((u) => !u.managerId && managers.includes(u)) ?? managers[0] ?? active[0]!;
  const out = COMPANY.map(([title, krs], i) => make(`okr-es-a${i}`, title, "azienda", i ? (managers[i] ?? top) : top, krs, {}));
  const teams = [...new Set(active.map((u) => u.team).filter(Boolean))].slice(0, 8);
  teams.forEach((team, i) => {
    const people = active.filter((u) => u.team === team);
    const lead = people.find((u) => managers.includes(u)) ?? people[0]!;
    const [, parent, title, krs] = TEAM.find(([re]) => re.test(team))!;
    const id = `okr-es-t${i}`;
    out.push(make(id, title, "team", lead, krs, { team, parentId: `okr-es-a${parent}` }));
    people
      .filter((u) => u.id !== lead.id)
      .slice(0, 2)
      .forEach((u, k) => {
        const [t, list] = PERSON[(i * 2 + k) % PERSON.length]!;
        out.push(make(`okr-es-p${i}-${k}`, t, "persona", u, list, { team, parentId: id }));
      });
  });
  return out;
}
