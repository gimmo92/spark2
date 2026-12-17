"use client";

/**
 * Carlo Gavazzi: "Incentive Plan – Calculation" view of a scheda, laid out like the client's Excel bonus sheets
 * (one column block per objective: Objective / % of target / Bonus / payout %, levels around the Targets row,
 * Actual row, "Paid out" total). Labels stay in English as in their sheets.
 * The target bonus (amount + currency) comes from the person's user record: extra user fields
 * `bonusTarget` / `bonusCurrency` declared in src/spark.config.ts (Modifica utente).
 */
import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Pencil, Printer } from "lucide-react";
import { GhostButton, Tooltip, fullName, useOrg } from "@spark/core";
import {
  activityDef,
  activityKind,
  activityProgress,
  activityValue,
  activityWeight,
  cycleLabel,
  formatValue,
  globalGateMet,
  itemDef,
  payoutFor,
  relativeRows,
  SendLetterButton,
  thresholdMet,
  typeOf,
  useMbo,
  type Level,
  type Activity,
  type ObjectiveDef,
  type SchedaItem,
} from "@spark/mbo";
import { localeTag, tr } from "@spark/core";

const NAVY = "bg-[#1f3864] text-white";
const BAND = "bg-[#dbe5f1] font-bold";
const BLUE = "text-[#1d1dd9]";

