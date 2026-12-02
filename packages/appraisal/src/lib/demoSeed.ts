import {
  BEHAVIOUR_LIBRARY,
  DEFAULT_NOTIFICATIONS,
  DEFAULT_SCALE,
  SECTION_LIBRARY,
  defaultNetwork,
  formsFor,
  type Appraisal,
  type AppraisalForm,
  type Calibration,
  type PersonLite,
} from "./appraisal";

/** Deterministic pseudo-random in [0, 1) from a string. */
function rand(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const STRENGTHS = [
  "Affidabile e preciso, porta a termine quello che promette.",
  "Molto apprezzato dal team per la disponibilità.",
  "Ottima capacità di analisi e di sintesi.",
  "Gestisce bene le priorità anche nei periodi di carico.",
];
const DEVELOP = [
  "Può delegare di più e coinvolgere prima il team.",
  "Migliorare la comunicazione verso le altre funzioni.",
  "Lavorare sulla gestione del tempo nelle settimane di chiusura.",
  "Dare feedback più frequenti ai collaboratori.",
];

/**
 * Demo appraisal on the installation's own (invented) users: behaviours, network, forms mostly
 * completed with plausible scores (each manager a little more lenient or severe, for the calibration
 * heatmap), a few calibrations. Deterministic: the same users give the same data.
 */
export function demoAppraisal(people: PersonLite[]): { appraisal: Appraisal; forms: AppraisalForm[]; calibrations: Calibration[] } {
  const active = people.filter((p) => p.status !== "disattivato");
  const start = new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  const behaviours = BEHAVIOUR_LIBRARY.slice(0, 6).map((b, i) => ({ ...b, id: `bh-demo-${i}`, weight: i < 2 ? 2 : 1 }));
  const potential = { ...SECTION_LIBRARY[0], id: "sec-demo-pot" };
  const strengths = { ...SECTION_LIBRARY[1], id: "sec-demo-str" };
  const develop = { ...SECTION_LIBRARY[2], id: "sec-demo-dev" };
  const evaluatees = active.filter((p) => p.managerId).slice(0, 40);
  const a: Appraisal = {
    id: "ap-demo-2026",
    title: "Valutazione comportamenti 2026",
    description: "Etero-valutazione di manager, colleghi e collaboratori: l'indice confluisce nel calcolo MBO annuale.",
    startDate: start,
    endDate: end,
    status: "attiva",
    directions: ["top_down", "peer", "bottom_up"],
    anonymous: { peer: true, bottom_up: true },
    directionWeights: { top_down: 50, peer: 30, bottom_up: 20, self: 0 },
    weighted: true,
    evaluateeIds: evaluatees.map((p) => p.id),
    network: Object.fromEntries(evaluatees.map((p) => [p.id, defaultNetwork(p, active, ["top_down", "peer", "bottom_up"], 3)])),
    maxPeers: 3,
    behaviours,
    scale: [...DEFAULT_SCALE],
    commentsRequired: false,
    sections: [potential, strengths, develop],
    notifications: { ...structuredClone(DEFAULT_NOTIFICATIONS), start: { ...DEFAULT_NOTIFICATIONS.start, enabled: false }, reminder: { ...DEFAULT_NOTIFICATIONS.reminder, enabled: false } },
    sample: true,
    startSentAt: start,
    lastReminderAt: new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10),
    createdAt: start,
    updatedAt: start,
  };
  const forms = formsFor(a, []).add.map((f): AppraisalForm => {
    const r = rand(f.id);
    // ~80% completed, some in progress, a few not started
    const status = r < 0.8 ? "completata" : r < 0.9 ? "in_corso" : "da_iniziare";
    if (status === "da_iniziare") return f;
    const talent = rand(`talent:${f.evaluateeId}`) * 2 - 1; // the person
    const leniency = (rand(`bias:${f.reviewerId}`) * 2 - 1) * (f.direction === "top_down" ? 0.9 : 0.4); // the reviewer
    const scores: Record<string, number> = {};
    for (const b of behaviours) {
      if (status === "in_corso" && rand(`${f.id}:${b.id}:skip`) < 0.5) continue;
      const noise = rand(`${f.id}:${b.id}`) * 1.6 - 0.8;
      scores[b.id] = Math.min(5, Math.max(1, Math.round(3.3 + talent * 1.1 + leniency + noise)));
    }
    const answers: Record<string, string> = {};
    if (status === "completata") {
      if (f.direction === "top_down") answers[potential.id] = talent > 0.35 ? "Alto" : talent > -0.35 ? "Medio" : "Basso";
      answers[strengths.id] = STRENGTHS[Math.floor(rand(`${f.id}:s`) * STRENGTHS.length)];
      answers[develop.id] = DEVELOP[Math.floor(rand(`${f.id}:d`) * DEVELOP.length)];
    }
    return { ...f, status, scores, answers, ...(status === "completata" && { completedAt: start }) };
  });
  const calibrations: Calibration[] = evaluatees.slice(0, 3).map((p, i) => ({
    id: `${a.id}:${p.id}`,
    appraisalId: a.id,
    evaluateeId: p.id,
    index: [78, 64, 52][i],
    note: ["Allineato con il comitato: contributo sui progetti chiave.", "Ridotto: valutazione del manager più generosa della media.", "Rivisto dopo il confronto con HR."][i],
    updatedAt: start,
  }));
  return { appraisal: a, forms, calibrations };
}
