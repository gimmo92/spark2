import type { User } from "@spark/core";
import { personResult, type Appraisal, type AppraisalForm, type Calibration } from "./appraisal";

/**
 * Export of an appraisal's index for Oracle (e.g. HCM, to feed the yearly MBO): one CSV row per person
 * with a flat, fixed set of columns (email as the matching key, dates in ISO, index on 0-100 and on the
 * rating scale). A file to load, not a live integration.
 */
export function oracleCsv(a: Appraisal, forms: AppraisalForm[], calibrations: Calibration[], users: User[]) {
  const max = a.scale.length;
  const header = ["PERSON_EMAIL", "LAST_NAME", "FIRST_NAME", "APPRAISAL_ID", "APPRAISAL_NAME", "PERIOD_START", "PERIOD_END", "INDEX_0_100", "CALIBRATED_INDEX_0_100", "FINAL_INDEX_0_100", `FINAL_RATING_1_${max}`, "POTENTIAL", "FORMS_COMPLETED", "FORMS_TOTAL"];
  const cell = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const r1 = (v?: number) => (v == null ? "" : (Math.round(v * 10) / 10).toFixed(1));
  const lines = [header.join(",")];
  for (const id of a.evaluateeIds) {
    const u = users.find((x) => x.id === id);
    const res = personResult(a, forms, id, calibrations.find((c) => c.id === `${a.id}:${id}`));
    const rating = res.final == null ? undefined : 1 + (res.final / 100) * (max - 1);
    lines.push(
      [u?.email ?? "", u?.lastName ?? "", u?.firstName ?? "", a.id, a.title, a.startDate, a.endDate, r1(res.index), r1(res.calibrated), r1(res.final), r1(rating), res.potential ?? "", res.completed, res.total]
        .map(cell)
        .join(","),
    );
  }
  return lines.join("\r\n");
}

export function downloadOracleCsv(a: Appraisal, forms: AppraisalForm[], calibrations: Calibration[], users: User[]) {
  const blob = new Blob(["﻿" + oracleCsv(a, forms, calibrations, users)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `oracle-${a.title.toLowerCase().replace(/[^\w]+/g, "-").replace(/^-|-$/g, "") || a.id}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
