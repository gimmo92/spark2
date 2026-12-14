import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { Employee } from "../models/Employee";
import { PAY_LETTER_MIN_PER_GENDER, SALARY_METRICS } from "../models/constants";
import { RGA_COMPONENTS, RGA_LABELS, defaultRgaSelection, personPay } from "./RgaComponents";
import { LevelTaxonomy } from "./LevelTaxonomy";
import { yearsOfService } from "./RoleAnalyzer";
import { SalaryMath } from "./SalaryMath";

const MARGIN = 14;

export type PayLetterScope = "company" | "annex" | "group" | "level";

/** One pay component of the category: means and medians by gender, gaps, the requester's value. */
export interface PayLetterComponent {
  label: string;
  own: number | null;
  meanM: number | null;
  meanF: number | null;
  medianM: number | null;
  medianF: number | null;
  gapMean: number | null;
  gapMedian: number | null;
  /** Median of the whole category and the requester's deviation from it (%). */
  median: number | null;
  vsMedianPct: number | null;
}

export type PayLetterAssessment =
  | { ok: false; reason: "category" }
  | {
      ok: false;
      reason: "sample";
      scope: PayLetterScope;
      nextScope: PayLetterScope | null;
      nMen: number;
      nWomen: number;
      minPerGender: number;
    }
  | {
      ok: true;
      personName: string;
      company: string;
      levelLabel: string;
      ccnl: string;
      periodLabel: string;
      generatedAt: Date;
      ownFte: number;
      ownHourly: number | null;
      seniorityYears: number | null;
      nMen: number;
      nWomen: number;
      categorySize: number;
      avgMen: number;
      avgWomen: number;
      avgMenHourly: number | null;
      avgWomenHourly: number | null;
      gapHourlyPct: number | null;
      qualification: string;
      jobFamily: string;
      grade: string;
      payBand: string;
      educationLevel: string;
      scope: PayLetterScope;
      perimeterText: string;
      minPerGender: number;
      /** Base, variable and total pay of the category (means, medians, gender gaps). */
      components: PayLetterComponent[];
      /** Quartile of the requester's base pay in the category (1 = lowest 25%). */
      quartile: 1 | 2 | 3 | 4;
      /** Requester's gender and the two rows of "Posizionamento del richiedente". */
      gender: "M" | "F";
      placement: PayLetterPlacement[];
      /** Voices counted as variable pay in section 3 (Italian, lower case). */
      variableVoices: string[];
    };

/**
 * One row of "Posizionamento del richiedente": the other gender's mean (main comparison) or the
 * requester's own gender without the requester (reference). Deviation on the RAL FTE only.
 */
export interface PayLetterPlacement {
  kind: "altro" | "stesso";
  label: string;
  /** People the means are computed on. */
  n: number;
  /** false = under the privacy threshold: no figures shown. */
  available: boolean;
  meanFte: number | null;
  meanHourly: number | null;
  deviationPct: number | null;
  text: string;
}

/** "delle donne" / "degli uomini". */
const ofGender = (g: "M" | "F") => (g === "F" ? "delle donne" : "degli uomini");

/** Placement text written out, e.g. "Sopra la media delle donne della categoria del 30,00%". */
export function placementText(pct: number | null, gender: "M" | "F"): string {
  if (pct == null || !Number.isFinite(pct)) return "n/d";
  const ref = `la media ${ofGender(gender)} della categoria`;
  if (Math.abs(pct) < 1) return `In linea con ${ref}`;
  return `${pct < 0 ? "Sotto" : "Sopra"} ${ref} del ${Math.abs(pct).toFixed(2).replace(".", ",")}%`;
}

/** Signed deviation with 2 decimals: "+30,00%", "-5,12%" (ASCII minus: the PDF font has no U+2212). */
export function signedPct(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct)) return "n/d";
  const text = Math.abs(pct).toFixed(2).replace(".", ",");
  return `${pct > 0 ? "+" : pct < 0 ? "-" : ""}${text}%`;
}

function ccnlOf(person: Employee): string {
  return String(person?.ccnl || "").trim();
}

function ccnlKey(ccnl: string): string {
  return ccnl.toLowerCase().replace(/[_/]+/g, " ").replace(/\s+/g, " ").trim();
}

/** FISE Servizi Ambientali annex A or B. Utilitalia is a different contract. */
export function environmentalAnnex(ccnl: string): boolean {
  const key = ccnlKey(ccnl);
  return key.includes("servizi ambientali") && /\ballegato\s+[ab]\b/.test(key);
}

