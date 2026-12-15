import { tr, type PersonContext, type PersonSection } from "@spark/core";
import type { Appraisal } from "./appraisal";
import type { ReportDTO } from "./report";

const MAX = 4;

/** Person page: the person's results in the latest appraisals (from the report route, so only if the viewer may see them). */
export async function appraisalPerson(ctx: PersonContext): Promise<PersonSection[]> {
  const mine = ((ctx.data.appraisals ?? []) as Appraisal[])
    .filter((a) => a.status !== "bozza" && a.evaluateeIds.includes(ctx.user.id))
    .sort((a, b) => b.startDate.localeCompare(a.startDate))
    .slice(0, MAX);
  if (!mine.length) return [];
  const reports = await Promise.all(
    mine.map(async (a) => {
      const r = await fetch(`/api/appraisal/report?id=${encodeURIComponent(a.id)}`, { cache: "no-store" });
      return r.ok ? ((await r.json()) as ReportDTO) : null;
    }),
  );
  const items = reports.flatMap((r) => {
    const p = r?.people.find((x) => x.id === ctx.user.id);
    if (!r || !p) return [];
    const final = p.result.final;
    return [
      {
        label: r.appraisal.title,
        sub: [p.result.potential && tr("Potenziale {0}", [p.result.potential]), tr("{0}/{1} schede completate", [p.result.completed, p.result.total])].filter(Boolean).join(" · "),
        value: final == null ? tr("In corso") : `${Math.round(final)}/100`,
        tone: final == null ? ("grey" as const) : undefined,
        bar: final ?? undefined,
        href: `/valutazioni/report?id=${encodeURIComponent(r.appraisal.id)}&persona=${encodeURIComponent(p.id)}`,
      },
    ];
  });
  return items.length ? [{ id: "valutazioni", title: tr("Valutazioni"), href: "/valutazioni", items }] : [];
}
