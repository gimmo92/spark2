import { addMonths, certificatesFor, today, uid, type Certificate, type Course, type PersonLite, type Session, type TrainingPlan } from "./training";

/** Stable 0..1 from a string (sample data stays the same on every load). */
function rnd(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

/**
 * Sample training data for demos, built on the installation's people: a catalog (health and safety
 * courses mandatory by law with their validity, plus technical / soft skills courses), past and planned
 * editions, the certificates of the past ones (some expired or expiring, some missing) and this year's plan.
 */
export function sampleTraining(people: (PersonLite & { status?: string })[]): { courses: Course[]; sessions: Session[]; certificates: Certificate[]; plan: TrainingPlan } {
  const active = people.filter((p) => !p.status || p.status === "attivo");
  const teams = [...new Set(active.map((p) => p.team).filter(Boolean))] as string[];
  const prodTeam = teams.find((t) => /produz|magazz|logist|operat/i.test(t)) ?? teams[0];
  const now = today();
  const year = Number(now.slice(0, 4));
  const c = (p: Partial<Course> & Pick<Course, "title" | "category" | "hours">): Course => ({
    id: uid("co"),
    mode: "aula",
    mandatory: false,
    requiredFor: [],
    updatedAt: now,
    ...p,
  });
  const courses: Course[] = [
    c({ title: "Formazione generale lavoratori (sicurezza)", category: "Sicurezza", hours: 4, mode: "e-learning", provider: "Interno", costPerPerson: 0, mandatory: true, requiredFor: [{ kind: "tutti" }], description: "Accordo Stato-Regioni, D.Lgs. 81/08 art. 37." }),
    c({ title: "Aggiornamento sicurezza lavoratori", category: "Sicurezza", hours: 6, mode: "online", provider: "Ente esterno", costPerPerson: 60, mandatory: true, validityMonths: 60, requiredFor: [{ kind: "tutti" }] }),
    c({ title: "Primo soccorso", category: "Sicurezza", hours: 12, provider: "Ente esterno", costPerPerson: 180, mandatory: true, validityMonths: 36, requiredFor: prodTeam ? [{ kind: "team", target: prodTeam }] : [] }),
    c({ title: "Antincendio rischio medio", category: "Sicurezza", hours: 8, provider: "Ente esterno", costPerPerson: 150, mandatory: true, validityMonths: 60, requiredFor: prodTeam ? [{ kind: "team", target: prodTeam }] : [] }),
    c({ title: "Privacy e GDPR", category: "Compliance", hours: 2, mode: "e-learning", provider: "Interno", costPerPerson: 0, mandatory: true, validityMonths: 24, requiredFor: [{ kind: "tutti" }] }),
    c({ title: "Excel avanzato", category: "Digitale", hours: 16, mode: "online", provider: "Academy esterna", costPerPerson: 320 }),
    c({ title: "Leadership e gestione del team", category: "Manageriale", hours: 24, provider: "Academy esterna", costPerPerson: 900 }),
    c({ title: "Inglese business B2", category: "Lingue", hours: 40, mode: "online", provider: "Scuola di lingue", costPerPerson: 650 }),
    c({ title: "Comunicazione efficace", category: "Soft skill", hours: 8, provider: "Academy esterna", costPerPerson: 280 }),
  ];
  const [generale, aggiornamento, soccorso, antincendio, privacy, excel, leadership, inglese, comunicazione] = courses;
  const sessions: Session[] = [];
  const certificates: Certificate[] = [];
  const edition = (course: Course, start: string, who: PersonLite[], status: Session["status"], extra: Partial<Session> = {}) => {
    const s: Session = {
      id: uid("se"),
      courseId: course.id,
      start,
      end: course.hours > 8 ? new Date(Date.parse(start) + 2 * 86_400_000).toISOString().slice(0, 10) : start,
      location: course.mode === "aula" ? "Sede di Milano" : course.mode === "e-learning" ? "Piattaforma e-learning" : "Online",
      trainer: course.provider === "Interno" ? "RSPP aziendale" : course.provider,
      status,
      participants: who.map((p) => ({ userId: p.id, present: status === "completata" ? rnd(course.id + p.id) > 0.06 : false, passed: true })),
      updatedAt: now,
      ...extra,
    };
    sessions.push(s);
    if (status === "completata") certificates.push(...certificatesFor(s, course, certificates));
  };
  const back = (months: number) => addMonths(now, -months);
  // most people did the general course years ago, some are missing it (new hires)
  edition(generale, back(40), active.filter((p) => rnd("g" + p.id) > 0.12), "completata");
  edition(aggiornamento, back(63), active.filter((p) => rnd("a" + p.id) < 0.12), "completata");
  edition(aggiornamento, back(58), active.filter((p) => { const r = rnd("a" + p.id); return r >= 0.12 && r < 0.35; }), "completata");
  edition(aggiornamento, back(20), active.filter((p) => { const r = rnd("a" + p.id); return r >= 0.35 && r < 0.8; }), "completata");
  const prod = active.filter((p) => p.team === prodTeam);
  edition(soccorso, back(35), prod.filter((p) => rnd("s" + p.id) < 0.5), "completata");
  edition(soccorso, back(14), prod.filter((p) => { const r = rnd("s" + p.id); return r >= 0.5 && r < 0.85; }), "completata");
  edition(antincendio, back(30), prod.filter((p) => rnd("f" + p.id) < 0.7), "completata");
  edition(privacy, back(23), active.filter((p) => rnd("p" + p.id) < 0.5), "completata");
  edition(privacy, back(8), active.filter((p) => { const r = rnd("p" + p.id); return r >= 0.5 && r < 0.9; }), "completata");
  edition(excel, back(5), active.filter((p) => rnd("e" + p.id) < 0.15), "completata");
  edition(comunicazione, back(3), active.filter((p) => rnd("c" + p.id) < 0.12), "completata");
  // planned
  edition(leadership, addMonths(now, 1), active.filter((p) => rnd("l" + p.id) < 0.1), "pianificata");
  edition(inglese, addMonths(now, 2), active.filter((p) => rnd("i" + p.id) < 0.12), "pianificata");

  const plan: TrainingPlan = {
    id: uid("pl"),
    year,
    title: `Piano formativo ${year}`,
    budget: 0,
    status: "bozza",
    items: [leadership, inglese, excel].map((course, i) => {
      const s = sessions.find((x) => x.courseId === course.id && x.status === "pianificata");
      const userIds = s ? s.participants.map((a) => a.userId) : active.filter((p) => rnd("x" + course.id + p.id) < 0.1).map((p) => p.id);
      return {
        id: uid("pi"),
        courseId: course.id,
        userIds,
        quarter: ((i % 4) + 1) as 1 | 2 | 3 | 4,
        reason: i === 0 ? ("sviluppo" as const) : ("competenze" as const),
        cost: (course.costPerPerson ?? 0) * userIds.length,
        status: s ? ("pianificato" as const) : ("da pianificare" as const),
        sessionId: s?.id,
      };
    }),
    updatedAt: now,
  };
  // budget: what is planned plus room for the obligations still to cover, rounded to 5.000 €
  plan.budget = Math.max(10000, Math.ceil((plan.items.reduce((a, i) => a + i.cost, 0) * 1.4) / 5000) * 5000);
  return { courses, sessions, certificates, plan };
}