function sameContract(left: string, right: string): boolean {
  const a = ccnlKey(left);
  const b = ccnlKey(right);
  return Boolean(a) && a === b;
}

function levelKey(levelRaw: unknown): string {
  const raw = String(levelRaw ?? "").trim();
  if (!raw) return "";
  const normalized = LevelTaxonomy.normalize(raw) || raw;
  return normalized
    .toLowerCase()
    .replace(/^(livello|liv\.?|gruppo)\s*/i, "")
    .replace(/[\s._-]+/g, "");
}

function sameLevel(left: Employee, right: Employee): boolean {
  const levelA = levelKey(left.level);
  const levelB = levelKey(right.level);
  return Boolean(levelA && levelA === levelB);
}

function sameCompany(left: Employee, right: Employee): boolean {
  const companyKey = (company: string) => company.toLowerCase().replace(/\s+/g, " ").trim();
  return companyKey(String(left.company || "")) === companyKey(String(right.company || ""));
}

function inScope(person: Employee, other: Employee, scope: PayLetterScope): boolean {
  if (!sameLevel(person, other)) return false;
  const ownCcnl = ccnlOf(person);
  const otherCcnl = ccnlOf(other);
  if (scope === "level") return true;
  if (scope === "annex") {
    return sameCompany(person, other)
      && environmentalAnnex(ownCcnl)
      && environmentalAnnex(otherCcnl);
  }
  if (scope === "group") {
    if (environmentalAnnex(ownCcnl)) return environmentalAnnex(otherCcnl);
    return sameContract(ownCcnl, otherCcnl);
  }
  if (!sameCompany(person, other)) return false;
  return sameContract(ownCcnl, otherCcnl);
}

function nextScope(ccnl: string, scope: PayLetterScope): PayLetterScope | null {
  if (scope === "level") return null;
  if (scope === "group") return "level";
  if (scope === "annex") return "group";
  return environmentalAnnex(ccnl) ? "annex" : "group";
}

export function payLetterPerimeter(scope: PayLetterScope, ccnl = ""): string {
  if (scope === "level") return "nell'ambito del gruppo, a parità di livello";
  if (scope === "group" && environmentalAnnex(ccnl)) {
    return "nell'ambito del gruppo, con gli allegati A e B insieme";
  }
  if (scope === "group") return "nell'ambito del gruppo";
  if (scope === "annex") return "della società, con gli allegati A e B insieme";
  return "della società";
}

