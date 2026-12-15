import { inDays, today, uid, type Answer, type Person, type Question, type QuestionKind, type Survey, type Value } from "./climate";

/** Questions offered, by dimension. The wording is content of the survey: it stays as written. */
export const LIBRARY: { dimension: string; questions: string[] }[] = [
  { dimension: "Coinvolgimento", questions: ["Sono orgoglioso/a di lavorare qui", "Il mio lavoro mi dà energia", "Tra un anno mi vedo ancora in questa azienda"] },
  { dimension: "Responsabile", questions: ["Il mio responsabile mi ascolta", "Ricevo riscontri utili sul mio lavoro", "Il mio responsabile si interessa alla mia crescita"] },
  { dimension: "Benessere e carichi", questions: ["Il mio carico di lavoro è sostenibile", "Riesco a conciliare lavoro e vita privata", "Nel mio lavoro mi sento al sicuro"] },
  { dimension: "Comunicazione", questions: ["So dove sta andando l'azienda", "Le informazioni che mi servono arrivano in tempo"] },
  { dimension: "Crescita", questions: ["Qui posso imparare e crescere", "I criteri per fare carriera sono chiari"] },
  { dimension: "Squadra", questions: ["Nel mio team ci aiutiamo", "I reparti collaborano bene tra loro"] },
  { dimension: "Equità e riconoscimento", questions: ["Il mio contributo viene riconosciuto", "La mia retribuzione è equa rispetto a quello che faccio", "Qui tutti sono trattati con rispetto"] },
];

const q = (kind: QuestionKind, text: string, more: Partial<Question> = {}): Question => ({ id: uid("q"), kind, text, ...more });
const scale = (max: number) => LIBRARY.flatMap((d) => d.questions.slice(0, max).map((text) => q("scala", text, { dimension: d.dimension })));
const recommend = () => q("enps", "Quanto consiglieresti questa azienda come posto di lavoro?");

export interface SurveyTemplate {
  id: string;
  name: string;
  questions: () => Question[];
}

export const TEMPLATES: SurveyTemplate[] = [
  { id: "completa", name: "Analisi di clima completa", questions: () => [...scale(9), recommend(), q("testo", "Che cosa funziona bene?"), q("testo", "Che cosa cambieresti per prima?")] },
  { id: "pulse", name: "Pulse breve", questions: () => [...scale(1), recommend(), q("testo", "Vuoi aggiungere qualcosa?")] },
  { id: "vuota", name: "Da zero", questions: () => [q("scala", "", { dimension: LIBRARY[0]!.dimension })] },
];

export const newSurvey = (t: SurveyTemplate): Survey => ({
  id: uid("cl"),
  title: t.id === "vuota" ? "" : `${t.name} ${today().slice(0, 4)}`,
  intro: "",
  status: "bozza",
  audience: { kind: "tutti", values: [] },
  questions: t.questions(),
  endDate: inDays(14),
  createdAt: today(),
});

/** Stable 0..1 from a string. */
function rnd(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  // spread similar strings apart
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return (((h ^ (h >>> 16)) >>> 0) % 10000) / 10000;
}

const LEVEL: Record<string, number> = { Coinvolgimento: 4.1, Responsabile: 4.0, "Benessere e carichi": 3.5, Comunicazione: 3.4, Crescita: 3.7, Squadra: 4.3, "Equità e riconoscimento": 3.5 };
const GOOD = ["I colleghi: ci si aiuta sempre.", "La flessibilità sugli orari.", "Si impara molto sul campo.", "Il rapporto con il mio responsabile.", "La qualità dei prodotti che facciamo."];
const BAD = ["Più comunicazione sulle decisioni importanti.", "Criteri più chiari per gli aumenti.", "Meno urgenze dell'ultimo minuto.", "Più formazione per chi cambia mansione.", "Turni pubblicati con più anticipo."];

/** Example surveys on the given people: a closed one a year ago, a closed one now, one still open. */
export function sampleClimate(users: Person[]): { surveys: Survey[]; answers: Answer[] } {
  const active = users.filter((u) => u.status === "attivo");
  const questions = TEMPLATES[0]!.questions().map((x, i) => ({ ...x, id: `q${i}` }));
  const pulse = TEMPLATES[1]!.questions().map((x, i) => ({ ...x, id: `p${i}` }));
  const year = Number(today().slice(0, 4));
  const survey = (id: string, title: string, start: number, end: number, qs: Question[], status: Survey["status"]): Survey => ({
    id,
    title,
    intro: "",
    status,
    audience: { kind: "tutti", values: [] },
    questions: qs,
    startDate: inDays(start),
    endDate: inDays(end),
    createdAt: inDays(start),
  });
  const last = survey("cl-es-1", `Analisi di clima ${year - 1} (esempio)`, -400, -380, questions, "chiusa");
  const current = survey("cl-es-2", `Analisi di clima ${year} (esempio)`, -40, -20, questions, "chiusa");
  const open = survey("cl-es-3", "Pulse (esempio)", -3, 11, pulse, "aperta");
  const fill = (s: Survey, shift: number, share: number): Answer[] =>
    active
      .filter((u) => rnd(`${s.id}in${u.id}`) < share)
      .map((u) => {
        const mood = (rnd(`mood${u.id}`) - 0.5) * 1.6 + (rnd(`team${u.team}`) - 0.5) * 0.9 + shift;
        const values: Record<string, Value> = {};
        for (const x of s.questions) {
          const r = rnd(`${s.id}${u.id}${x.id}`);
          if (x.kind === "scala") values[x.id] = Math.min(5, Math.max(1, Math.round((LEVEL[x.dimension ?? ""] ?? 3.4) + mood + (r - 0.5) * 1.8)));
          else if (x.kind === "enps") values[x.id] = Math.min(10, Math.max(0, Math.round(8.1 + mood * 1.8 + (r - 0.5) * 4)));
          else if (r < 0.2) values[x.id] = (x.text.includes("bene") ? GOOD : BAD)[Math.floor(r * 25) % 5]!;
        }
        return { id: `${s.id}|${uid("a")}`, surveyId: s.id, team: u.team, company: u.company, role: u.role, values };
      });
  return { surveys: [open, current, last], answers: [...fill(last, -0.25, 0.68), ...fill(current, 0, 0.76), ...fill(open, 0.1, 0.4)] };
}
