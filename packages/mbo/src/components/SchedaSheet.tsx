"use client";

/**
 * Scheda view (/mbo/schede/[id]/vista): the scheda as a spreadsheet, objectives one per row (vertical),
 * with light Excel cues (column letters, row numbers, gridlines). Heading cells (person, cycle, company,
 * role, bonus), figures (total payout, bonus earned, objectives measured, threshold), then per objective:
 * weight, last year, its levels as a ladder (reached ones filled, target outlined), target, actual, % of
 * target, payout, bonus and contribution; a total row. Print-friendly and **Invia lettera** (a template of
 * Gestione Lettere filled for this scheda, previewed, then emailed to the person). A look of its own, not the
 * column blocks of Carlo Gavazzi's Incentive Plan.
 * An app may replace this screen with its own (MBO option `schedaViewHref`, e.g. Carlo Gavazzi).
 */
import { useEffect, useState } from "react";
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
  typeLabel,
  typeOf,
  type Level,
  type ObjectiveDef,
  type Scheda,
  type SchedaItem,
} from "../lib/mbo";
import { useLetterTemplates, useMbo, useMboOptions } from "../store";
import { StatusPill } from "./SchedeTable";

const nf = (n: number, digits = 0) => n.toLocaleString(localeTag(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (n: number, digits = 0) => `${nf(n, digits)}%`;

/** The level paying 100% (or the closest one): the target. */
function targetIndex(levels: Level[]) {
  let best = -1;
  levels.forEach((l, i) => {
    if (best < 0 || Math.abs(l.payout - 100) < Math.abs(levels[best].payout - 100)) best = i;
  });
  return best;
}

interface Step {
  label: string;
  payout: number;
  target?: boolean;
  reached: boolean;
}

interface Row {
  item: SchedaItem;
  def: ObjectiveDef;
  steps: Step[];
  targetValue?: string;
  actual?: string;
  ofTarget?: number;
  payout: number;
  measured: boolean;
}

function rowsOf(s: Scheda, objectives: ObjectiveDef[], gateOk: boolean): Row[] {
  return s.items.flatMap((item): Row[] => {
    const def = itemDef(objectives, item);
    if (!def) return [];
    const measured = item.actual != null;
    const payout = gateOk && measured ? payoutFor(def, item.actual!) : 0;

    // project with levels per activity: one step per activity (its weight and what it pays now)
    if (typeOf(def) === "progetto" && def.activityLevels) {
      const m = { done: item.done, values: item.values };
      return [
        {
          item,
          def,
          steps: (def.activities ?? []).map((a) => {
            const p = payoutFor(activityDef(def, a), activityValue(a, m));
            return { label: `${a.title} · ${pct(activityWeight(def, a))}`, payout: p, reached: p > 0 };
          }),
          targetValue: "100%",
          actual: measured ? pct(item.actual!, 1) : undefined,
          ofTarget: measured ? item.actual : undefined,
          payout,
          measured,
        },
      ];
    }

    const type = typeOf(def);
    const lowerIsBetter = type === "data";
    const levels = [...def.levels].sort((a, b) => (lowerIsBetter ? b.target - a.target : a.target - b.target));
    // levels relative to last year's actual: the target is the scale's target (whatever it pays)
    const rel = def.relative && def.levels.length ? relativeRows(def.relative, def.base ?? 0) : undefined;
    const relTarget = rel?.find((x) => x.isTarget);
    const ti = relTarget ? levels.findIndex((l) => l.target === relTarget.target) : targetIndex(levels);
    const tv = ti >= 0 ? levels[ti].target : undefined;
    const reached = (l: Level) => measured && (lowerIsBetter ? item.actual! <= l.target : item.actual! >= l.target);
    return [
      {
        item,
        def,
        steps: levels.map((l, i) => ({ label: formatValue(def, l.target), payout: l.payout, target: i === ti, reached: reached(l) })),
        targetValue: tv != null ? formatValue(def, tv) : undefined,
        actual: measured ? formatValue(def, item.actual!) : undefined,
        ofTarget: measured && tv && type !== "data" && type !== "onoff" ? (item.actual! / tv) * 100 : undefined,
        payout,
        measured,
      },
    ];
  });
}

const barTone = (p: number) => (p >= 100 ? "bg-emerald-500" : p >= 50 ? "bg-brand" : p > 0 ? "bg-amber-500" : "bg-[#d5dbe5]");
const textTone = (p: number) => (p >= 100 ? "text-emerald-700" : p > 0 ? "text-ink" : "text-muted");

export function SchedaSheet() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { schede, objectives, users, hydrated, globalGate, canEditScheda } = useMbo();
  const { bonusOf, bonusCurrencyOf } = useMboOptions();
  const [personId, setPersonId] = useState<string>();
  const s = schedeFind(schede, id);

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
  const withBonus = amount != null;
  const hasGate = !!s.threshold || !!globalGate?.objectiveId;
  const gateOk = globalGateMet(objectives, globalGate) && thresholdMet(objectives, s);
  const rows = rowsOf(s, objectives, gateOk);
  const measuredCount = rows.filter((r) => r.measured).length;
  const totalWeight = rows.reduce((n, r) => n + r.item.weight, 0);
  const totalPayout = rows.reduce((n, r) => n + (r.item.weight * r.payout) / 100, 0);
  const money = (v: number) => `${nf(v)} ${currency}`;
  const sent = (s.letters ?? []).slice(-3).reverse();

  const cols = ["#", tr("Obiettivo"), tr("Peso"), tr("Anno precedente"), tr("Livelli"), tr("Target"), tr("Consuntivo"), tr("% target"), tr("Payout"), ...(withBonus ? [tr("Bonus")] : []), tr("Contributo")];
  const letters = cols.slice(1).map((_, i) => String.fromCharCode(65 + i));
  const cell = "border-b border-r border-[#e8ecf2] px-2.5 py-2 align-middle";
  const num = `${cell} text-right tabular-nums whitespace-nowrap`;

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

      <style>{"@media print { @page { size: A4 landscape; margin: 10mm; } html, body { background: #fff !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }"}</style>
      <div className="card overflow-hidden text-[12.5px] print:rounded-none print:border-0 print:!shadow-none">
        {/* sheet title + heading cells */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[#e8ecf2] px-5 pb-3 pt-4">
          <h1 className="text-[16px] font-bold leading-tight">{s.name}</h1>
          <StatusPill status={s.status} />
        </div>
        <div className="grid grid-cols-2 border-b border-[#e8ecf2] sm:grid-cols-3 lg:grid-cols-5">
          <InfoCell label={tr("Persona")}>
            {people.length > 1 ? (
              <>
                <select
                  className="-ml-1 h-6 max-w-full rounded border border-transparent bg-transparent px-0.5 text-[13px] font-semibold outline-none hover:border-line focus:border-brand print:hidden"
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
          </InfoCell>
          <InfoCell label={tr("Ciclo")}>{tr(cycleLabel(s.cycle))}</InfoCell>
          <InfoCell label={tr("Società")}>{person?.company || "—"}</InfoCell>
          <InfoCell label={tr("Ruolo")}>{person?.role || "—"}</InfoCell>
          <InfoCell label={tr("Bonus target")}>{withBonus ? tr("{0} al 100%", [money(amount)]) : "—"}</InfoCell>
        </div>

        {/* figures */}
        <div className={`grid gap-3 px-5 py-4 sm:grid-cols-2 ${withBonus ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
          <Figure label={tr("Payout totale")} value={measuredCount ? pct(totalPayout, 1) : "—"}>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#eef1f5]">
              <div className={`h-full rounded-full ${barTone(totalPayout)}`} style={{ width: `${Math.min(totalPayout, 100)}%` }} />
            </div>
          </Figure>
          {withBonus && <Figure label={tr("Bonus maturato")} value={measuredCount ? money((amount * totalPayout) / 100) : "—"} />}
          <Figure label={tr("Obiettivi consuntivati")} value={`${measuredCount} / ${rows.length}`} />
          <Figure
            label={tr("Soglia")}
            value={!hasGate ? tr("Nessuna") : gateOk ? tr("Raggiunta") : tr("Non raggiunta")}
            tone={!hasGate ? undefined : gateOk ? "text-emerald-700" : "text-red-600"}
          />
        </div>

        {/* the sheet */}
        {rows.length === 0 ? (
          <p className="border-t border-[#e8ecf2] px-5 py-8 text-center text-[12.5px] text-muted">{tr("La scheda non ha ancora obiettivi.")}</p>
        ) : (
          <div className="thin-scroll overflow-x-auto border-t border-[#e8ecf2] print:overflow-visible">
            <table className="w-full min-w-[1080px] border-separate border-spacing-0 text-[12.5px]">
              <thead>
                <tr className="text-[10px] font-semibold text-faint print:hidden">
                  <th className="w-9 border-b border-r border-[#e8ecf2] bg-[#f6f8fb]" />
                  {letters.map((l) => (
                    <th key={l} className="border-b border-r border-[#e8ecf2] bg-[#f6f8fb] py-0.5 text-center font-semibold last:border-r-0">
                      {l}
                    </th>
                  ))}
                </tr>
                <tr className="text-[10.5px] font-bold uppercase tracking-wide text-muted">
                  {cols.map((c, i) => (
                    <th
                      key={c}
                      className={`whitespace-nowrap border-b border-r border-[#e8ecf2] bg-white px-2.5 py-2 last:border-r-0 ${i === 0 ? "w-9 bg-[#f6f8fb] text-center text-faint" : i === 1 || i === 4 ? "text-left" : "text-right"}`}
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, n) => (
                  <tr key={r.item.id} className="group">
                    <td className="w-9 border-b border-r border-[#e8ecf2] bg-[#f6f8fb] text-center text-[11px] font-semibold tabular-nums text-faint">{n + 1}</td>
                    <td className={`${cell} min-w-[220px] group-hover:bg-[#f8fafd]`}>
                      <span className="block font-semibold leading-snug">{r.def.name}</span>
                      <span className="block text-[11px] text-muted">
                        {tr(typeLabel(r.def))}
                        {typeOf(r.def) !== "onoff" && ` · ${r.def.calc === "lineare" ? tr("Lineare") : tr("A scaglioni")}`}
                      </span>
                    </td>
                    <td className={`${num} font-semibold group-hover:bg-[#f8fafd]`}>{pct(r.item.weight)}</td>
                    <td className={`${num} text-muted group-hover:bg-[#f8fafd]`}>{r.def.base != null && r.def.base > 0 ? formatValue(r.def, r.def.base) : "—"}</td>
                    <td className={`${cell} group-hover:bg-[#f8fafd]`}>
                      <div className="flex max-w-[340px] flex-wrap gap-1">
                        {r.steps.map((st, i) => (
                          <span
                            key={i}
                            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                              st.reached ? "bg-brand text-white" : "bg-[#f1f4f8] text-ink/80"
                            } ${st.target ? "ring-1 ring-brand ring-offset-1" : ""}`}
                          >
                            {st.label}
                            <span className={st.reached ? "text-white/75" : "text-muted"}>→ {pct(st.payout)}</span>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className={`${num} group-hover:bg-[#f8fafd]`}>{r.targetValue ?? "—"}</td>
                    <td className={`${num} font-semibold group-hover:bg-[#f8fafd]`}>{r.actual ?? <span className="font-normal text-faint">—</span>}</td>
                    <td className={`${num} text-muted group-hover:bg-[#f8fafd]`}>{r.ofTarget != null ? pct(r.ofTarget, 1) : "—"}</td>
                    <td className={`${num} group-hover:bg-[#f8fafd]`}>
                      {r.measured ? (
                        <span className="inline-flex items-center gap-2">
                          <span className="h-1.5 w-12 overflow-hidden rounded-full bg-[#eef1f5]">
                            <span className={`block h-full rounded-full ${barTone(r.payout)}`} style={{ width: `${Math.min(r.payout, 100)}%` }} />
                          </span>
                          <span className={`w-11 font-semibold ${textTone(r.payout)}`}>{pct(r.payout)}</span>
                        </span>
                      ) : (
                        <span className="text-faint">{tr("Da consuntivare")}</span>
                      )}
                    </td>
                    {withBonus && <td className={`${num} group-hover:bg-[#f8fafd]`}>{r.measured ? money((amount * r.item.weight * r.payout) / 10000) : "—"}</td>}
                    <td className={`${num} border-r-0 font-semibold group-hover:bg-[#f8fafd]`}>{r.measured ? pct((r.item.weight * r.payout) / 100, 1) : "—"}</td>
                  </tr>
                ))}
                <tr className="bg-brand-soft/50 font-bold">
                  <td className="w-9 border-r border-[#e8ecf2] bg-[#f6f8fb]" />
                  <td className="border-r border-[#e8ecf2] px-2.5 py-2.5">{tr("Totale")}</td>
                  <td className={`border-r border-[#e8ecf2] px-2.5 py-2.5 text-right tabular-nums ${totalWeight !== 100 ? "text-amber-700" : ""}`}>{pct(totalWeight)}</td>
                  <td className="border-r border-[#e8ecf2]" colSpan={5} />
                  <td className="border-r border-[#e8ecf2] px-2.5 py-2.5 text-right tabular-nums">{measuredCount ? pct(totalPayout, 1) : "—"}</td>
                  {withBonus && <td className="border-r border-[#e8ecf2] px-2.5 py-2.5 text-right tabular-nums">{measuredCount ? money((amount * totalPayout) / 100) : "—"}</td>}
                  <td className="px-2.5 py-2.5 text-right tabular-nums">{measuredCount ? pct(totalPayout, 1) : "—"}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {(!gateOk || sent.length > 0) && (
          <div className="space-y-1 border-t border-[#e8ecf2] px-5 py-3">
            {!gateOk && <p className="text-[12px] font-semibold text-red-600">{tr("Soglia non raggiunta: la scheda non matura alcun payout.")}</p>}
            {sent.map((l) => {
              const u = users.find((x) => x.id === l.userId);
              return (
                <p key={`${l.template}${l.userId}${l.at}`} className="text-[11.5px] text-muted print:hidden">
                  {tr("Lettera «{0}» inviata a {1} il {2}", [l.template, u ? fullName(u) : "—", new Date(l.at).toLocaleDateString(localeTag())])}
                </p>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function InfoCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 border-r border-[#e8ecf2] px-5 py-2.5 last:border-r-0">
      <span className="block text-[10.5px] font-bold uppercase tracking-wide text-muted">{label}</span>
      <span className="mt-0.5 block truncate text-[13px] font-semibold">{children}</span>
    </div>
  );
}

function Figure({ label, value, tone = "", children }: { label: string; value: string; tone?: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[#e8ecf2] bg-[#fbfcfe] px-3.5 py-2.5">
      <span className="block text-[10.5px] font-bold uppercase tracking-wide text-muted">{label}</span>
      <span className={`mt-0.5 block text-[18px] font-bold tabular-nums leading-tight ${tone}`}>{value}</span>
      {children}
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