const nf = (n: number, digits = 0) =>
  n.toLocaleString(localeTag(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const pct = (n: number, digits = 0) => `${nf(n, digits)}%`;

/** "2026" → "FY 2026/27" (their fiscal year runs April–March); other cycles keep their label. */
const fyLabel = (cycle: string) =>
  /^\d{4}$/.test(cycle)
    ? `FY ${cycle}/${String((Number(cycle) + 1) % 100).padStart(2, "0")}`
    : cycleLabel(cycle);

/** The level paying 100% (or the closest one): the "Targets" row. */
function targetIndex(levels: Level[]) {
  if (!levels.length) return -1;
  let best = 0;
  levels.forEach((l, i) => {
    if (Math.abs(l.payout - 100) < Math.abs(levels[best].payout - 100))
      best = i;
  });
  return best;
}

/** Objective value as in their sheets: whole numbers from 100 up, two decimals below; other types in words. */
function objValue(def: ObjectiveDef, v: number) {
  if (typeOf(def) === "quantitativo")
    return nf(v, Math.abs(v) >= 100 || Number.isInteger(v) ? 0 : 2);
  return formatValue(def, v);
}

interface Cell {
  obj: string;
  ofTarget?: string;
  bonus?: string;
  payout?: string;
}

interface Column {
  item: SchedaItem;
  def: ObjectiveDef;
  below: Cell[];
  target?: Cell;
  above: Cell[];
  actual: Cell;
  targetValue?: string;
  actualValue?: string;
  payout: number;
  amount?: number;
}

export function IncentivePlanSheet() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { schede, objectives, users, hydrated, globalGate, canEditScheda } =
    useMbo();
  const { buForTeam } = useOrg();
  const [personId, setPersonId] = useState<string>();
  const s = schede.find((x) => x.id === id);
  const sheetRef = useRef<HTMLDivElement>(null);

  // print: shrink the sheet so all objective columns fit one landscape page
  useEffect(() => {
    const fit = () => {
      const el = sheetRef.current;
      if (!el) return;
      el.style.zoom = "";
      const width = el.scrollWidth;
      const page = 1050; // A4 landscape at 96 dpi minus the 8 mm margins
      if (width > page) el.style.zoom = String(page / width);
    };
    const reset = () => sheetRef.current && (sheetRef.current.style.zoom = "");
    window.addEventListener("beforeprint", fit);
    window.addEventListener("afterprint", reset);
    return () => {
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("afterprint", reset);
    };
  }, []);

  if (!hydrated) return <div className="card h-40 animate-pulse" />;
  if (!s)
    return (
      <div className="card px-5 py-10 text-center text-[13px] text-muted">
        {tr("Scheda non trovata.")}{" "}
        <Link
          href="/mbo/schede"
          className="font-semibold text-brand hover:underline"
        >
          {tr("Torna alle schede")}
        </Link>
      </div>
    );

  const people = s.assigneeIds
    .map((uid) => users.find((u) => u.id === uid))
    .filter((u) => !!u);
  // one plan per person: with several assignees, the sheet shows the one picked here
  const first = people.find((p) => p.id === personId) ?? people[0];
  const bu = first?.team ? buForTeam(first.team) : undefined;
  const rawAmount = first?.extra?.bonusTarget;
  const amount =
    rawAmount === undefined ||
    rawAmount === "" ||
    Number.isNaN(Number(rawAmount))
      ? undefined
      : Number(rawAmount);
  const currency = String(first?.extra?.bonusCurrency || "CHF");
  const gateOk =
    globalGateMet(objectives, globalGate) && thresholdMet(objectives, s);
  const money = (weight: number, payout: number) =>
    amount != null ? nf((amount * weight * payout) / 10000, 1) : "—";

  const columns: Column[] = s.items.flatMap((item): Column[] => {
    const def = itemDef(objectives, item);
    if (!def) return [];
    const payout = gateOk ? payoutFor(def, item.actual) : 0;
    const w = item.weight;

    // project with levels per activity: one row per activity under the Targets row
    if (typeOf(def) === "progetto" && def.activityLevels) {
      const m = { done: item.done, values: item.values };
      return [
        {
          item,
          def,
          below: [],
          target: {
            obj: "100,0",
            ofTarget: "100,0%",
            bonus: money(w, 100),
            payout: "100%",
          },
          above: (def.activities ?? []).map((a) => {
            const ad = activityDef(def, a);
            const p = payoutFor(ad, activityValue(a, m));
            return {
              obj: a.title,
              ofTarget: pct(activityWeight(def, a), 1),
              bonus: money((w * activityWeight(def, a)) / 100, p),
              payout: pct(p),
            };
          }),
          actual:
            item.actual != null
              ? {
                  obj: nf(item.actual, 1),
                  bonus: money(w, payout),
                  payout: pct(payout),
                }
              : { obj: "-", bonus: "-" },
          targetValue: "Enclosed list",
          actualValue: item.actual != null ? pct(item.actual, 1) : undefined,
          payout,
          amount: amount != null ? (amount * w * payout) / 10000 : undefined,
        },
      ];
    }

    const levels = [...def.levels].sort((a, b) =>
      typeOf(def) === "data" ? b.target - a.target : a.target - b.target,
    );
    // levels relative to last year's actual: the target row is the scale's target (whatever it pays)
    const rel =
      def.relative && def.levels.length
        ? relativeRows(def.relative, def.base ?? 0)
        : undefined;
    const relTarget = rel?.find((x) => x.isTarget);
    const ti = relTarget
      ? levels.findIndex((l) => l.target === relTarget.target)
      : targetIndex(levels);
    const tv = ti >= 0 ? levels[ti].target : undefined;
    const ofTarget = (v: number) =>
      tv && typeOf(def) !== "data" && typeOf(def) !== "onoff"
        ? pct((v / tv) * 100, 1)
        : undefined;
    // levels relative to last year's actual: the % column shows the % each level is set at
    // (target = 108% of last year, upper levels = 110%, 112%… of the target), as in their sheets
    // (fixed-value levels: their % of the target)
    const levelPct = (l: Level) => {
      const r = rel?.find((x) => x.target === l.target);
      return r && r.of !== "value"
        ? pct(r.pct, Number.isInteger(r.pct) ? 0 : 1)
        : ofTarget(l.target);
    };
    const cell = (l: Level): Cell => ({
      obj: objValue(def, l.target),
      ofTarget: levelPct(l),
      bonus: money(w, l.payout),
      payout: pct(l.payout),
    });
    return [
      {
        item,
        def,
        below: levels.slice(0, Math.max(ti, 0)).map(cell),
        target: ti >= 0 ? cell(levels[ti]) : undefined,
        above: levels.slice(ti + 1).map(cell),
        actual:
          item.actual != null
            ? {
                obj: objValue(def, item.actual),
                ofTarget: ofTarget(item.actual),
                bonus: money(w, payout),
                payout: pct(payout),
              }
            : { obj: "-", bonus: "-" },
        // projects: the tasks are listed below the grid
        targetValue: typeOf(def) === "progetto" && def.activities?.length ? "Enclosed list" : tv != null ? objValue(def, tv) : undefined,
        actualValue:
          item.actual != null ? objValue(def, item.actual) : undefined,
        payout,
        amount: amount != null ? (amount * w * payout) / 10000 : undefined,
      },
    ];
  });

  const maxBelow = Math.max(0, ...columns.map((c) => c.below.length));
  const maxAbove = Math.max(0, ...columns.map((c) => c.above.length));
  const totalPayout = columns.reduce(
    (sum, c) => sum + (c.item.weight * c.payout) / 100,
    0,
  );
  const totalAmount = amount != null ? (amount * totalPayout) / 100 : undefined;
  const measured = columns.some((c) => c.item.actual != null);

  const td = "px-2 py-[3px] text-right tabular-nums whitespace-nowrap";
  const small = "text-[10.5px]";
  const blockStart = "border-l-2 border-[#1f3864]";
  const cells = (c: Cell | undefined, band = false) => (
    <>
      <td
        className={`${td} ${blockStart} ${c && c.ofTarget === undefined && c.obj.length > 12 ? "text-left" : ""}`}
      >
        {c?.obj ?? ""}
      </td>
      <td className={`${td} ${band ? "" : small}`}>{c?.ofTarget ?? ""}</td>
      <td className={td}>{c?.bonus ?? ""}</td>
      <td className={`${td} ${band ? "" : small}`}>{c?.payout ?? ""}</td>
    </>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link
          href="/mbo/schede"
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-muted hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> {tr("Schede obiettivo")}
        </Link>
        <div className="flex items-center gap-1.5">
          <Tooltip label={tr("Stampa o salva in PDF")}>
            <button
              type="button"
              aria-label={tr("Stampa")}
              onClick={() => window.print()}
              className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink"
            >
              <Printer className="h-4 w-4" />
            </button>
          </Tooltip>
          <SendLetterButton scheda={s} personId={first?.id} />
          {canEditScheda(s) && s.status !== "archiviata" && (
            <GhostButton
              className="inline-flex items-center gap-1.5"
              onClick={() => router.push(`/mbo/schede/${s.id}`)}
            >
              <Pencil className="h-3.5 w-3.5" /> {tr("Modifica scheda")}
            </GhostButton>
          )}
        </div>
      </div>

      <style>
        {
          "@media print { @page { size: A4 landscape; margin: 8mm; } html, body { background: #fff !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }"
        }
      </style>
      <div
        ref={sheetRef}
        className="card overflow-hidden p-5 text-[12.5px] text-black print:overflow-visible print:rounded-none print:border-0 print:p-0 print:!shadow-none"
      >
        {/* heading + individual performance */}
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <h1 className="text-[20px] font-extrabold leading-tight">
              {bu ? `${bu} ` : ""}Incentive Plan {fyLabel(s.cycle)} -
              Calculation
            </h1>
            <dl className="mt-3 grid grid-cols-[110px_1fr] gap-x-4 gap-y-1.5 text-[13.5px] font-bold">
              <dt>Company:</dt>
              <dd className={BLUE}>{first?.company || "—"}</dd>
              <dt>Name:</dt>
              <dd className={BLUE}>
                {people.length > 1 ? (
                  <>
                    <select
                      className="h-6 rounded border border-[#c9d3e3] bg-white px-1 text-[13px] font-bold outline-none focus:border-brand print:hidden"
                      value={first?.id}
                      onChange={(e) => setPersonId(e.target.value)}
                      aria-label={tr("Persona della scheda")}
                    >
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {fullName(p)}
                        </option>
                      ))}
                    </select>
                    <span className="hidden print:inline">
                      {first ? fullName(first) : "—"}
                    </span>
                  </>
                ) : first ? (
                  fullName(first)
                ) : (
                  "—"
                )}
              </dd>
              <dt>Currency:</dt>
              <dd className={BLUE}>{currency} (for bonus)</dd>
              <dt>Target bonus:</dt>
              <dd className={BLUE}>
                {amount != null ? (
                  `${nf(amount, 1)} ${currency} at 100%`
                ) : (
                  <span className="font-semibold text-muted">
                    {tr("non impostato (Modifica utente)")}
                  </span>
                )}
              </dd>
            </dl>
          </div>

          <div className="flex flex-wrap items-start gap-6">
            <table className="border-2 border-black text-[12.5px]">
              <thead>
                <tr className={NAVY}>
                  <th className="px-2.5 py-1 text-left font-bold">
                    Individual performance
                  </th>
                  <th className="border-l border-white/40 px-2.5 py-1 font-bold">
                    Last year
                  </th>
                  <th className="border-l border-white/40 px-2.5 py-1 font-bold">
                    Targets
                  </th>
                  <th className="border-l border-white/40 px-2.5 py-1 font-bold">
                    Actual
                  </th>
                </tr>
              </thead>
              <tbody>
                {columns.map((c) => (
                  <tr key={c.item.id} className="border-t border-[#bfbfbf]">
                    <td className="max-w-[240px] truncate px-2.5 py-0.5 font-bold">
                      {c.def.name}
                    </td>
                    {/* last year's actual of the objective (entered in the sheet when its levels use it) */}
                    <td className="border-l border-[#bfbfbf] px-2.5 py-0.5 text-right tabular-nums">
                      {c.def.base != null && c.def.base > 0
                        ? objValue(c.def, c.def.base)
                        : "—"}
                    </td>
                    <td
                      className={`border-l border-[#bfbfbf] px-2.5 py-0.5 text-right tabular-nums ${c.targetValue === "Enclosed list" ? `${BLUE} text-center font-bold` : ""}`}
                    >
                      {c.targetValue ?? "—"}
                    </td>
                    <td className="border-l border-[#bfbfbf] px-2.5 py-0.5 text-right font-bold tabular-nums text-[#e00000]">
                      {c.actualValue ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* the person's target bonus (100%), top right as in their sheets */}
            <table className="border-2 border-black text-[12.5px]">
              <thead>
                <tr className={NAVY}>
                  <th className="px-3 py-1 text-center font-bold leading-tight">
                    Individual
                    <br />
                    Bonus
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td
                    className={`px-3 py-0.5 text-right font-bold tabular-nums ${BLUE}`}
                  >
                    {amount != null ? nf(amount, 1) : "—"}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* calculation grid */}
        {columns.length === 0 ? (
          <p className="mt-6 text-center text-[12.5px] text-muted">
            {tr("La scheda non ha ancora obiettivi.")}
          </p>
        ) : (
          <div className="thin-scroll mt-6 overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-max border-collapse text-[12px]">
              <thead>
                <tr className={NAVY}>
                  <th className="w-[110px] px-2 py-2" />
                  {columns.map((c) => (
                    <th
                      key={c.item.id}
                      colSpan={4}
                      className={`${blockStart} border-white/40 px-3 py-1.5 text-center text-[13px] font-bold leading-tight`}
                    >
                      {pct(c.item.weight, 1)}
                      <br />
                      <span className="block max-w-[340px] truncate">
                        {c.def.name}
                      </span>
                    </th>
                  ))}
                </tr>
                <tr className="border-b border-black text-[10.5px] font-semibold">
                  <th />
                  {columns.map((c) => (
                    <SubHeader key={c.item.id} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: maxBelow }, (_, r) => (
                  <tr key={`b${r}`}>
                    <td />
                    {columns.map((c) => {
                      const k = r - (maxBelow - c.below.length);
                      return (
                        <Fragment key={c.item.id}>
                          {cells(k >= 0 ? c.below[k] : undefined)}
                        </Fragment>
                      );
                    })}
                  </tr>
                ))}
                <tr className={`${BAND} border-y border-black`}>
                  <td className="px-2 py-1 text-center">Targets</td>
                  {columns.map((c) => (
                    <Fragment key={c.item.id}>{cells(c.target, true)}</Fragment>
                  ))}
                </tr>
                {Array.from({ length: maxAbove }, (_, r) => (
                  <tr key={`a${r}`}>
                    <td />
                    {columns.map((c) => (
                      <Fragment key={c.item.id}>{cells(c.above[r])}</Fragment>
                    ))}
                  </tr>
                ))}
                <tr className="h-2">
                  <td colSpan={1 + columns.length * 4} />
                </tr>
                <tr
                  className={`${BAND} border-y-2 border-black text-[#1f3864]`}
                >
                  <td className="px-2 py-1 text-center">Actual</td>
                  {columns.map((c) => (
                    <Fragment key={c.item.id}>{cells(c.actual, true)}</Fragment>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}

        <EnclosedLists columns={columns} />

        {!gateOk && (
          <p className="mt-3 text-[12px] font-semibold text-[#e00000]">
            Threshold not reached: no bonus is paid out for this plan.
          </p>
        )}

        <div className="mt-4 flex justify-end">
          <div className="inline-flex items-center gap-4 border-2 border-[#1f3864] px-3 py-1.5 text-[13.5px] font-bold">
            <span className={BLUE}>Paid out &gt;&gt;&gt;</span>
            <span className="tabular-nums">
              {measured ? pct(totalPayout, 1) : "—"}
            </span>
            <span className="tabular-nums">
              {measured && totalAmount != null
                ? `${nf(totalAmount, 1)} ${currency}`
                : "—"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function SubHeader() {
  return (
    <>
      <th className="border-l-2 border-[#1f3864] px-2 pb-0.5 pt-1.5 text-center">
        Objective
      </th>
      <th className="px-2 pb-0.5 pt-1.5 text-center">%</th>
      <th className="px-2 pb-0.5 pt-1.5 text-center">Bonus</th>
      <th className="px-2 pb-0.5 pt-1.5 text-center">%</th>
    </>
  );
}

/** "Enclosed list" of the project objectives: their tasks, how each is measured, weight and where it stands. */
function EnclosedLists({ columns }: { columns: Column[] }) {
  const projects = columns.filter((c) => typeOf(c.def) === "progetto" && (c.def.activities ?? []).length);
  if (!projects.length) return null;
  const th = "px-2 py-1 font-bold";
  return (
    <div className="mt-6 space-y-4 break-inside-avoid">
      {projects.map((c) => {
        const d = c.def;
        const m = { done: c.item.done, values: c.item.values };
        const withLevels = !!d.activityLevels;
        const acts = d.activities ?? [];
        return (
          <table key={c.item.id} className="w-full border-collapse border-2 border-black text-[12px]">
            <thead>
              <tr className={NAVY}>
                <th colSpan={withLevels ? 7 : 6} className="px-2.5 py-1 text-left text-[13px] font-bold">
                  Enclosed list · {d.name} <span className="font-semibold opacity-80">({pct(c.item.weight, 1)})</span>
                </th>
              </tr>
              <tr className="border-b border-black bg-[#dbe5f1] text-[10.5px]">
                <th className={`${th} w-8 text-right`}>#</th>
                <th className={`${th} text-left`}>Task</th>
                <th className={`${th} text-left`}>Measure</th>
                <th className={`${th} text-right`}>Weight</th>
                <th className={`${th} text-right`}>Actual</th>
                <th className={`${th} text-right`}>Progress</th>
                {withLevels && <th className={`${th} text-right`}>Payout</th>}
              </tr>
            </thead>
            <tbody>
              {acts.map((a, i) => {
                const progress = activityProgress(a, m) * 100;
                const value = activityValue(a, m);
                const payout = withLevels ? payoutFor(activityDef(d, a), value) : undefined;
                return (
                  <tr key={a.id} className="border-t border-[#bfbfbf]">
                    <td className="px-2 py-[3px] text-right tabular-nums text-muted">{i + 1}</td>
                    <td className="px-2 py-[3px] font-semibold">{a.title}</td>
                    <td className="px-2 py-[3px] text-muted">{measureOf(a)}</td>
                    <td className="px-2 py-[3px] text-right tabular-nums">{pct(activityWeight(d, a), 1)}</td>
                    <td className="px-2 py-[3px] text-right tabular-nums">{actualOf(a, value)}</td>
                    <td className="px-2 py-[3px] text-right">
                      <span className="inline-flex items-center gap-2">
                        <span className="h-1.5 w-16 rounded-full bg-[#e5e9f0]">
                          <span className={`block h-1.5 rounded-full ${progress >= 100 ? "bg-[#1f9d6b]" : "bg-[#1f3864]"}`} style={{ width: `${progress}%` }} />
                        </span>
                        <span className="w-10 tabular-nums">{pct(progress)}</span>
                      </span>
                    </td>
                    {withLevels && <td className="px-2 py-[3px] text-right font-bold tabular-nums">{payout != null ? pct(payout) : "—"}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        );
      })}
    </div>
  );
}

/** How a task is measured, in the sheet's words. */
function measureOf(a: Activity) {
  const kind = activityKind(a);
  if (kind === "onoff") return "Done / not done";
  if (kind === "pct") return "% completion";
  return `KPI · target ${a.target != null ? nf(a.target, Number.isInteger(a.target) ? 0 : 2) : "—"}${a.unit ? ` ${a.unit}` : ""}`;
}

function actualOf(a: Activity, v: number | undefined) {
  const kind = activityKind(a);
  if (kind === "onoff") return v === 1 ? <span className="font-bold text-[#1f9d6b]">Done</span> : <span className="text-muted">Open</span>;
  if (v == null) return "—";
  return kind === "pct" ? pct(v) : `${nf(v, Number.isInteger(v) ? 0 : 2)}${a.unit ? ` ${a.unit}` : ""}`;
}
