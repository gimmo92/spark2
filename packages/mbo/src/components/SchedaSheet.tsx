"use client";

/**
 * Scheda view (/mbo/schede/[id]/vista): the scheda laid out like a spreadsheet, as the bonus sheets HR keeps
 * in Excel. Heading with the person, a summary of the objectives (last year, target, actual, payout), then one
 * column block per objective (value / % of target / bonus / payout) with its levels around the Target row,
 * the Actual row and the total paid out. Print-friendly (A4 landscape) and **Invia lettera** (a template of
 * Gestione Lettere filled for this scheda, previewed, then emailed to the person).
 * An app may replace this screen with its own (MBO option `schedaViewHref`, e.g. Carlo Gavazzi).
 */
import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Download, FileSignature, Loader2, Pencil, Printer, Send } from "lucide-react";
import { GhostButton, Modal, PrimaryButton, Tooltip, fullName, inputCls, localeTag, pdfUrl, renderLetter, tr, useAccess, useLetterVariables, type User } from "@spark/core";
import {
  activityDef,
  activityValue,
  activityWeight,
  cycleLabel,
  formatValue,
  globalGateMet,
  itemDef,
  payoutFor,
  relativeRows,
  thresholdMet,
  typeOf,
  type Level,
  type ObjectiveDef,
  type Scheda,
  type SchedaItem,
} from "../lib/mbo";
import { useLetterTemplates, useMbo, useMboOptions } from "../store";
import { StatusPill } from "./SchedeTable";

const HEAD = "bg-[#24324a] text-white";
const BAND = "bg-brand-soft font-bold";

