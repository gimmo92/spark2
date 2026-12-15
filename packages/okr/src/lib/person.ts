import { tr, type PersonContext, type PersonSection } from "@spark/core";
import { HEALTH_LABEL, healthOf, okrProgress, type Okr } from "./okr";

const TONE = { completato: "green", in_linea: undefined, a_rischio: "amber", in_ritardo: "red" } as const;

/** Person page: the open OKR the person owns. */
export function okrPerson(ctx: PersonContext): PersonSection[] {
  const mine = ((ctx.data.okrs ?? []) as Okr[]).filter((o) => o.ownerId === ctx.user.id && !o.closed).sort((a, b) => b.cycle.localeCompare(a.cycle));
  const items = mine.slice(0, 6).map((o) => {
    const p = Math.round(okrProgress(o));
    const h = healthOf(o, ctx.today);
    return { label: o.title, sub: `${o.cycle} · ${tr(HEALTH_LABEL[h])}`, value: `${p}%`, tone: TONE[h], bar: p, href: `/okr/dettaglio?id=${encodeURIComponent(o.id)}` };
  });
  return items.length ? [{ id: "okr", title: tr("OKR"), href: "/okr", items }] : [];
}
