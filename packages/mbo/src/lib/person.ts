import { localeTag, tr, type PersonContext, type PersonSection } from "@spark/core";
import { hasActuals, itemDef, payoutFor, schedaScore, statusLabel, type MboOptions, type ObjectiveDef, type Scheda } from "./mbo";

const MAX_SCHEDE = 4;
const money = (n: number, currency = "EUR") => n.toLocaleString(localeTag(), { style: "currency", currency, maximumFractionDigits: 0 });

/** Person page: the person's schede with payout, the bonus and the objectives of the latest scheda. */
export function mboPerson(ctx: PersonContext): PersonSection[] {
  const opts = (ctx.options ?? {}) as MboOptions;
  const catalog = (ctx.data.objectives ?? []) as ObjectiveDef[];
  const mbo = (ctx.data.settings ?? []).find((d) => d.id === "mbo") as { globalThresholdId?: string; globalThresholdActual?: number } | undefined;
  const gate = { objectiveId: mbo?.globalThresholdId, actual: mbo?.globalThresholdActual };
  const schede = ((ctx.data.schede ?? []) as Scheda[])
    .filter((s) => s.assigneeIds.includes(ctx.user.id) && s.status !== "archiviata")
    .sort((a, b) => b.cycle.localeCompare(a.cycle) || (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  if (!schede.length) return [];
  const view = (id: string) => (opts.schedaViewHref ? opts.schedaViewHref(id) : `/mbo/schede/${id}/vista`);
  const latest = schede[0];
  const score = (s: Scheda) => (hasActuals(s) ? schedaScore(catalog, s, gate) : null);
  const bonus = opts.bonusOf?.(ctx.user);
  const currency = opts.bonusCurrencyOf?.(ctx.user) ?? "EUR";
  const latestScore = score(latest);

  const sections: PersonSection[] = [
    {
      id: "mbo-schede",
      title: tr("Schede MBO"),
      href: "/mbo/schede",
      items: [
        ...schede.slice(0, MAX_SCHEDE).map((s) => {
          const p = score(s);
          return {
            label: s.name,
            sub: tr("{0} · {1} · {2} obiettivi", [s.cycle, statusLabel(s.status), s.items.length]),
            value: p == null ? tr("Senza consuntivi") : `${p}%`,
            tone: p == null ? ("grey" as const) : undefined,
            bar: p ?? undefined,
            href: view(s.id),
          };
        }),
        ...(bonus
          ? [
              { label: tr("Bonus target"), value: money(bonus, currency) },
              ...(latestScore != null ? [{ label: tr("Bonus maturato · {0}", [latest.cycle]), value: money((bonus * latestScore) / 100, currency), tone: "green" as const }] : []),
            ]
          : []),
      ],
    },
  ];
  const objectives = latest.items.flatMap((it) => {
    const def = itemDef(catalog, it);
    if (!def) return [];
    const p = it.actual == null ? null : Math.round(payoutFor(def, it.actual));
    return [
      {
        label: def.name,
        sub: tr("Peso {0}%", [it.weight]) + (it.actual != null ? ` · ${tr("consuntivo {0}", [it.actual.toLocaleString(localeTag())])}` : ""),
        value: p == null ? "—" : `${p}%`,
        tone: p == null ? ("grey" as const) : p === 0 ? ("red" as const) : undefined,
      },
    ];
  });
  if (objectives.length) sections.push({ id: "mbo-obiettivi", title: tr("Obiettivi · {0}", [latest.name]), href: view(latest.id), items: objectives });
  return sections;
}
