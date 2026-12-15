import { localeTag, tr, type PersonContext, type PersonItem, type PersonSection } from "@spark/core";
import { certStatus, compliance, type Certificate, type Course } from "./training";

const TONE = { valido: "green", "in scadenza": "amber", scaduto: "red", mancante: "red" } as const;
const LABEL = { valido: "Valido", "in scadenza": "In scadenza", scaduto: "Scaduto", mancante: "Mancante" } as const;
const date = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(localeTag()) : "");

/** Person page: mandatory training (status of each obligation) and the training done this year. */
export function trainingPerson(ctx: PersonContext): PersonSection[] {
  const courses = (ctx.data.trainingCourses ?? []) as Course[];
  const certs = ((ctx.data.trainingCertificates ?? []) as Certificate[]).filter((c) => c.userId === ctx.user.id);
  const course = new Map(courses.map((c) => [c.id, c]));
  const duties = compliance(courses, certs, [ctx.user], ctx.today);
  const year = ctx.today.slice(0, 4);
  const thisYear = certs.filter((c) => c.issuedAt?.startsWith(year));
  const hours = thisYear.reduce((n, c) => n + (c.hours ?? course.get(c.courseId ?? "")?.hours ?? 0), 0);
  const items: PersonItem[] = [
    ...duties
      .sort((a, b) => Number(a.status === "valido") - Number(b.status === "valido"))
      .map((d) => ({
        label: course.get(d.courseId)?.title ?? "",
        sub: d.cert?.expiresAt ? tr("Scadenza {0}", [date(d.cert.expiresAt)]) : undefined,
        value: tr(LABEL[d.status]),
        tone: TONE[d.status],
      })),
    ...certs
      .filter((c) => !duties.some((d) => d.cert?.id === c.id))
      .sort((a, b) => (b.issuedAt ?? "").localeCompare(a.issuedAt ?? ""))
      .slice(0, 4)
      .map((c) => ({ label: c.title, sub: tr("Rilasciato il {0}", [date(c.issuedAt)]), value: tr(LABEL[certStatus(c, ctx.today)]), tone: TONE[certStatus(c, ctx.today)] })),
  ];
  if (thisYear.length) items.push({ label: tr("Formazione nel {0}", [year]), sub: tr("{0} attestati", [thisYear.length]), value: tr("{0} ore", [hours.toLocaleString(localeTag())]) });
  return items.length ? [{ id: "formazione", title: tr("Formazione"), href: "/formazione/attestati", items }] : [];
}