function pay(person: Employee): number | null {
  const value = person.baseSalaryFte;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function hourly(person: Employee): number | null {
  const value = person.hourlyPay();
  return value != null && value > 0 ? value : null;
}

function mean(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function assessPayLetter(
  person: Employee,
  peers: Employee[] = [],
  options: { now?: Date; minPerGender?: number; scope?: PayLetterScope; periodLabel?: string } = {}
): PayLetterAssessment {
  const now = options.now ?? new Date();
  const periodLabel = options.periodLabel?.trim() || `Anno ${now.getFullYear()}`;
  const minPerGender = options.minPerGender ?? PAY_LETTER_MIN_PER_GENDER;
  const level = LevelTaxonomy.normalize(person?.level) || "";
  const ccnl = ccnlOf(person);
  if (!person || !level || !ccnl || pay(person) == null) {
    return { ok: false, reason: "category" };
  }

  const scope = options.scope ?? "company";
  const members = [...(peers || [])];
  if (!members.some((peer) => peer.index === person.index)) members.push(person);
  const others = members.filter(
    (peer) => peer.index !== person.index && inScope(person, peer, scope)
  );
  const nMen = others.filter((peer) => peer.gender === "M").length;
  const nWomen = others.filter((peer) => peer.gender === "F").length;
  const sameGenderOthers = others.filter((peer) => peer.gender === person.gender).length;
  const otherGender = person.gender === "M" ? nWomen : nMen;
  if (sameGenderOthers < minPerGender || otherGender < minPerGender) {
    return {
      ok: false,
      reason: "sample",
      scope,
      nextScope: nextScope(ccnl, scope),
      nMen,
      nWomen,
      minPerGender,
    };
  }

  const compared = [person, ...others];
  const men = compared.filter((peer) => peer.gender === "M").map(pay).filter((value): value is number => value != null);
  const women = compared.filter((peer) => peer.gender === "F").map(pay).filter((value): value is number => value != null);
  const avgMen = mean(men);
  const avgWomen = mean(women);
  const ownFte = pay(person) as number;
  const ownHourly = hourly(person);
  const hourlyOf = (gender: "M" | "F") =>
    mean(
      compared
        .filter((peer) => peer.gender === gender)
        .map(hourly)
        .filter((value): value is number => value != null)
    );
  const avgMenHourly = hourlyOf("M");
  const avgWomenHourly = hourlyOf("F");
  const gapHourlyPct = avgMenHourly == null || avgWomenHourly == null
    ? null
    : SalaryMath.genderPayGapPct(avgMenHourly, avgWomenHourly);

  const rga = defaultRgaSelection();
  const parts: { label: string; of: (p: Employee) => number | null }[] = [
    { label: "Retribuzione base (RAL FTE)", of: pay },
    { label: "Componenti variabili", of: (p) => personPay(p, SALARY_METRICS.variabile, rga) },
    { label: "Retribuzione totale", of: (p) => personPay(p, SALARY_METRICS.totale, rga) },
  ];
  const med = (values: number[]) => (values.length ? SalaryMath.median(values) : null);
  const components: PayLetterComponent[] = parts.map(({ label, of }) => {
    const vals = (g?: "M" | "F") =>
      compared
        .filter((peer) => !g || peer.gender === g)
        .map(of)
        .filter((value): value is number => value != null && value > 0);
    const [m, f, all] = [vals("M"), vals("F"), vals()];
    const meanM = mean(m);
    const meanF = mean(f);
    const medianM = med(m);
    const medianF = med(f);
    const median = med(all);
    const own = of(person);
    return {
      label,
      own: own != null && own > 0 ? own : null,
      meanM,
      meanF,
      medianM,
      medianF,
      gapMean: meanM != null && meanF != null ? SalaryMath.genderPayGapPct(meanM, meanF) : null,
      gapMedian: medianM != null && medianF != null ? SalaryMath.genderPayGapPct(medianM, medianF) : null,
      median,
      vsMedianPct: own != null && own > 0 && median ? ((own - median) / median) * 100 : null,
    };
  });
  // placement: the other gender (main comparison), then the own gender without the requester
  const own = person.gender === "F" ? "F" : "M";
  const otherG = own === "F" ? "M" : "F";
  const row = (kind: "altro" | "stesso", people: Employee[], g: "M" | "F"): PayLetterPlacement => {
    const fte = people.map(pay).filter((v): v is number => v != null);
    const available = people.length >= minPerGender && fte.length > 0;
    const meanFte = available ? mean(fte) : null;
    const meanHourly = available ? mean(people.map(hourly).filter((v): v is number => v != null)) : null;
    const deviationPct = meanFte ? ((ownFte - meanFte) / meanFte) * 100 : null;
    return {
      kind,
      label: kind === "altro" ? "Altro genere (confronto principale)" : "Stesso genere (riferimento)",
      n: people.length,
      available,
      meanFte,
      meanHourly,
      deviationPct,
      text: available ? placementText(deviationPct, g) : "Non disponibile (numerosità inferiore alla soglia privacy)",
    };
  };
  const placementRows = [
    row("altro", others.filter((p) => p.gender === otherG), otherG),
    row("stesso", others.filter((p) => p.gender === own), own),
  ];
  const variableVoices = RGA_COMPONENTS.filter((c) => c.id !== "ral" && rga[c.id]).map((c) => RGA_LABELS[c.id].replace(/^[A-Z](?![A-Z])/, (x) => x.toLowerCase()));

  const sortedBase = compared.map(pay).filter((value): value is number => value != null).sort((a, b) => a - b);
  const below = sortedBase.filter((value) => value < ownFte).length;
  const quartile = (Math.min(4, Math.floor((below / Math.max(1, sortedBase.length)) * 4) + 1) as 1 | 2 | 3 | 4);

  return {
    ok: true,
    personName: person.name || "—",
    company: person.company || "—",
    levelLabel: LevelTaxonomy.displayLabel(person.level),
    ccnl,
    periodLabel,
    generatedAt: now,
    ownFte,
    ownHourly,
    seniorityYears: yearsOfService(person, now),
    nMen: compared.filter((peer) => peer.gender === "M").length,
    nWomen: compared.filter((peer) => peer.gender === "F").length,
    categorySize: compared.length,
    avgMen: avgMen ?? 0,
    avgWomen: avgWomen ?? 0,
    avgMenHourly,
    avgWomenHourly,
    gapHourlyPct,
    qualification: person.qualification || "—",
    jobFamily: person.jobFamily || "—",
    grade: person.grade || "—",
    payBand: person.payBand || "—",
    educationLevel: person.educationLevel || "—",
    scope,
    perimeterText: payLetterPerimeter(scope, ccnl),
    minPerGender,
    components,
    quartile,
    gender: own,
    placement: placementRows,
    variableVoices,
  };
}

function euro(value: number): string {
  return `${value.toLocaleString("it-IT", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

function deviation(pct: number | null): string {
  return pct == null ? "n/d" : `${pct.toFixed(2).replace(".", ",")}%`;
}

function stamp(date: Date): string {
  return date.toLocaleString("it-IT");
}

export function downloadPayLetter(letter: Exclude<PayLetterAssessment, { ok: false }>): void {
  const safeName = letter.personName.replace(/[^\w.-]+/g, "-");
  buildPayLetter(letter).save(`comunicazione-retributiva-${safeName}.pdf`);
}

/** The letter as a PDF document (not saved). */
export function buildPayLetter(letter: Exclude<PayLetterAssessment, { ok: false }>): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text(`${letter.company} - ${letter.personName}`, MARGIN, 12);
  doc.text(`Generato: ${stamp(letter.generatedAt)}`, pageWidth - MARGIN, 12, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Comunicazione retributiva", pageWidth / 2, 24, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text("Risposta al diritto di informazione retributiva", pageWidth / 2, 31, { align: "center" });

  const facts: [string, string][] = [
    ["Ragione sociale datore di lavoro:", letter.company],
    ["Data di generazione:", stamp(letter.generatedAt)],
    ["Richiedente:", letter.personName],
    ["Livello di inquadramento CCNL:", letter.levelLabel],
    ["CCNL applicato:", letter.ccnl],
    ["Periodo di riferimento dati:", letter.periodLabel],
  ];
  let y = 42;
  facts.forEach(([label, value]) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(label, MARGIN, y);
    doc.setFont("helvetica", "normal");
    doc.text(value, MARGIN + 68, y);
    y += 6;
  });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("1. Retribuzione del richiedente", MARGIN, y);
  y += 2;
  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN },
    head: [["Voce", "Valore"]],
    body: [
      ["RAL annua (FTE)", euro(letter.ownFte)],
      ["Retribuzione oraria", letter.ownHourly == null ? "n/d" : euro(letter.ownHourly)],
      // no row when the file has no seniority
      ...(letter.seniorityYears == null
        ? []
        : [["Anzianità di servizio (dati di origine)", `${String(letter.seniorityYears).replace(".", ",")} anni`]]),
    ],
    styles: { fontSize: 9 },
    headStyles: { fillColor: [45, 62, 80] },
  });
  y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const note = doc.splitTextToSize(
    "Il livello retributivo comprende la retribuzione base e le componenti strutturali continuative e fisse; sono esclusi i trattamenti individuali non strutturali. Valori normalizzati full-time equivalent (FTE).",
    pageWidth - MARGIN * 2
  );
  doc.text(note, MARGIN, y);
  y += note.length * 4 + 6;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("2. Confronto con la categoria", MARGIN, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const dropsContract = letter.scope === "annex"
    || letter.scope === "level"
    || (letter.scope === "group" && environmentalAnnex(letter.ccnl));
  const contractText = dropsContract ? "" : `, stesso CCNL («${letter.ccnl}»)`;
  const category = doc.splitTextToSize(
    `Categoria di riferimento ${letter.perimeterText}: stesso livello di inquadramento («${letter.levelLabel}»)${contractText}, inclusa la retribuzione del richiedente. Numerosità: ${letter.categorySize} (uomini: ${letter.nMen}, donne: ${letter.nWomen}). Soglia privacy: ${letter.minPerGender} persone per genere, escluso il richiedente. Le medie di categoria per genere includono il richiedente; nel posizionamento del richiedente, la media del suo stesso genere è calcolata escludendolo.`,
    pageWidth - MARGIN * 2
  );
  doc.text(category, MARGIN, y);
  y += category.length * 4 + 2;
  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN },
    head: [["Indicatore di categoria", "Valore"]],
    body: [
      ["Media uomini (RAL FTE)", euro(letter.avgMen)],
      ["Media donne (RAL FTE)", euro(letter.avgWomen)],
      ["Media oraria uomini", letter.avgMenHourly == null ? "n/d" : euro(letter.avgMenHourly)],
      ["Media oraria donne", letter.avgWomenHourly == null ? "n/d" : euro(letter.avgWomenHourly)],
      ["GAP media oraria", SalaryMath.formatSignedGap(letter.gapHourlyPct)],
    ],
    styles: { fontSize: 9 },
    headStyles: { fillColor: [45, 62, 80] },
  });
  y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Posizionamento del richiedente", MARGIN, y);
  y += 2;
  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN },
    head: [["Riferimento", "Media RAL FTE", "Media oraria", "Scostamento %", "Posizionamento"]],
    body: letter.placement.map((r) =>
      r.available
        ? [r.label, euro(r.meanFte ?? 0), r.meanHourly == null ? "n/d" : euro(r.meanHourly), signedPct(r.deviationPct), r.text]
        : [r.label, { content: r.text, colSpan: 4, styles: { fontStyle: "italic" as const } }],
    ),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [45, 62, 80] },
    columnStyles: { 0: { cellWidth: 42 }, 1: { cellWidth: 26, halign: "right" }, 2: { cellWidth: 22, halign: "right" }, 3: { cellWidth: 25, halign: "right" } },
  });
  y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  const placementNote = doc.splitTextToSize(
    "Il confronto con l'altro genere è quello rilevante ai fini della parità retributiva. La media dello stesso genere è calcolata escludendo il richiedente ed è riportata come riferimento per distinguere differenze individuali da differenze di genere.",
    pageWidth - MARGIN * 2
  );
  doc.text(placementNote, MARGIN, y);
  y += placementNote.length * 3.4 + 6;

  const amount = (value: number | null) => (value == null ? "n/d" : euro(value));
  if (y > 230) {
    doc.addPage();
    y = 20;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("3. Posizionamento nella categoria e divario di genere", MARGIN, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const quartileText = ["nel 25% con la retribuzione base più bassa", "tra il 25% e il 50%", "tra il 50% e il 75%", "nel 25% con la retribuzione base più alta"][letter.quartile - 1];
  const position = doc.splitTextToSize(
    `La retribuzione base del richiedente si colloca nel ${letter.quartile}° quartile della categoria (${quartileText}). Le componenti variabili non rientrano nel livello retributivo definito nella sezione 1 e sono riportate a titolo informativo. Medie e mediane per genere della categoria, per componente retributiva:`,
    pageWidth - MARGIN * 2
  );
  doc.text(position, MARGIN, y);
  y += position.length * 4 + 2;
  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN },
    head: [["Componente", "Richiedente", "Mediana categoria", "Scost. da mediana", "Media U", "Media D", "Gap medio", "Mediana U", "Mediana D", "Gap mediano"]],
    body: letter.components.map((c) => [
      c.label,
      amount(c.own),
      amount(c.median),
      deviation(c.vsMedianPct),
      amount(c.meanM),
      amount(c.meanF),
      SalaryMath.formatSignedGap(c.gapMean),
      amount(c.medianM),
      amount(c.medianF),
      SalaryMath.formatSignedGap(c.gapMedian),
    ]),
    styles: { fontSize: 7 },
    headStyles: { fillColor: [45, 62, 80] },
  });
  y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const gapNote = doc.splitTextToSize(
    `Gap = (valore uomini - valore donne) / valore uomini: positivo se gli uomini percepiscono in media di più, negativo se percepiscono di meno. Le componenti variabili comprendono ${letter.variableVoices.length ? letter.variableVoices.join(", ") : "le voci annue non comprese nella retribuzione base"}. Retribuzione totale: base FTE più componenti variabili.`,
    pageWidth - MARGIN * 2
  );
  doc.text(gapNote, MARGIN, y);
  y += gapNote.length * 4 + 4;
  const closing = doc.splitTextToSize(
    "I confronti utilizzano esclusivamente medie aggregate della categoria; non sono riportate retribuzioni nominali di altri dipendenti.",
    pageWidth - MARGIN * 2
  );
  doc.text(closing, MARGIN, y);

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    const height = doc.internal.pageSize.getHeight();
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(`Comunicazione v1.0.0 - ${stamp(letter.generatedAt)}`, MARGIN, height - 10);
    doc.text(`Pag. ${page}`, pageWidth - MARGIN, height - 10, { align: "right" });
  }

  return doc;
}
