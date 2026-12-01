"use client";

import { useSparkConfig, useCollection, type Doc } from "@spark/core";

/**
 * Link between an MBO objective and the Valutazioni module (when it's on): the objective's actual is the
 * person's result in one or more appraisals, on 0-100 — the whole index, or the mean of some
 * behaviours (skills). The MBO module only reads the appraisals' definitions (collection "appraisals")
 * and the results the server computes (/api/appraisal/report): it doesn't depend on the module's code.
 */
export interface AppraisalLink {
  /** Appraisals whose results are averaged. */
  ids: string[];
  /** Behaviours to average (empty = the appraisal's whole index). */
  behaviourIds?: string[];
}

/** What MBO needs of an appraisal definition. */
export interface LinkableAppraisal extends Doc {
  title: string;
  status: string;
  startDate: string;
  behaviours: { id: string; name: string }[];
  scale: string[];
}

/** What MBO needs of an appraisal report. */
export interface LinkedReport {
  appraisal: { id: string; scale: string[]; behaviours: { id: string }[] };
  people: { id: string; result: { final?: number; behaviours: Record<string, { mean?: number }> } }[];
}

/** The appraisals an objective can be linked to (none when the module is off). */
export function useLinkableAppraisals(): LinkableAppraisal[] | null {
  const { modules } = useSparkConfig();
  const [list] = useCollection<LinkableAppraisal>("appraisals");
  if (!modules.some((m) => m.id === "appraisal")) return null;
  return list.filter((a) => a.status !== "bozza").sort((a, b) => b.startDate.localeCompare(a.startDate));
}

/** A person's result for a link (0-100, one decimal), averaging the linked appraisals that have one. */
export function appraisalValue(reports: LinkedReport[], personId: string, link: AppraisalLink): number | undefined {
  const values: number[] = [];
  for (const r of reports) {
    const p = r.people.find((x) => x.id === personId);
    if (!p) continue;
    const max = r.appraisal.scale.length;
    const wanted = (link.behaviourIds ?? []).filter((id) => r.appraisal.behaviours.some((b) => b.id === id));
    if (wanted.length) {
      const xs = wanted.map((id) => p.result.behaviours[id]?.mean).filter((x): x is number => x != null).map((m) => ((m - 1) / (max - 1)) * 100);
      if (xs.length) values.push(xs.reduce((s, x) => s + x, 0) / xs.length);
    } else if (!link.behaviourIds?.length && p.result.final != null) values.push(p.result.final);
  }
  return values.length ? Math.round((values.reduce((s, x) => s + x, 0) / values.length) * 10) / 10 : undefined;
}

/** Loads the reports of the linked appraisals (the caller needs to see the people's results). */
export async function loadLinkedReports(ids: string[]): Promise<LinkedReport[]> {
  const out: LinkedReport[] = [];
  for (const id of ids) {
    const r = await fetch(`/api/appraisal/report?id=${encodeURIComponent(id)}`, { cache: "no-store" });
    if (r.ok) out.push((await r.json()) as LinkedReport);
  }
  return out;
}
