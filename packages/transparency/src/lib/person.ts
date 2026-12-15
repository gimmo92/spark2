import { localeTag, tr, type PersonContext, type PersonSection } from "@spark/core";
import type { PayAnalysisDoc } from "../store";
import { CompensationAnalysis } from "./analysis/CompensationAnalysis";

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const eur = (n: number) => n.toLocaleString(localeTag(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

/** Person page: pay in the latest uploaded payroll file, matched by first + last name (only for who may read pay data). */
export function transparencyPerson(ctx: PersonContext): PersonSection[] {
  const latest = ([...(ctx.data.payAnalyses ?? [])] as PayAnalysisDoc[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!latest) return [];
  const names = new Set([norm(`${ctx.user.firstName} ${ctx.user.lastName}`), norm(`${ctx.user.lastName} ${ctx.user.firstName}`)]);
  const e = (CompensationAnalysis.fromSnapshot(latest.snapshot)?.employees ?? []).find((x) => names.has(norm([x.firstName, x.lastName].filter(Boolean).join(" ") || x.name || "")));
  if (!e) return [];
  const href = `/trasparenza/dipendente?analisi=${encodeURIComponent(latest.id)}&dip=${e.index}`;
  const items = [
    { label: tr("Retribuzione base (RAL)"), sub: e.partTimePct < 100 ? tr("Part-time {0}% · valore a tempo pieno", [e.partTimePct]) : undefined, value: eur(e.baseSalaryFte), href },
    ...(e.variableComponentsFte ? [{ label: tr("Variabile"), value: eur(e.variableComponentsFte) }] : []),
    { label: tr("Retribuzione totale"), value: eur(e.totalSalaryFte) },
    ...(e.level || e.ccnl ? [{ label: tr("Inquadramento"), value: [e.level && tr("Livello {0}", [e.level]), e.ccnl].filter(Boolean).join(" · ") }] : []),
  ];
  return [{ id: "retribuzione", title: tr("Retribuzione · {0}", [latest.name]), href: `/trasparenza?analisi=${encodeURIComponent(latest.id)}`, items }];
}