const nf = (n: number, digits = 0) => n.toLocaleString(localeTag(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (n: number, digits = 0) => `${nf(n, digits)}%`;

/** The level paying 100% (or the closest one): the "Target" row. */
function targetIndex(levels: Level[]) {
  let best = -1;
  levels.forEach((l, i) => {
    if (best < 0 || Math.abs(l.payout - 100) < Math.abs(levels[best].payout - 100)) best = i;
  });
  return best;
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
  payout: number;
}

function columnsOf(s: Scheda, objectives: ObjectiveDef[], gateOk: boolean, money: (weight: number, payout: number) => string | undefined): Column[] {
  return s.items.flatMap((item): Column[] => {
    const def = itemDef(objectives, item);
    if (!def) return [];
    const payout = gateOk && item.actual != null ? payoutFor(def, item.actual) : 0;
    const w = item.weight;
    const actual: Cell =
      item.actual != null ? { obj: formatValue(def, item.actual), bonus: money(w, payout), payout: pct(payout) } : { obj: "—" };

    // project with levels per activity: one row per activity under the Target row
    if (typeOf(def) === "progetto" && def.activityLevels) {
      const m = { done: item.done, values: item.values };
      return [
        {
          item,
          def,
          below: [],
          target: { obj: "100%", ofTarget: "100%", bonus: money(w, 100), payout: "100%" },
          above: (def.activities ?? []).map((a) => {
            const p = payoutFor(activityDef(def, a), activityValue(a, m));
            return { obj: a.title, ofTarget: pct(activityWeight(def, a), 1), bonus: money((w * activityWeight(def, a)) / 100, p), payout: pct(p) };
          }),
          actual: item.actual != null ? { ...actual, obj: pct(item.actual, 1) } : actual,
          targetValue: tr("Attività del progetto"),
          payout,
        },
      ];
    }

    const type = typeOf(def);
    const levels = [...def.levels].sort((a, b) => (type === "data" ? b.target - a.target : a.target - b.target));
    // levels relative to last year's actual: the target row is the scale's target (whatever it pays)
    const rel = def.relative && def.levels.length ? relativeRows(def.relative, def.base ?? 0) : undefined;
    const relTarget = rel?.find((x) => x.isTarget);
    const ti = relTarget ? levels.findIndex((l) => l.target === relTarget.target) : targetIndex(levels);
    const tv = ti >= 0 ? levels[ti].target : undefined;
    const ofTarget = (v: number) => (tv && type !== "data" && type !== "onoff" ? pct((v / tv) * 100, 1) : undefined);
    const cell = (l: Level): Cell => ({ obj: formatValue(def, l.target), ofTarget: ofTarget(l.target), bonus: money(w, l.payout), payout: pct(l.payout) });
    return [
      {
        item,
        def,
        below: levels.slice(0, Math.max(ti, 0)).map(cell),
        target: ti >= 0 ? cell(levels[ti]) : undefined,
        above: levels.slice(ti + 1).map(cell),
        actual: item.actual != null ? { ...actual, ofTarget: ofTarget(item.actual) } : actual,
        targetValue: tv != null ? formatValue(def, tv) : undefined,
        payout,
      },
    ];
  });
}

export function SchedaSheet() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { schede, objectives, users, hydrated, globalGate, canEditScheda } = useMbo();
  const { bonusOf, bonusCurrencyOf } = useMboOptions();
  const [personId, setPersonId] = useState<string>();
  const sheetRef = useRef<HTMLDivElement>(null);
  const s = schedeFind(schede, id);

  // print: shrink the sheet so every objective block fits one landscape page
  useEffect(() => {
    const fit = () => {
      const el = sheetRef.current;
      if (!el) return;
      el.style.zoom = "";
      const page = 1050; // A4 landscape at 96 dpi minus the 8 mm margins
      if (el.scrollWidth > page) el.style.zoom = String(page / el.scrollWidth);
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
        <Link href="/mbo/schede" className="font-semibold text-brand hover:underline">
          {tr("Torna alle schede")}
        </Link>
      </div>
    );

  const people = s.assigneeIds.map((uid) => users.find((u) => u.id === uid)).filter((u): u is User => !!u);
  // one sheet per person (the bonus is personal): with several assignees, the one picked here
  const person = people.find((p) => p.id === personId) ?? people[0];
  const amount = person && bonusOf ? bonusOf(person) : undefined;
  const currency = (person && bonusCurrencyOf?.(person)) || "€";
  const gateOk = globalGateMet(objectives, globalGate) && thresholdMet(objectives, s);
  const money = (weight: number, payout: number) => (amount != null ? nf((amount * weight * payout) / 10000) : undefined);
  const columns = columnsOf(s, objectives, gateOk, money);
  const withBonus = amount != null;
  const span = withBonus ? 4 : 3;
  const maxBelow = Math.max(0, ...columns.map((c) => c.below.length));
  const maxAbove = Math.max(0, ...columns.map((c) => c.above.length));
  const measured = columns.some((c) => c.item.actual != null);
  const totalPayout = columns.reduce((sum, c) => sum + (c.item.weight * c.payout) / 100, 0);
  const sent = (s.letters ?? []).slice(-3).reverse();

  const td = "border-[#e3e7ee] px-2 py-[3px] text-right tabular-nums whitespace-nowrap";
  const blockStart = "border-l-2 border-l-[#24324a]";
  const cells = (c: Cell | undefined, band = false) => (
    <>
      <td className={`${td} ${blockStart} ${c && c.ofTarget === undefined && c.obj.length > 14 ? "text-left" : ""}`}>{c?.obj ?? ""}</td>
      <td className={`${td} ${band ? "" : "text-[11px] text-muted"}`}>{c?.ofTarget ?? ""}</td>
      {withBonus && <td className={td}>{c?.bonus ?? ""}</td>}
      <td className={`${td} ${band ? "" : "text-[11px]"}`}>{c?.payout ?? ""}</td>
    </>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/mbo/schede" className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-muted hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" /> {tr("Schede obiettivo")}
        </Link>
        <div className="flex items-center gap-1.5">
          <Tooltip label={tr("Stampa o salva in PDF")}>
            <button type="button" aria-label={tr("Stampa")} onClick={() => window.print()} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
              <Printer className="h-4 w-4" />
            </button>
          </Tooltip>
          <SendLetterButton scheda={s} personId={person?.id} />
          {canEditScheda(s) && s.status !== "archiviata" && (
            <PrimaryButton className="inline-flex items-center gap-1.5" onClick={() => router.push(`/mbo/schede/${s.id}`)}>
              <Pencil className="h-3.5 w-3.5" /> {tr("Modifica scheda")}
            </PrimaryButton>
          )}
        </div>
      </div>

      <style>{"@media print { @page { size: A4 landscape; margin: 8mm; } html, body { background: #fff !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }"}</style>
      <div ref={sheetRef} className="card overflow-hidden p-5 text-[12.5px] print:overflow-visible print:rounded-none print:border-0 print:p-0 print:!shadow-none">
        {/* heading + summary */}
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[17px] font-bold leading-tight">{s.name}</h1>
              <StatusPill status={s.status} />
            </div>
            <dl className="mt-3 grid grid-cols-[110px_1fr] gap-x-4 gap-y-1 text-[12.5px]">
              <dt className="text-muted">{tr("Ciclo")}</dt>
              <dd className="font-semibold">{tr(cycleLabel(s.cycle))}</dd>
              <dt className="text-muted">{tr("Persona")}</dt>
              <dd className="font-semibold">
                {people.length > 1 ? (
                  <>
                    <select
                      className="h-6 rounded border border-line bg-white px-1 text-[12.5px] font-semibold outline-none focus:border-brand print:hidden"
                      value={person?.id}
                      onChange={(e) => setPersonId(e.target.value)}
                      aria-label={tr("Persona della scheda")}
                    >
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {fullName(p)}
                        </option>
                      ))}
                    </select>
                    <span className="hidden print:inline">{person ? fullName(person) : "—"}</span>
                  </>
                ) : person ? (
                  fullName(person)
                ) : (
                  "—"
                )}
              </dd>
              <dt className="text-muted">{tr("Società")}</dt>
              <dd className="font-semibold">{person?.company || "—"}</dd>
              {person?.role && (
                <>
                  <dt className="text-muted">{tr("Ruolo")}</dt>
                  <dd className="font-semibold">{person.role}</dd>
                </>
              )}
              {withBonus && (
                <>
                  <dt className="text-muted">{tr("Bonus target")}</dt>
                  <dd className="font-semibold tabular-nums">{tr("{0} al 100%", [`${nf(amount)} ${currency}`])}</dd>
                </>
              )}
            </dl>
          </div>

          <table className="border border-[#c9d1de] text-[12px]">
            <thead>
              <tr className={HEAD}>
                <th className="px-2.5 py-1 text-left font-semibold">{tr("Obiettivo")}</th>
                <th className="border-l border-white/20 px-2.5 py-1 font-semibold">{tr("Peso")}</th>
                <th className="border-l border-white/20 px-2.5 py-1 font-semibold">{tr("Anno precedente")}</th>
                <th className="border-l border-white/20 px-2.5 py-1 font-semibold">{tr("Target")}</th>
                <th className="border-l border-white/20 px-2.5 py-1 font-semibold">{tr("Consuntivo")}</th>
                <th className="border-l border-white/20 px-2.5 py-1 font-semibold">{tr("Payout")}</th>
              </tr>
            </thead>
            <tbody>
              {columns.map((c) => (
                <tr key={c.item.id} className="border-t border-[#e3e7ee]">
                  <td className="max-w-[240px] truncate px-2.5 py-0.5 font-semibold">{c.def.name}</td>
                  <td className="border-l border-[#e3e7ee] px-2.5 py-0.5 text-right tabular-nums">{pct(c.item.weight)}</td>
                  <td className="border-l border-[#e3e7ee] px-2.5 py-0.5 text-right tabular-nums">{c.def.base != null && c.def.base > 0 ? formatValue(c.def, c.def.base) : "—"}</td>
                  <td className="border-l border-[#e3e7ee] px-2.5 py-0.5 text-right tabular-nums">{c.targetValue ?? "—"}</td>
                  <td className="border-l border-[#e3e7ee] px-2.5 py-0.5 text-right font-semibold tabular-nums">{c.item.actual != null ? c.actual.obj : "—"}</td>
                  <td className="border-l border-[#e3e7ee] px-2.5 py-0.5 text-right font-semibold tabular-nums">{c.item.actual != null ? pct(c.payout) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* calculation grid */}
        {columns.length === 0 ? (
          <p className="mt-6 text-center text-[12.5px] text-muted">{tr("La scheda non ha ancora obiettivi.")}</p>
        ) : (
          <div className="thin-scroll mt-5 overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-max border-collapse border border-[#c9d1de] text-[12px]">
              <thead>
                <tr className={HEAD}>
                  <th className="w-[96px] px-2 py-2" />
                  {columns.map((c) => (
                    <th key={c.item.id} colSpan={span} className={`${blockStart} px-3 py-1.5 text-center text-[12.5px] font-semibold leading-tight`}>
                      {pct(c.item.weight)}
                      <span className="block max-w-[320px] truncate">{c.def.name}</span>
                    </th>
                  ))}
                </tr>
                <tr className="border-b border-[#c9d1de] bg-canvas text-[10.5px] font-bold uppercase tracking-wide text-muted">
                  <th />
                  {columns.map((c) => (
                    <Fragment key={c.item.id}>
                      <th className={`${blockStart} px-2 py-1 text-center`}>{tr("Valore")}</th>
                      <th className="px-2 py-1 text-center">{tr("% target")}</th>
                      {withBonus && <th className="px-2 py-1 text-center">{tr("Bonus")}</th>}
                      <th className="px-2 py-1 text-center">{tr("Payout")}</th>
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: maxBelow }, (_, r) => (
                  <tr key={`b${r}`} className="border-t border-[#eef1f5]">
                    <td />
                    {columns.map((c) => {
                      const k = r - (maxBelow - c.below.length);
                      return <Fragment key={c.item.id}>{cells(k >= 0 ? c.below[k] : undefined)}</Fragment>;
                    })}
                  </tr>
                ))}
                <tr className={`${BAND} border-y border-[#c9d1de]`}>
                  <td className="px-2 py-1 text-center">{tr("Target")}</td>
                  {columns.map((c) => (
                    <Fragment key={c.item.id}>{cells(c.target, true)}</Fragment>
                  ))}
                </tr>
                {Array.from({ length: maxAbove }, (_, r) => (
                  <tr key={`a${r}`} className="border-t border-[#eef1f5]">
                    <td />
                    {columns.map((c) => (
                      <Fragment key={c.item.id}>{cells(c.above[r])}</Fragment>
                    ))}
                  </tr>
                ))}
                <tr className="h-2">
                  <td colSpan={1 + columns.length * span} />
                </tr>
                <tr className="border-y-2 border-[#24324a] bg-[#eef2f8] font-bold">
                  <td className="px-2 py-1 text-center">{tr("Consuntivo")}</td>
                  {columns.map((c) => (
                    <Fragment key={c.item.id}>{cells(c.actual, true)}</Fragment>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {!gateOk && <p className="mt-3 text-[12px] font-semibold text-red-600">{tr("Soglia non raggiunta: la scheda non matura alcun payout.")}</p>}

        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div className="text-[11.5px] text-muted print:hidden">
            {sent.map((l) => (
              <p key={`${l.template}${l.userId}${l.at}`}>
                {tr("Lettera «{0}» inviata a {1} il {2}", [
                  l.template,
                  (() => {
                    const u = users.find((x) => x.id === l.userId);
                    return u ? fullName(u) : "—";
                  })(),
                  new Date(l.at).toLocaleDateString(localeTag()),
                ])}
              </p>
            ))}
          </div>
          <div className="inline-flex items-center gap-4 border-2 border-[#24324a] px-3 py-1.5 text-[13px] font-bold">
            <span>{tr("Payout totale")}</span>
            <span className="tabular-nums">{measured ? pct(totalPayout, 1) : "—"}</span>
            {withBonus && <span className="tabular-nums">{measured ? `${nf((amount * totalPayout) / 100)} ${currency}` : "—"}</span>}
          </div>
        </div>
      </div>

    </div>
  );
}

const schedeFind = (schede: Scheda[], id?: string) => schede.find((x) => x.id === id);

const ERRORS: Record<string, string> = {
  email_config: "Invio email non configurato.",
  user: "La persona non ha un indirizzo email.",
  forbidden: "Non hai il permesso di inviare lettere.",
  readonly: "Sola lettura durante l'impersonificazione.",
  size: "La lettera è troppo grande per essere inviata.",
};

function base64(bytes: Uint8Array) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * Invia lettera from a scheda: a template of Gestione Lettere filled for this scheda (MBO variables read this
 * scheda, not the person's latest), previewed, downloaded or emailed to the person. Exported so an app's own
 * scheda view (e.g. Carlo Gavazzi's Incentive Plan) can offer it too.
 */
export function SendLetterButton({ scheda, personId, className = "" }: { scheda: Scheda; /** Preselected recipient (default: every assignee). */ personId?: string; className?: string }) {
  const { users } = useMbo();
  const { allowed } = useAccess();
  const [open, setOpen] = useState(false);
  const people = scheda.assigneeIds.map((uid) => users.find((u) => u.id === uid)).filter((u): u is User => !!u);
  if (!allowed("letters.manage") || !people.length) return null;
  return (
    <>
      <GhostButton className={`inline-flex items-center gap-1.5 ${className}`} onClick={() => setOpen(true)}>
        <FileSignature className="h-3.5 w-3.5" /> {tr("Invia lettera")}
      </GhostButton>
      {open && <SendLetterModal scheda={scheda} people={people} initial={personId} onClose={() => setOpen(false)} />}
    </>
  );
}

function SendLetterModal({ scheda, people, initial, onClose }: { scheda: Scheda; people: User[]; initial?: string; onClose: () => void }) {
  const { letters } = useLetterTemplates();
  const { valuesFor } = useLetterVariables();
  const { updateScheda, notify, canEditScheda } = useMbo();
  const [templateId, setTemplateId] = useState(letters[0]?.id ?? "");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initial ? [initial] : people.map((p) => p.id)));
  const [preview, setPreview] = useState<{ userId: string; url: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const template = letters.find((l) => l.id === templateId);
  const previewUser = people.find((p) => picked.has(p.id)) ?? people[0];

  // preview: the letter of the first person picked, regenerated when the template or the person changes
  useEffect(() => {
    if (!template || !previewUser) return;
    let alive = true;
    let url: string | undefined;
    renderLetter(template, valuesFor(previewUser, { schede: scheda.id }))
      .then((bytes) => {
        url = pdfUrl(bytes);
        if (alive) {
          setPreview({ userId: previewUser.id, url });
          setError(null);
        }
        else URL.revokeObjectURL(url);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Impossibile generare la lettera"));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
    // valuesFor changes on every render; the letter depends on the template, the person and the scheda
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template, previewUser?.id, scheda]);

  const send = async () => {
    if (!template) return;
    setBusy("send");
    setError(null);
    const done: string[] = [];
    for (const u of people.filter((p) => picked.has(p.id))) {
      const bytes = await renderLetter(template, valuesFor(u, { schede: scheda.id })).catch(() => null);
      if (!bytes) {
        setError(tr("Impossibile generare la lettera di {0}", [fullName(u)]));
        break;
      }
      const r = await fetch("/api/letters/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: u.id, template: template.name, pdf: base64(bytes) }),
      }).catch(() => null);
      const body = (await r?.json().catch(() => ({}))) as { error?: string };
      if (!r?.ok) {
        setError(tr(ERRORS[body?.error ?? ""] ?? "Invio non riuscito: riprova."));
        break;
      }
      done.push(u.id);
    }
    setBusy(null);
    if (done.length) {
      const at = new Date().toISOString();
      if (canEditScheda(scheda)) updateScheda(scheda.id, { letters: [...(scheda.letters ?? []), ...done.map((userId) => ({ template: template.name, userId, at }))] });
      notify(done.length === 1 ? tr("Lettera inviata") : tr("{0} lettere inviate", [done.length]));
      if (done.length === picked.size) onClose();
    }
  };

  const download = () => {
    if (!preview || !template) return;
    const u = people.find((p) => p.id === preview.userId);
    const a = document.createElement("a");
    a.href = preview.url;
    a.download = `${template.name}${u ? ` - ${fullName(u)}` : ""}.pdf`;
    a.click();
  };

  return (
    <Modal
      title={tr("Invia lettera")}
      onClose={onClose}
      width="max-w-3xl"
      footer={
        <>
          {error && <span className="mr-auto text-[12.5px] font-semibold text-red-600">{tr(error)}</span>}
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <GhostButton className="inline-flex items-center gap-1.5" disabled={!preview} onClick={download}>
            <Download className="h-3.5 w-3.5" /> {tr("Scarica PDF")}
          </GhostButton>
          <PrimaryButton className="inline-flex items-center gap-1.5" disabled={!template || !picked.size || !!busy} onClick={() => void send()}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {picked.size > 1 ? tr("Invia a {0} persone", [picked.size]) : tr("Invia per email")}
          </PrimaryButton>
        </>
      }
    >
      {!letters.length ? (
        <p className="py-6 text-center text-[12.5px] text-muted">
          {tr("Nessun modello di lettera.")}{" "}
          <Link href="/azienda/lettere" className="font-semibold text-brand hover:underline">
            {tr("Gestione Lettere")}
          </Link>
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-[220px_1fr]">
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Modello")}</span>
              <select className={inputCls} value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                {letters.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Destinatari")}</span>
              <div className="space-y-1">
                {people.map((p) => (
                  <label key={p.id} className="flex cursor-pointer items-start gap-2 text-[12.5px]">
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-[var(--color-brand)]"
                      checked={picked.has(p.id)}
                      onChange={() =>
                        setPicked((prev) => {
                          const n = new Set(prev);
                          if (n.has(p.id)) n.delete(p.id);
                          else n.add(p.id);
                          return n;
                        })
                      }
                    />
                    <span className="min-w-0">
                      <span className="block font-semibold">{fullName(p)}</span>
                      <span className="block truncate text-[11.5px] text-muted">{p.email || tr("Nessuna email")}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div className="h-[460px] overflow-hidden rounded-lg border border-line bg-canvas">
            {preview ? (
              <iframe title={tr("Anteprima lettera")} src={`${preview.url}#toolbar=0&navpanes=0`} className="h-full w-full" />
            ) : (
              <div className="grid h-full place-items-center text-muted">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
