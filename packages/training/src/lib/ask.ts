import { PERSON_COLUMNS, personRow, type AskContext, type AskSource, type AskTable } from "@spark/core";
import { MODE_LABEL, certStatus, compliance, sessionCost, sessionHours, type Certificate, type Course, type Session } from "./training";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Training tables of Ask my data: mandatory training, certificates, editions. */
function tables(ctx: AskContext): AskTable[] {
  const courses = (ctx.data.trainingCourses ?? []) as Course[];
  const certs = (ctx.data.trainingCertificates ?? []) as Certificate[];
  const sessions = (ctx.data.trainingSessions ?? []) as Session[];
  const course = new Map(courses.map((c) => [c.id, c]));
  return [
    {
      id: "obblighi_formativi",
      label: "Obblighi formativi",
      hint: "Una riga per persona attiva e corso obbligatorio che deve avere. Stato: Valido, In scadenza (entro 60 giorni), Scaduto, Mancante",
      columns: [
        ...PERSON_COLUMNS,
        { key: "corso", label: "Corso", type: "categoria" },
        { key: "stato", label: "Stato", type: "categoria" },
        { key: "scadenza", label: "Scadenza", type: "data" },
      ],
      rows: compliance(courses, certs, ctx.users, ctx.today).map((c) => ({
        ...personRow(ctx, c.userId),
        corso: course.get(c.courseId)?.title,
        stato: cap(c.status),
        scadenza: c.cert?.expiresAt,
      })),
    },
    {
      id: "attestati",
      label: "Attestati",
      hint: "Una riga per attestato di una persona",
      columns: [
        ...PERSON_COLUMNS,
        { key: "corso", label: "Corso", type: "categoria" },
        { key: "stato", label: "Stato", type: "categoria" },
        { key: "rilascio", label: "Rilasciato il", type: "data" },
        { key: "scadenza", label: "Scadenza", type: "data" },
        { key: "ore", label: "Ore", type: "numero" },
      ],
      rows: certs.map((c) => ({
        ...personRow(ctx, c.userId),
        corso: c.title,
        stato: cap(certStatus(c, ctx.today)),
        rilascio: c.issuedAt,
        scadenza: c.expiresAt,
        ore: c.hours ?? course.get(c.courseId ?? "")?.hours,
      })),
    },
    {
      id: "edizioni_corsi",
      label: "Edizioni dei corsi",
      hint: "Una riga per edizione di un corso",
      columns: [
        { key: "corso", label: "Corso", type: "categoria" },
        { key: "categoria", label: "Categoria", type: "categoria" },
        { key: "modalita", label: "Modalità", type: "categoria" },
        { key: "stato", label: "Stato", type: "categoria" },
        { key: "inizio", label: "Inizio", type: "data" },
        { key: "partecipanti", label: "Partecipanti", type: "numero" },
        { key: "costo", label: "Costo", type: "importo" },
        { key: "ore", label: "Ore erogate", type: "numero", hint: "Ore del corso × presenti, solo edizioni completate" },
      ],
      rows: sessions.map((s) => {
        const c = course.get(s.courseId);
        return {
          corso: c?.title,
          categoria: c?.category,
          modalita: c && MODE_LABEL[c.mode],
          stato: cap(s.status),
          inizio: s.start,
          partecipanti: s.participants.length,
          costo: sessionCost(s, c),
          ore: sessionHours(s, c),
        };
      }),
    },
  ];
}

export const trainingAsk: AskSource = { tables, examples: [{ text: "Chi ha la formazione obbligatoria scaduta o mancante?", collection: "trainingCourses" }] };
