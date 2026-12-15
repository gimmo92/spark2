import { localeTag, tr, type PersonContext, type PersonSection } from "@spark/core";
import { planStatusLabel, type CareerPlan } from "./careers";
import { readinessLabel, type SuccessionPlan } from "./succession";

/** Person page: career plans and the roles the person is a designated successor for. */
export function skillsPerson(ctx: PersonContext): PersonSection[] {
  const plans = ((ctx.data.careerPlans ?? []) as CareerPlan[]).filter((p) => p.userId === ctx.user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const succession = ((ctx.data.successionPlans ?? []) as SuccessionPlan[]).flatMap((p) => {
    const s = p.successors.find((x) => x.userId === ctx.user.id);
    return s ? [{ role: p.role, readiness: s.readiness, critical: p.critical }] : [];
  });
  const items = [
    ...plans.slice(0, 3).map((p) => {
      const done = p.actions.filter((a) => a.status === "fatto").length;
      return {
        label: tr("Piano di carriera → {0}", [p.targetRole]),
        sub: [tr(planStatusLabel(p.status)), p.targetDate && tr("pronto entro {0}", [new Date(`${p.targetDate}T00:00:00`).toLocaleDateString(localeTag())]), tr("{0}/{1} azioni", [done, p.actions.length])].filter(Boolean).join(" · "),
        bar: p.actions.length ? (done / p.actions.length) * 100 : undefined,
        href: `/competenze/piani-carriera?id=${encodeURIComponent(p.id)}`,
      };
    }),
    ...succession.map((s) => ({
      label: tr("Successore per {0}", [s.role]),
      sub: s.critical ? tr("Ruolo critico") : undefined,
      value: tr(readinessLabel(s.readiness)),
      href: "/competenze/successione",
    })),
  ];
  return items.length ? [{ id: "carriera", title: tr("Carriera e successione"), items }] : [];
}
